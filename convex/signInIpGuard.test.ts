// @vitest-environment edge-runtime
//
// THE PER-IP CEILING, EXERCISED — `signInIpGuard.admitRequestFromIp`, reached the way
// every caller reaches it: through `signIn.requestSignInCode`.
//
// What it promises: a caller key is admitted `MAX_REQUESTS_PER_IP_PER_WINDOW` times in
// an attempt hour and refused after that, and a refused request leaves NO request row
// and NO scheduled job — the limit exists to keep a flood out of the scheduler's
// queue. A request with no IP, or with one that is not an address, is refused the same
// way. IPv6 is keyed on its /64 and an IPv4-mapped address on its IPv4. And the caller
// is answered `null` every time, refused or not.
//
// Each refusal is paired with its falsification — the same request from another key,
// or in the next hour, goes through — so a green refusal cannot be a broken fixture.
//
// THE CALLER'S IP. `convex-test` builds contexts with no `meta`, so the one reader
// (`convex/requestIp.ts`) is replaced here and each test chooses the address the
// public entry point sees. Reset before every test.
//
// THE CLOCK. `useBackendClock` fakes `setTimeout` as well as `Date`, so whatever a
// request schedules stays pending: the scheduler's table shows exactly what the request
// path queued, which is the thing under test.

import { getFunctionName } from 'convex/server'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { api, internal } from './_generated/api'
import { ATTEMPT_WINDOW_MS, MAX_REQUESTS_PER_IP_PER_WINDOW, attemptWindowStart } from './signInGate'
import { ipKey } from './signInIpGuard'
import { FIXED_NOW, all, newBackend, scheduledJobs, useBackendClock, type Backend } from './test.helpers'

const DEFAULT_IP = '203.0.113.7'
const callerIp = vi.hoisted(() => ({ value: '203.0.113.7' as string | null }))
vi.mock('./requestIp', () => ({ requestIp: async () => callerIp.value }))

const PROCESS = getFunctionName(internal.signIn.processSignInRequest)
const CEILING_LINE = '[sign-in] PER-IP REQUEST CEILING REACHED'
const NO_IP_LINE = '[sign-in] request refused: no usable caller IP'

let error: MockInstance<typeof console.error>

beforeEach(() => {
  callerIp.value = DEFAULT_IP
  useBackendClock()
  error = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** Ask for a code from `ip`, the way anybody can. Returns what the caller is answered. */
async function requestFrom(t: Backend, ip: string | null, email = 'someone@example.test'): Promise<null> {
  callerIp.value = ip
  return await t.action(api.signIn.requestSignInCode, { email })
}

/** What the request path has queued: request rows and pending decisions. */
async function queued(t: Backend): Promise<{ rows: number; jobs: number }> {
  const jobs = (await scheduledJobs(t)).filter((job) => job.name === PROCESS)
  return { rows: (await all(t, 'signInRequests')).length, jobs: jobs.length }
}

/** The counter row for a key in the current hour, or null. */
async function counterOf(t: Backend, key: string) {
  const windowStart = attemptWindowStart(Date.now())
  return await t.run(
    async (ctx) =>
      await ctx.db
        .query('signInIpCounters')
        .withIndex('by_ip_window', (q) => q.eq('ipKey', key).eq('windowStart', windowStart))
        .first(),
  )
}

/** Seed `key` at the ceiling for the current hour, as sixty admitted requests leave it. */
async function seedAtCeiling(t: Backend, key: string): Promise<void> {
  await t.run(
    async (ctx) =>
      await ctx.db.insert('signInIpCounters', {
        ipKey: key,
        windowStart: attemptWindowStart(Date.now()),
        requests: MAX_REQUESTS_PER_IP_PER_WINDOW,
      }),
  )
}

/** How many times a log line starting with `prefix` was written. */
function logged(prefix: string): number {
  return error.mock.calls.filter(([line]) => typeof line === 'string' && line.startsWith(prefix)).length
}

/* -------------------------------------------------------------------------- */
/* The key                                                                     */
/* -------------------------------------------------------------------------- */

describe('ipKey', () => {
  it('keys IPv4 as itself, octets canonical', () => {
    expect(ipKey('203.0.113.7')).toBe('203.0.113.7')
    expect(ipKey(' 203.0.113.007 ')).toBe('203.0.113.7')
  })

  it('keys an IPv4-MAPPED IPv6 address as its IPv4, in either spelling', () => {
    expect(ipKey('::ffff:203.0.113.7')).toBe('203.0.113.7')
    expect(ipKey('::FFFF:cb00:7107')).toBe('203.0.113.7')
    expect(ipKey('[::ffff:203.0.113.7]')).toBe('203.0.113.7')
    expect(ipKey('0:0:0:0:0:ffff:cb00:7107')).toBe('203.0.113.7')
  })

  it('keys any other IPv6 address as its /64, in RFC 5952 form', () => {
    expect(ipKey('2001:db8:0:1:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:0:1::/64')
    expect(ipKey('2001:DB8:0:1::1')).toBe('2001:db8:0:1::/64')
    expect(ipKey('2001:0db8:0000:0000:0001::1')).toBe('2001:db8::/64')
    expect(ipKey('fe80::1%eth0')).toBe('fe80::/64')
    expect(ipKey('::1')).toBe('::/64')
    expect(ipKey('2001:db8::ffff:203.0.113.7')).toBe('2001:db8::/64')
    // THE FALSIFICATION: a different /64 is a different key.
    expect(ipKey('2001:db8:0:2::1')).toBe('2001:db8:0:2::/64')
  })

  it('gives a string that is not an address NO key — never a made-up one', () => {
    for (const raw of [
      '',
      '   ',
      'unknown',
      '203.0.113.7:443',
      '203.0.113',
      '256.0.113.7',
      '203.0.113.7.1',
      '2001:db8::1::2',
      '1:2:3:4:5:6:7:8:9',
      '1:2:3:4:5:6:7',
      '1:2:3:4::5:6:7:8',
      'gggg::1',
      '12345::1',
      '::ffff:203.0.113.300',
    ]) {
      expect(ipKey(raw), raw).toBeNull()
    }
  })
})

/* -------------------------------------------------------------------------- */
/* The ceiling                                                                 */
/* -------------------------------------------------------------------------- */

describe('the per-IP ceiling on requestSignInCode', () => {
  it('under the ceiling, a request is counted, recorded and queued', async () => {
    const t = newBackend()
    expect(await requestFrom(t, DEFAULT_IP)).toBeNull()

    expect(await queued(t)).toEqual({ rows: 1, jobs: 1 })
    expect(await counterOf(t, DEFAULT_IP)).toMatchObject({ requests: 1 })
    expect(await all(t, 'signInIpCounters')).toHaveLength(1)
  })

  it('the request past the ceiling inserts no request row and schedules nothing — and logs once per window', async () => {
    const t = newBackend()
    // Sixty real requests, every one of them admitted and queued.
    for (let n = 0; n < MAX_REQUESTS_PER_IP_PER_WINDOW; n++) {
      expect(await requestFrom(t, DEFAULT_IP, `caller${n}@example.test`)).toBeNull()
    }
    expect(await queued(t)).toEqual({ rows: MAX_REQUESTS_PER_IP_PER_WINDOW, jobs: MAX_REQUESTS_PER_IP_PER_WINDOW })
    expect(logged(CEILING_LINE)).toBe(0)

    // The sixty-first: answered the same, and nothing reaches the queue.
    expect(await requestFrom(t, DEFAULT_IP, 'one-more@example.test')).toBeNull()
    expect(await queued(t)).toEqual({ rows: MAX_REQUESTS_PER_IP_PER_WINDOW, jobs: MAX_REQUESTS_PER_IP_PER_WINDOW })
    const row = await counterOf(t, DEFAULT_IP)
    expect(row?.requests).toBe(MAX_REQUESTS_PER_IP_PER_WINDOW)
    expect(row?.refusedAt).toBe(FIXED_NOW)
    expect(logged(CEILING_LINE)).toBe(1)

    // Later refusals in the window: still nothing queued, and no second line — a
    // stranger can reach this branch at will, so it must not be a log-flood lever.
    for (let n = 0; n < 3; n++) expect(await requestFrom(t, DEFAULT_IP)).toBeNull()
    expect(await queued(t)).toEqual({ rows: MAX_REQUESTS_PER_IP_PER_WINDOW, jobs: MAX_REQUESTS_PER_IP_PER_WINDOW })
    expect(logged(CEILING_LINE)).toBe(1)
    // The line carries no key: an IP is personal data, and the log outlives the table.
    expect(JSON.stringify(error.mock.calls)).not.toContain(DEFAULT_IP)

    // THE FALSIFICATION: another caller in the same hour is untouched by this one's ceiling.
    expect(await requestFrom(t, '198.51.100.9')).toBeNull()
    expect(await queued(t)).toEqual({ rows: MAX_REQUESTS_PER_IP_PER_WINDOW + 1, jobs: MAX_REQUESTS_PER_IP_PER_WINDOW + 1 })
  })

  it('a refused request answers exactly like an admitted one', async () => {
    const t = newBackend()
    await seedAtCeiling(t, DEFAULT_IP)
    const refused = await requestFrom(t, DEFAULT_IP)
    const admitted = await requestFrom(t, '198.51.100.9')
    expect(refused).toBeNull()
    expect(admitted).toBe(refused)
  })

  it('the next window starts again at zero', async () => {
    const t = newBackend()
    await seedAtCeiling(t, DEFAULT_IP)
    expect(await requestFrom(t, DEFAULT_IP)).toBeNull()
    expect(await queued(t)).toEqual({ rows: 0, jobs: 0 })

    vi.setSystemTime(attemptWindowStart(FIXED_NOW) + ATTEMPT_WINDOW_MS)
    expect(await requestFrom(t, DEFAULT_IP)).toBeNull()
    expect(await queued(t)).toEqual({ rows: 1, jobs: 1 })
    expect(await counterOf(t, DEFAULT_IP)).toMatchObject({ requests: 1 })
    // The old hour's row is still there until the prune; it answers nothing now.
    expect(await all(t, 'signInIpCounters')).toHaveLength(2)
  })

  it('a request with NO IP and one with an IP that is not an address are refused the same way', async () => {
    const t = newBackend()
    for (const ip of [null, 'unknown', '203.0.113.7:443', '']) {
      expect(await requestFrom(t, ip), String(ip)).toBeNull()
    }
    expect(await queued(t)).toEqual({ rows: 0, jobs: 0 })
    expect(await all(t, 'signInIpCounters')).toEqual([])
    // Every one leaves its trace: no caller can choose to land here, so a run of
    // these is a platform change to look at, not a lever.
    expect(logged(NO_IP_LINE)).toBe(4)
    expect(error.mock.calls.filter(([line]) => line === NO_IP_LINE).map(([, detail]) => detail)).toEqual([
      { reason: 'absent' },
      { reason: 'not-an-address' },
      { reason: 'not-an-address' },
      { reason: 'not-an-address' },
    ])

    // THE FALSIFICATION: the same request with an address is queued.
    expect(await requestFrom(t, DEFAULT_IP)).toBeNull()
    expect(await queued(t)).toEqual({ rows: 1, jobs: 1 })
  })

  it('every host in one IPv6 /64 shares a counter, and the next /64 does not', async () => {
    const t = newBackend()
    await seedAtCeiling(t, '2001:db8:0:1::/64')

    for (const host of ['2001:db8:0:1::1', '2001:db8:0:1:ffff:ffff:ffff:fffe', '[2001:DB8:0:1::abcd]']) {
      expect(await requestFrom(t, host), host).toBeNull()
    }
    expect(await queued(t)).toEqual({ rows: 0, jobs: 0 })

    // THE FALSIFICATION: the neighbouring /64 is its own caller.
    expect(await requestFrom(t, '2001:db8:0:2::1')).toBeNull()
    expect(await queued(t)).toEqual({ rows: 1, jobs: 1 })
    expect(await counterOf(t, '2001:db8:0:2::/64')).toMatchObject({ requests: 1 })
  })

  it('an IPv4-mapped IPv6 address counts against its IPv4', async () => {
    const t = newBackend()
    await requestFrom(t, '::ffff:203.0.113.7')
    await requestFrom(t, DEFAULT_IP)
    expect(await counterOf(t, DEFAULT_IP)).toMatchObject({ requests: 2 })
    expect(await all(t, 'signInIpCounters')).toHaveLength(1)

    await t.run(async (ctx) => {
      const row = await ctx.db.query('signInIpCounters').first()
      if (row === null) throw new Error('no counter row')
      await ctx.db.patch(row._id, { requests: MAX_REQUESTS_PER_IP_PER_WINDOW })
    })
    expect(await requestFrom(t, '::ffff:cb00:7107')).toBeNull()
    expect(await queued(t)).toEqual({ rows: 2, jobs: 2 })

    // THE FALSIFICATION: a different mapped address is a different caller.
    expect(await requestFrom(t, '::ffff:203.0.113.8')).toBeNull()
    expect(await queued(t)).toEqual({ rows: 3, jobs: 3 })
  })

  it('the ceiling is blind to the address: a member, a stranger and garbage are counted alike', async () => {
    const t = newBackend()
    await t.mutation(internal.registration.registerMember, { email: 'member@example.test', isAdmin: false })
    for (const email of ['member@example.test', 'stranger@example.test', 'mailto:nobody']) {
      expect(await requestFrom(t, DEFAULT_IP, email)).toBeNull()
    }
    expect(await counterOf(t, DEFAULT_IP)).toMatchObject({ requests: 3 })
    expect(await queued(t)).toEqual({ rows: 3, jobs: 3 })
  })
})
