// @vitest-environment edge-runtime
//
// THE REQUEST HALF, EXERCISED — `signIn.requestSignInCode`, the one unauthenticated
// endpoint this app defines, and the scheduled decision and deliver behind it.
//
// What it promises: every caller gets the same answer (`null`) after the same work —
// one count on the caller's own per-IP counter, one request row and one queued
// decision, nothing about the address read and nothing else written —
// whether the address is a member's, a stranger's, a deactivated person's, a
// throttled one or not an address at all. The branches diverge only behind the
// scheduler, only a registered, active member ends up with a challenge, and no
// address is ever handed to the scheduler.
//
// OBSERVING THE REQUEST PATH ON ITS OWN. `useBackendClock` fakes `setTimeout`, which
// is what `convex-test` schedules with, so a plain `await t.action(requestSignInCode)`
// returns with the decision it queued still pending: whatever the test reads next is
// the request path's work and nothing after it. `vi.runOnlyPendingTimers()` plus
// `finishInProgressScheduledFunctions()` then runs one hop — the decision; the send
// it queues stays parked — and `finishAllScheduledFunctions(vi.runAllTimers)` runs
// the whole chain. Nothing here fires timers while a call is still in flight.
//
// THE MAILED CODE is read from the development sender's log line — `SIGN_IN_CODE_LOG_ENABLED`
// is stubbed to `'true'` where a test needs a code to arrive, and `console.info` is
// spied. That line is the only place a plaintext code exists outside a mailbox.
//
// THE CALLER'S IP. `convex-test` builds contexts with no `meta`, so the one reader
// (`convex/requestIp.ts`) is replaced with a fixed address. Every request here comes
// from it, and none of these tests comes near the per-IP ceiling; the ceiling itself
// is `convex/signInIpGuard.test.ts`.

import { getFunctionName } from 'convex/server'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { api, internal } from './_generated/api'
import { MAX_STORED_EMAIL_LENGTH, normalizeEmail } from './authGate'
import { OTP_REDEEM_REFUSED } from './otpRedeem'
import { SIGN_IN_CODE_LOG_ENV_VAR } from './signIn'
import { OTP_REDEEM_PROVIDER_ID, hashSignInCode } from './signInChallengeCore'
import {
  all,
  challengesFor,
  newBackend,
  refusalOf,
  register,
  scheduledJobs,
  useBackendClock,
  type Backend,
} from './test.helpers'

vi.mock('./requestIp', () => ({ requestIp: async () => '203.0.113.7' }))

const MEMBER = 'member@example.test'
const STRANGER = 'stranger@example.test'
const DEACTIVATED = 'former@example.test'

/** The name `_scheduled_functions` records a job under. */
const PROCESS = getFunctionName(internal.signIn.processSignInRequest)
const DELIVER = getFunctionName(internal.signIn.deliverSignInCode)

/** The development sender's output, captured per test. */
let info: MockInstance<typeof console.info>

beforeEach(() => {
  useBackendClock()
  info = vi.spyOn(console, 'info').mockImplementation(() => {})
  // The deliver logs a line when a send fails; the tests read rows, not the log.
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

/** Ask for a code the way anybody can. Returns with everything it scheduled still
 *  pending — see the header. */
async function request(t: Backend, email: unknown): Promise<null> {
  return await t.action(api.signIn.requestSignInCode, { email })
}

/** Every code the development sender mailed, in order. */
function mailed(): Array<{ email: string; code: string }> {
  const out: Array<{ email: string; code: string }> = []
  for (const [, payload] of info.mock.calls) {
    if (typeof payload !== 'object' || payload === null) continue
    if (!('email' in payload) || !('code' in payload)) continue
    if (typeof payload.email !== 'string' || typeof payload.code !== 'string') continue
    out.push({ email: payload.email, code: payload.code })
  }
  return out
}

/** The attempt record, as `address:outcome ×count`, sorted. */
async function outcomes(t: Backend): Promise<string[]> {
  return (await all(t, 'signInAttempts')).map((row) => `${row.email}:${row.outcome} ×${row.count}`).sort()
}

/** The scheduler's jobs as `name state`, in the order they were scheduled. */
async function jobs(t: Backend): Promise<string[]> {
  return (await scheduledJobs(t)).map((job) => `${job.name} ${job.state.kind}`)
}

/* -------------------------------------------------------------------------- */
/* The request path                                                            */
/* -------------------------------------------------------------------------- */

/** Everything the backend holds that a request could change. */
async function backendState(t: Backend) {
  return {
    requests: await all(t, 'signInRequests'),
    jobs: await scheduledJobs(t),
    attempts: await all(t, 'signInAttempts'),
    challenges: await all(t, 'signInChallenges'),
    users: await all(t, 'users'),
    ipRequests: (await all(t, 'signInIpCounters')).reduce((sum, row) => sum + row.requests, 0),
    mailed: mailed().length,
  }
}

/**
 * What one call to the endpoint did before anything behind the scheduler ran —
 * every fact that could differ between inputs, with the input itself factored
 * out. Taken around a plain `await`, so the decision it queued has not run.
 */
async function requestPathEffects(t: Backend, args: { email?: unknown }) {
  const before = await backendState(t)
  const result = await t.action(api.signIn.requestSignInCode, args)
  const after = await backendState(t)

  const isNew = <Row extends { _id: string }>(row: Row, earlier: Row[]) => !earlier.some((old) => old._id === row._id)
  const newRequests = after.requests.filter((row) => isNew(row, before.requests))
  const newJobs = after.jobs.filter((job) => isNew(job, before.jobs))
  const keptJobs = after.jobs.filter((job) => !isNew(job, before.jobs))
  return {
    result,
    newRequestRows: newRequests.length,
    requestRowsGone: before.requests.filter((row) => isNew(row, after.requests)).length,
    newJobs: newJobs.map((job) => ({
      name: job.name,
      state: job.state.kind,
      args: Object.keys(job.args[0]).sort(),
      carriesItsOwnRow: newRequests.length === 1 && job.args[0].requestId === newRequests[0]._id,
    })),
    earlierJobsUntouched: JSON.stringify(keptJobs) === JSON.stringify(before.jobs),
    attemptRecordUntouched: JSON.stringify(after.attempts) === JSON.stringify(before.attempts),
    challengesUntouched: JSON.stringify(after.challenges) === JSON.stringify(before.challenges),
    usersUntouched: JSON.stringify(after.users) === JSON.stringify(before.users),
    ipRequestsCounted: after.ipRequests - before.ipRequests,
    mailed: after.mailed - before.mailed,
  }
}

/** The request path's work, whatever was typed: one count against the caller's IP,
 *  one row, one queued decision carrying that row's id and nothing else, and not one
 *  other write. */
const REQUEST_PATH_EFFECTS = {
  result: null,
  newRequestRows: 1,
  requestRowsGone: 0,
  newJobs: [{ name: PROCESS, state: 'pending', args: ['requestId'], carriesItsOwnRow: true }],
  earlierJobsUntouched: true,
  attemptRecordUntouched: true,
  challengesUntouched: true,
  usersUntouched: true,
  ipRequestsCounted: 1,
  mailed: 0,
}

/** Far past the cap, so what is stored and what is recorded are both capped. */
const OVERLONG = 'x'.repeat(10_000)

describe('requestSignInCode — the one unauthenticated endpoint', () => {
  it('does the same work for every input before anything behind it runs — and only then do they diverge', async () => {
    vi.stubEnv(SIGN_IN_CODE_LOG_ENV_VAR, 'true')
    const t = newBackend()
    await register(t, MEMBER, { isAdmin: false })
    await t.mutation(internal.registration.setMemberActive, {
      userId: await register(t, DEACTIVATED, { isAdmin: false }),
      isActive: false,
    })

    // `sent` first, and carried through to the mail, so every later request meets a
    // backend holding a send, a challenge and a finished chain — and the second
    // request for MEMBER is the throttled branch. The request path must notice none
    // of it.
    const effects: Array<[string, unknown]> = [['sent', await requestPathEffects(t, { email: MEMBER })]]
    await t.finishAllScheduledFunctions(vi.runAllTimers)
    expect(mailed().map(({ email }) => email)).toEqual([MEMBER])

    const rest: Array<[string, { email?: unknown }]> = [
      ['throttled', { email: MEMBER }],
      ['inactive', { email: DEACTIVATED }],
      ['not-registered', { email: STRANGER }],
      ['invalid-address', { email: `mailto:${MEMBER}` }],
      ['overlong', { email: OVERLONG }],
      ['not a string', { email: 42 }],
      // The argument validator must not refuse where the handler would not: a
      // missing address is answered like every other, not with a validation error.
      ['missing', {}],
    ]
    for (const [branch, args] of rest) effects.push([branch, await requestPathEffects(t, args)])

    expect(effects).toEqual(effects.map(([branch]) => [branch, REQUEST_PATH_EFFECTS]))

    // Behind the scheduler the branches really differ — the attempt record says so —
    // and the caller could not tell them apart.
    await t.finishAllScheduledFunctions(vi.runAllTimers)
    expect(await outcomes(t)).toEqual(
      [
        ':invalid-address ×2',
        'former@example.test:inactive ×1',
        'mailto:member@example.test:invalid-address ×1',
        'member@example.test:sent ×1',
        'member@example.test:throttled ×1',
        'stranger@example.test:not-registered ×1',
        `${OVERLONG.slice(0, MAX_STORED_EMAIL_LENGTH)}:invalid-address ×1`,
      ].sort(),
    )
    expect(mailed().map(({ email }) => email)).toEqual([MEMBER])
    expect(await all(t, 'signInChallenges')).toHaveLength(1)
    // Every request row was taken by its decision.
    expect(await all(t, 'signInRequests')).toEqual([])
  })

  it('answers a registered and an unregistered address alike, and only the registered one ends with a challenge', async () => {
    vi.stubEnv(SIGN_IN_CODE_LOG_ENV_VAR, 'true')
    const t = newBackend()
    await register(t, MEMBER, { isAdmin: false })

    const registered = await request(t, MEMBER)
    const unregistered = await request(t, STRANGER)
    expect(registered).toBeNull()
    expect(unregistered).toBe(registered)

    await t.finishAllScheduledFunctions(vi.runAllTimers)

    expect(await challengesFor(t, MEMBER)).toHaveLength(1)
    expect(await challengesFor(t, STRANGER)).toEqual([])
    expect(await all(t, 'signInChallenges')).toHaveLength(1)
    expect(mailed().map(({ email }) => email)).toEqual([MEMBER])
    // A login field writes a challenge, never an identity.
    expect(await all(t, 'users')).toHaveLength(1)
  })

  it('answers a malformed, wrong-typed or missing address alike, and writes no challenge', async () => {
    vi.stubEnv(SIGN_IN_CODE_LOG_ENV_VAR, 'true')
    const t = newBackend()
    // Registered, so a pasted link or path around THIS address is the malformed input.
    await register(t, MEMBER, { isAdmin: false })

    for (const email of [`mailto:${MEMBER}`, `${MEMBER}/reset`, 42]) {
      expect(await request(t, email)).toBeNull()
    }
    expect(await t.action(api.signIn.requestSignInCode, {})).toBeNull()

    await t.finishAllScheduledFunctions(vi.runAllTimers)

    expect(await all(t, 'signInChallenges')).toEqual([])
    // Four decisions ran, and not one of them handed anything on to a send.
    expect(await jobs(t)).toEqual(Array.from({ length: 4 }, () => `${PROCESS} success`))
    expect(mailed()).toEqual([])
    expect(await outcomes(t)).toEqual([
      ':invalid-address ×2',
      'mailto:member@example.test:invalid-address ×1',
      'member@example.test/reset:invalid-address ×1',
    ])
  })

  it('refuses an overlong address as invalid, even when its first 254 characters are a member’s', async () => {
    vi.stubEnv(SIGN_IN_CODE_LOG_ENV_VAR, 'true')
    const t = newBackend()
    const LONGEST = `${'a'.repeat(MAX_STORED_EMAIL_LENGTH - '@example.test'.length)}@example.test`
    expect(LONGEST).toHaveLength(MAX_STORED_EMAIL_LENGTH)
    await register(t, LONGEST, { isAdmin: false })

    // One character past the cap, and a SPACE past it: the decision normalises what
    // the request row stored, and a trim would take a trailing space away and leave
    // exactly the member's address.
    await request(t, `${LONGEST}x`)
    await request(t, `${LONGEST} and more`)
    expect((await all(t, 'signInRequests')).map((row) => row.email.length)).toEqual([
      MAX_STORED_EMAIL_LENGTH + 1,
      MAX_STORED_EMAIL_LENGTH + 1,
    ])

    await t.finishAllScheduledFunctions(vi.runAllTimers)
    expect(mailed()).toEqual([])
    expect(await all(t, 'signInChallenges')).toEqual([])
    // Filed as a direct request would file it: invalid, keyed on the first 254.
    expect(await outcomes(t)).toEqual([`${LONGEST}:invalid-address ×2`])
  })

  it('with the development sender switched off, no code is logged and no challenge is left behind', async () => {
    // Absent is the state every deployment starts in, and it must fail closed.
    vi.stubEnv(SIGN_IN_CODE_LOG_ENV_VAR, undefined)
    const t = newBackend()
    await register(t, MEMBER, { isAdmin: false })

    expect(await request(t, MEMBER)).toBeNull()
    await t.finishAllScheduledFunctions(vi.runAllTimers)

    expect(mailed()).toEqual([])
    expect(await challengesFor(t, MEMBER)).toEqual([])
    // The `sent` row is written before the send, so a broken seam still spends the
    // budget — the cost `signInGate.MAX_SENDS_PER_ADDRESS_PER_WINDOW` names. The
    // failure is filed through that row, the address read back from it.
    expect(await outcomes(t)).toEqual(['member@example.test:send-failed ×1', 'member@example.test:sent ×1'])
  })

  it('the whole chain — register, request, mail, redeem — through one normaliser across three spellings', async () => {
    vi.stubEnv(SIGN_IN_CODE_LOG_ENV_VAR, 'true')
    const t = newBackend()
    const CASEY = 'casey@example.test'

    const userId = await register(t, '  Casey@Example.TEST ', { isAdmin: false })
    expect((await all(t, 'users')).map((row) => row.email)).toEqual([CASEY])

    expect(await request(t, 'CASEY@example.test')).toBeNull()
    await t.finishAllScheduledFunctions(vi.runAllTimers)

    const mail = mailed()
    expect(mail.map(({ email }) => email)).toEqual([CASEY])
    expect(await challengesFor(t, CASEY)).toHaveLength(1)

    // The redemption door normalises too: a wrong code under a third spelling lands on
    // the same challenge and spends one of its guesses — the counter a second
    // normaliser would hand out fresh per casing.
    const wrong = mail[0].code === '00000000' ? '11111111' : '00000000'
    const refusal = await refusalOf(
      t.action(api.auth.signIn, {
        provider: OTP_REDEEM_PROVIDER_ID,
        params: { email: ' casey@EXAMPLE.test', code: wrong },
      }),
    )
    expect(refusal.data).toEqual({ code: OTP_REDEEM_REFUSED })
    const [challenge] = await challengesFor(t, CASEY)
    expect(challenge.failedAttempts).toBe(1)

    // The mailed code redeems. Through the consume mutation — where every decision is
    // made — because minting the session itself needs a signing key this repo lacks.
    expect(
      await t.mutation(internal.otpRedeem.consumeSignInChallenge, {
        email: CASEY,
        codeHash: await hashSignInCode(mail[0].code),
      }),
    ).toEqual({ userId })
    const sent = (await all(t, 'signInAttempts')).filter((row) => row.outcome === 'sent')
    expect(sent).toHaveLength(1)
    expect(sent[0].verifiedAt).toBeTypeOf('number')
    expect(await all(t, 'users')).toHaveLength(1)
  })
})

/* -------------------------------------------------------------------------- */
/* What the scheduler is handed                                                */
/* -------------------------------------------------------------------------- */

/**
 * Every place an address shows in what the scheduler persisted — a job's arguments
 * or its state — as `name: what was found`. Looks for each address as typed, as
 * normalised (in a lowercased copy, so no casing hides it), and for any `@` at all.
 */
function addressesIn(
  persisted: Array<{ name: string; args: unknown[]; state: unknown }>,
  typed: string[],
): string[] {
  const found: string[] = []
  for (const job of persisted) {
    const text = JSON.stringify({ args: job.args, state: job.state })
    for (const address of typed) {
      if (text.includes(address)) found.push(`${job.name}: ${JSON.stringify(address)}`)
      if (text.toLowerCase().includes(normalizeEmail(address))) found.push(`${job.name}: ${normalizeEmail(address)}`)
    }
    if (text.includes('@')) found.push(`${job.name}: an @`)
  }
  return found
}

describe('no address reaches the scheduler', () => {
  it('the check finds an address where a hand-off by address would put one', () => {
    // What `_scheduled_functions` would hold if the deliver were handed `{ email }`:
    // the assertion below must be able to fail, and this is it failing.
    expect(addressesIn([{ name: DELIVER, args: [{ email: MEMBER }], state: { kind: 'success' } }], [MEMBER])).not.toEqual([])
  })

  it('after a member’s and a stranger’s full chains — sent, refused and failed alike — no job holds an address', async () => {
    const TYPED = ['  Member@Example.TEST ', ' STRANGER@example.Test  ']

    for (const developmentSender of ['true', undefined]) {
      vi.stubEnv(SIGN_IN_CODE_LOG_ENV_VAR, developmentSender)
      const t = newBackend()
      await register(t, MEMBER, { isAdmin: false })

      for (const email of TYPED) expect(await request(t, email)).toBeNull()
      await t.finishAllScheduledFunctions(vi.runAllTimers)

      // The chains ran: both decisions, and the member's send — mailed, or failed and filed.
      expect(await jobs(t)).toEqual([`${PROCESS} success`, `${PROCESS} success`, `${DELIVER} success`])
      expect(await outcomes(t)).toEqual(
        developmentSender === 'true'
          ? ['member@example.test:sent ×1', 'stranger@example.test:not-registered ×1']
          : [
              'member@example.test:send-failed ×1',
              'member@example.test:sent ×1',
              'stranger@example.test:not-registered ×1',
            ],
      )

      expect(addressesIn(await scheduledJobs(t), [...TYPED, MEMBER, STRANGER])).toEqual([])
    }
  })
})

/* -------------------------------------------------------------------------- */
/* The send                                                                    */
/* -------------------------------------------------------------------------- */

describe('deliverSignInCode', () => {
  it('stores and mails nothing for an attempt row that is not a send', async () => {
    vi.stubEnv(SIGN_IN_CODE_LOG_ENV_VAR, 'true')
    const t = newBackend()
    await register(t, MEMBER, { isAdmin: false })

    // A stranger's refusal, and a member's throttle: rows a wrong id could name.
    await request(t, STRANGER)
    await request(t, MEMBER)
    await request(t, MEMBER)
    await t.finishAllScheduledFunctions(vi.runAllTimers)
    const refusals = (await all(t, 'signInAttempts')).filter((row) => row.outcome !== 'sent')
    expect(refusals.map((row) => row.outcome).sort()).toEqual(['not-registered', 'throttled'])
    const before = { mail: mailed().length, challenges: await all(t, 'signInChallenges'), record: await outcomes(t) }

    for (const row of refusals) {
      expect(await t.action(internal.signIn.deliverSignInCode, { sentAttemptId: row._id })).toBeNull()
    }

    expect(mailed()).toHaveLength(before.mail)
    expect(await all(t, 'signInChallenges')).toEqual(before.challenges)
    expect(await outcomes(t)).toEqual(before.record)
  })
})

/* -------------------------------------------------------------------------- */
/* Erasure, between the hops                                                   */
/* -------------------------------------------------------------------------- */

describe('erasure reaches a sign-in already under way', () => {
  it('erased between the request and its decision: no attempt row, no send, no mail', async () => {
    vi.stubEnv(SIGN_IN_CODE_LOG_ENV_VAR, 'true')
    const t = newBackend()
    const member = await register(t, MEMBER, { isAdmin: false })

    await request(t, MEMBER)
    await request(t, STRANGER)
    // Nothing behind the request path has run.
    expect(await jobs(t)).toEqual([`${PROCESS} pending`, `${PROCESS} pending`])

    expect(await t.mutation(internal.memberRemoval.eraseMember, { userId: member })).toMatchObject({
      requests: 1,
      attempts: 0,
    })
    expect(await t.mutation(internal.memberRemoval.eraseAddress, { email: STRANGER })).toEqual({
      challenges: 0,
      attempts: 0,
      requests: 1,
      rateLimits: 0,
    })
    await t.finishAllScheduledFunctions(vi.runAllTimers)

    // Both decisions ran, found their rows gone, and wrote and scheduled nothing.
    expect(await jobs(t)).toEqual([`${PROCESS} success`, `${PROCESS} success`])
    expect(await all(t, 'signInAttempts')).toEqual([])
    expect(await all(t, 'signInChallenges')).toEqual([])
    expect(await all(t, 'signInRequests')).toEqual([])
    expect(mailed()).toEqual([])
  })

  it('erased between the decision and the send: no challenge, no mail', async () => {
    vi.stubEnv(SIGN_IN_CODE_LOG_ENV_VAR, 'true')
    const t = newBackend()
    const member = await register(t, MEMBER, { isAdmin: false })
    await request(t, MEMBER)

    // One hop: the decision runs, and the send it queues stays parked.
    vi.runOnlyPendingTimers()
    await t.finishInProgressScheduledFunctions()
    expect(await jobs(t)).toEqual([`${PROCESS} success`, `${DELIVER} pending`])
    expect(await outcomes(t)).toEqual(['member@example.test:sent ×1'])

    expect(await t.mutation(internal.memberRemoval.eraseMember, { userId: member })).toMatchObject({
      attempts: 1,
      challenges: 0,
    })
    await t.finishAllScheduledFunctions(vi.runAllTimers)

    // The send found its `sent` row gone: nothing stored, nothing mailed, and nothing
    // recorded about the address after its erasure.
    expect(await jobs(t)).toEqual([`${PROCESS} success`, `${DELIVER} success`])
    expect(await all(t, 'signInChallenges')).toEqual([])
    expect(await all(t, 'signInAttempts')).toEqual([])
    expect(mailed()).toEqual([])
  })
})
