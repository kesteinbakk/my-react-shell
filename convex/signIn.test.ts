// @vitest-environment edge-runtime
//
// THE REQUEST HALF, EXERCISED — `signIn.requestSignInCode`, the one unauthenticated
// endpoint this app defines, and the scheduled deliver behind it.
//
// What it promises: every caller gets the same answer (`null`) after the same wait
// (the fixed floor), whether the address is a member's, a stranger's, a deactivated
// person's, a throttled one or not an address at all — and only a registered, active
// member ends up with a challenge.
//
// THE FLOOR, UNDER FAKE TIMERS. The action sleeps out `SIGN_IN_REQUEST_FLOOR_MS` on
// `setTimeout`, and `convex-test` schedules with `setTimeout` too. Both are faked
// (`useBackendClock`), and `settle` fires only the timers a call has set, so the fake
// clock advances by exactly the pad: a branch's measured latency is the floor and
// nothing else, which is what lets these tests compare branches without waiting a
// real second each. Scheduled functions then finish under
// `finishAllScheduledFunctions(vi.runAllTimers)`.
//
// THE MAILED CODE is read from the development sender's log line — `SIGN_IN_CODE_LOG_ENABLED`
// is stubbed to `'true'` where a test needs a code to arrive, and `console.info` is
// spied. That line is the only place a plaintext code exists outside a mailbox.

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { api, internal } from './_generated/api'
import { OTP_REDEEM_REFUSED } from './otpRedeem'
import { SIGN_IN_CODE_LOG_ENV_VAR, SIGN_IN_REQUEST_FLOOR_MS } from './signIn'
import { OTP_REDEEM_PROVIDER_ID, hashSignInCode } from './signInChallengeCore'
import {
  all,
  challengesFor,
  newBackend,
  refusalOf,
  register,
  settle,
  useBackendClock,
  type Backend,
} from './test.helpers'

const MEMBER = 'member@example.test'
const STRANGER = 'stranger@example.test'
const DEACTIVATED = 'former@example.test'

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

/** Ask for a code the way anybody can, and measure the wait on the fake clock. */
async function request(t: Backend, email: unknown): Promise<{ result: null; elapsed: number }> {
  const before = Date.now()
  const result = await settle(t.action(api.signIn.requestSignInCode, { email }))
  return { result, elapsed: Date.now() - before }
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

describe('requestSignInCode — the one unauthenticated endpoint', () => {
  it('answers a registered and an unregistered address alike, and only the registered one ends with a challenge', async () => {
    vi.stubEnv(SIGN_IN_CODE_LOG_ENV_VAR, 'true')
    const t = newBackend()
    await register(t, MEMBER, { isAdmin: false })

    const registered = await request(t, MEMBER)
    const unregistered = await request(t, STRANGER)
    expect(registered.result).toBeNull()
    expect(unregistered.result).toBe(registered.result)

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
      expect((await request(t, email)).result).toBeNull()
    }
    // The argument validator must not refuse where the handler would not: a missing
    // address is answered like every other, not with a validation error.
    expect(await settle(t.action(api.signIn.requestSignInCode, {}))).toBeNull()

    await t.finishAllScheduledFunctions(vi.runAllTimers)

    expect(await all(t, 'signInChallenges')).toEqual([])
    const scheduled = await t.run(async (ctx) => await ctx.db.system.query('_scheduled_functions').collect())
    expect(scheduled).toEqual([])
    expect(mailed()).toEqual([])
    expect(await outcomes(t)).toEqual([
      ':invalid-address ×2',
      'mailto:member@example.test:invalid-address ×1',
      'member@example.test/reset:invalid-address ×1',
    ])
  })

  it('waits out the same floor on every branch', async () => {
    vi.stubEnv(SIGN_IN_CODE_LOG_ENV_VAR, 'true')
    const t = newBackend()
    await register(t, MEMBER, { isAdmin: false })
    await t.mutation(internal.registration.setMemberActive, {
      userId: await register(t, DEACTIVATED, { isAdmin: false }),
      isActive: false,
    })

    const branches: Array<[string, unknown]> = [
      ['sent', MEMBER],
      ['throttled', MEMBER],
      ['inactive', DEACTIVATED],
      ['not-registered', STRANGER],
      ['invalid-address', `mailto:${MEMBER}`],
      ['not a string', 42],
    ]
    const answers: string[] = []
    for (const [branch, email] of branches) {
      const { result, elapsed } = await request(t, email)
      answers.push(`${branch}: ${JSON.stringify(result)} after ${elapsed}ms`)
    }
    expect(answers).toEqual(branches.map(([branch]) => `${branch}: null after ${SIGN_IN_REQUEST_FLOOR_MS}ms`))

    await t.finishAllScheduledFunctions(vi.runAllTimers)
    // The branches really differed — the attempt record says so — and the caller
    // could not tell them apart.
    expect(await outcomes(t)).toEqual([
      ':invalid-address ×1',
      'former@example.test:inactive ×1',
      'mailto:member@example.test:invalid-address ×1',
      'member@example.test:sent ×1',
      'member@example.test:throttled ×1',
      'stranger@example.test:not-registered ×1',
    ])
  })

  it('with the development sender switched off, no code is logged and no challenge is left behind', async () => {
    // Absent is the state every deployment starts in, and it must fail closed.
    vi.stubEnv(SIGN_IN_CODE_LOG_ENV_VAR, undefined)
    const t = newBackend()
    await register(t, MEMBER, { isAdmin: false })

    expect((await request(t, MEMBER)).result).toBeNull()
    await t.finishAllScheduledFunctions(vi.runAllTimers)

    expect(mailed()).toEqual([])
    expect(await challengesFor(t, MEMBER)).toEqual([])
    // The `sent` row is written before the send, so a broken seam still spends the
    // budget — the cost `signInGate.MAX_SENDS_PER_ADDRESS_PER_WINDOW` names.
    expect(await outcomes(t)).toEqual(['member@example.test:send-failed ×1', 'member@example.test:sent ×1'])
  })

  it('the whole chain — register, request, mail, redeem — through one normaliser across three spellings', async () => {
    vi.stubEnv(SIGN_IN_CODE_LOG_ENV_VAR, 'true')
    const t = newBackend()
    const CASEY = 'casey@example.test'

    const userId = await register(t, '  Casey@Example.TEST ', { isAdmin: false })
    expect((await all(t, 'users')).map((row) => row.email)).toEqual([CASEY])

    expect((await request(t, 'CASEY@example.test')).result).toBeNull()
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
