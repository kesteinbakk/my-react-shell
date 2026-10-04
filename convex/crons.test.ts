// @vitest-environment edge-runtime
//
// THE PRUNES, EXERCISED — the retentions `convex/crons.ts` promises.
//
// Nothing here runs on the cron schedule: `convex-test` does not fire crons, so each
// prune is called directly, and its self-scheduled continuation is driven with
// `finishAllScheduledFunctions`. `Date` is faked, so an expiry or a recovery hour is
// crossed by moving the clock rather than by waiting — and `_creationTime`, which the
// rate-limit and request prunes range on, is stamped from the same clock.
//
// That the five prunes are actually SCHEDULED is a structural pin, in
// `signInInvariants.test.ts`.
//
// One test drives the public request endpoint, and `convex-test` builds contexts with
// no `meta`, so the one reader of the caller's IP (`convex/requestIp.ts`) is replaced
// with a fixed address.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import {
  AUTH_RATE_LIMIT_PRUNE_ROWS_PER_TRANSACTION,
  PRUNE_ROWS_PER_TRANSACTION,
  RATE_LIMIT_FULL_RECOVERY_MS,
  SIGN_IN_REQUEST_PRUNE_EVERY,
} from './crons'
import { SIGN_IN_CODE_TTL_MS } from './signInChallengeCore'
import { ATTEMPT_WINDOW_MS, SIGN_IN_REQUEST_RETENTION_MS, attemptWindowStart } from './signInGate'
import { FIXED_NOW, all, newBackend, scheduledJobs, storeChallenge, useBackendClock, type Backend } from './test.helpers'

vi.mock('./requestIp', () => ({ requestIp: async () => '203.0.113.7' }))

const CODE = '31415926'

beforeEach(() => {
  useBackendClock()
})

afterEach(() => {
  vi.useRealTimers()
})

/** `count` rate-limit rows as the library writes them after one failed attempt each,
 *  keyed on strings a stranger chose. */
async function seedRateLimits(t: Backend, count: number): Promise<void> {
  await t.run(async (ctx) => {
    for (let n = 0; n < count; n++) {
      await ctx.db.insert('authRateLimits', {
        identifier: `stranger-${n}@example.test`,
        attemptsLeft: 9,
        lastAttemptTime: Date.now(),
      })
    }
  })
}

describe('pruneSignInChallenges', () => {
  it('deletes a challenge at its expiry and leaves a live one', async () => {
    const t = newBackend()
    const expiresAt = await storeChallenge(t, 'expiring@example.test', CODE)
    vi.setSystemTime(FIXED_NOW + SIGN_IN_CODE_TTL_MS / 2)
    await storeChallenge(t, 'live@example.test', CODE)

    vi.setSystemTime(expiresAt)
    expect(await t.mutation(internal.crons.pruneSignInChallenges, {})).toEqual({ deleted: 1, isDone: true })
    expect((await all(t, 'signInChallenges')).map((row) => row.email)).toEqual(['live@example.test'])
  })
})

describe('pruneSignInRequests', () => {
  it('deletes a request older than the retention whatever became of it — and its queued decision then does nothing', async () => {
    const t = newBackend()
    // A request whose decision is still queued: the backlog a flood leaves behind.
    expect(await t.action(api.signIn.requestSignInCode, { email: 'queued@example.test' })).toBeNull()
    vi.setSystemTime(FIXED_NOW + SIGN_IN_REQUEST_RETENTION_MS / 2)
    await t.run(async (ctx) => await ctx.db.insert('signInRequests', { email: 'young@example.test' }))

    vi.setSystemTime(FIXED_NOW + SIGN_IN_REQUEST_RETENTION_MS + 1)
    expect(await t.mutation(internal.crons.pruneSignInRequests, {})).toEqual({ deleted: 1, isDone: true })
    expect((await all(t, 'signInRequests')).map((row) => row.email)).toEqual(['young@example.test'])

    // The decision finds its row gone: no attempt row, and nothing handed on.
    await t.finishAllScheduledFunctions(vi.runAllTimers)
    expect(await all(t, 'signInAttempts')).toEqual([])
    expect((await scheduledJobs(t)).map((job) => job.state.kind)).toEqual(['success'])
  })

  it('pages, and drains the rest by continuation', async () => {
    const t = newBackend()
    await t.run(async (ctx) => {
      for (let n = 0; n <= PRUNE_ROWS_PER_TRANSACTION; n++) {
        await ctx.db.insert('signInRequests', { email: `stranger-${n}@example.test` })
      }
    })

    vi.setSystemTime(FIXED_NOW + SIGN_IN_REQUEST_RETENTION_MS + 1)
    expect(await t.mutation(internal.crons.pruneSignInRequests, {})).toEqual({
      deleted: PRUNE_ROWS_PER_TRANSACTION,
      isDone: false,
    })
    expect(await all(t, 'signInRequests')).toHaveLength(1)

    await t.finishAllScheduledFunctions(vi.runAllTimers)
    expect(await all(t, 'signInRequests')).toEqual([])
  })

  it('runs inside the retention it enforces', () => {
    // A retention is a bound only if a run comes round inside it.
    expect(SIGN_IN_REQUEST_PRUNE_EVERY.minutes * 60 * 1000).toBeLessThan(SIGN_IN_REQUEST_RETENTION_MS)
  })
})

describe('pruneSignInIpCounters', () => {
  it('deletes counters whose hour has ended and keeps the current hour’s', async () => {
    const t = newBackend()
    const current = attemptWindowStart(FIXED_NOW)
    await t.run(async (ctx) => {
      await ctx.db.insert('signInIpCounters', { ipKey: '198.51.100.1', windowStart: current - 2 * ATTEMPT_WINDOW_MS, requests: 3 })
      await ctx.db.insert('signInIpCounters', {
        ipKey: '198.51.100.2',
        windowStart: current - ATTEMPT_WINDOW_MS,
        requests: 60,
        refusedAt: FIXED_NOW - ATTEMPT_WINDOW_MS,
      })
      await ctx.db.insert('signInIpCounters', { ipKey: '198.51.100.3', windowStart: current, requests: 1 })
    })

    expect(await t.mutation(internal.crons.pruneSignInIpCounters, {})).toEqual({ deleted: 2, isDone: true })
    expect((await all(t, 'signInIpCounters')).map((row) => row.ipKey)).toEqual(['198.51.100.3'])

    // THE FALSIFICATION: the moment that hour ends, its counter goes too.
    vi.setSystemTime(current + ATTEMPT_WINDOW_MS)
    expect(await t.mutation(internal.crons.pruneSignInIpCounters, {})).toEqual({ deleted: 1, isDone: true })
    expect(await all(t, 'signInIpCounters')).toEqual([])
  })

  it('pages, and drains the rest by continuation', async () => {
    const t = newBackend()
    const previous = attemptWindowStart(FIXED_NOW) - ATTEMPT_WINDOW_MS
    await t.run(async (ctx) => {
      for (let n = 0; n <= PRUNE_ROWS_PER_TRANSACTION; n++) {
        await ctx.db.insert('signInIpCounters', { ipKey: `2001:db8:${n.toString(16)}::/64`, windowStart: previous, requests: 1 })
      }
    })

    expect(await t.mutation(internal.crons.pruneSignInIpCounters, {})).toEqual({
      deleted: PRUNE_ROWS_PER_TRANSACTION,
      isDone: false,
    })
    expect(await all(t, 'signInIpCounters')).toHaveLength(1)

    await t.finishAllScheduledFunctions(vi.runAllTimers)
    expect(await all(t, 'signInIpCounters')).toEqual([])
  })
})

describe('pruneAuthRateLimits', () => {
  it('pages at its own constant, not the shared one, and drains the rest by continuation', async () => {
    const t = newBackend()
    const rows = AUTH_RATE_LIMIT_PRUNE_ROWS_PER_TRANSACTION + 1
    // One page and one row over — and still under the shared page, so a prune that
    // used PRUNE_ROWS_PER_TRANSACTION would take every row at once and be done.
    expect(rows).toBeLessThan(PRUNE_ROWS_PER_TRANSACTION)
    await seedRateLimits(t, rows)

    vi.setSystemTime(FIXED_NOW + RATE_LIMIT_FULL_RECOVERY_MS + 1)
    expect(await t.mutation(internal.crons.pruneAuthRateLimits, {})).toEqual({
      examined: AUTH_RATE_LIMIT_PRUNE_ROWS_PER_TRANSACTION,
      deleted: AUTH_RATE_LIMIT_PRUNE_ROWS_PER_TRANSACTION,
      isDone: false,
    })
    expect(await all(t, 'authRateLimits')).toHaveLength(1)

    await t.finishAllScheduledFunctions(vi.runAllTimers)
    expect(await all(t, 'authRateLimits')).toEqual([])
  })

  it('keeps rows that have not recovered, and its cursor still ends the walk', async () => {
    const t = newBackend()
    const rows = AUTH_RATE_LIMIT_PRUNE_ROWS_PER_TRANSACTION + 1
    await seedRateLimits(t, rows)

    // Created over an hour ago — inside the candidate range — but failed a moment ago,
    // so every row is still short of its allowance and must stay.
    vi.setSystemTime(FIXED_NOW + RATE_LIMIT_FULL_RECOVERY_MS + 1)
    await t.run(async (ctx) => {
      for (const row of await ctx.db.query('authRateLimits').collect()) {
        await ctx.db.patch(row._id, { lastAttemptTime: Date.now() - 1000 })
      }
    })

    expect(await t.mutation(internal.crons.pruneAuthRateLimits, {})).toEqual({
      examined: AUTH_RATE_LIMIT_PRUNE_ROWS_PER_TRANSACTION,
      deleted: 0,
      isDone: false,
    })
    // A full page of skipped rows is the case that loops forever without a cursor:
    // the continuation would re-read the same page. This finishes only because it
    // does not.
    await t.finishAllScheduledFunctions(vi.runAllTimers)
    expect(await all(t, 'authRateLimits')).toHaveLength(rows)
  })
})
