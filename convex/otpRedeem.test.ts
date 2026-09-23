// @vitest-environment edge-runtime
//
// THE REDEMPTION HALF, EXERCISED — `convex/otpRedeem.ts`, through both of its doors.
//
//   1. `consumeSignInChallenge`, the one transaction that reads, checks expiry,
//      compares, counts, deletes and decides. Every test here is written with the
//      input that would SUCCEED if the protection under test were missing: the
//      right code, a registered address, a row the prune has not reached.
//   2. `auth:signIn`, the library's public action — what anybody on the internet can
//      call, with any `params` they like. It is reached with a REGISTERED address,
//      because that is the address a refusal has to hold for.
//
// NOT EXERCISED: a SUCCESSFUL `auth:signIn`. Minting the session signs a JWT with
// `JWT_PRIVATE_KEY`, which this repo does not carry, so the success path is proven
// at the consume mutation — which is where every decision is made — and every
// `auth:signIn` test here is a refusal.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { MAX_REDEEM_ATTEMPTS_PER_CHALLENGE, OTP_REDEEM_REFUSED } from './otpRedeem'
import schema from './schema'
import { OTP_REDEEM_PROVIDER_ID, SIGN_IN_CODE_TTL_MS, hashSignInCode } from './signInChallengeCore'
import {
  all,
  challengesFor,
  newBackend,
  refusalOf,
  register,
  storeChallenge,
  useBackendClock,
  type Backend,
} from './test.helpers'

const MEMBER = 'member@example.test'
const STRANGER = 'stranger@example.test'
const CODE = '31415926'
const WRONG = '27182818'

async function consume(t: Backend, email: string, code: string): Promise<{ userId: Id<'users'> } | null> {
  return await t.mutation(internal.otpRedeem.consumeSignInChallenge, {
    email,
    codeHash: await hashSignInCode(code),
  })
}

async function deactivate(t: Backend, userId: Id<'users'>): Promise<void> {
  await t.mutation(internal.registration.setMemberActive, { userId, isActive: false })
}

beforeEach(() => {
  useBackendClock()
})

afterEach(() => {
  vi.useRealTimers()
})

/* -------------------------------------------------------------------------- */
/* The one transaction                                                         */
/* -------------------------------------------------------------------------- */

describe('consumeSignInChallenge — the one redemption transaction', () => {
  it('a correct code consumes the challenge and returns the member', async () => {
    const t = newBackend()
    const userId = await register(t, MEMBER, { isAdmin: false })
    await storeChallenge(t, MEMBER, CODE)

    expect(await consume(t, MEMBER, CODE)).toEqual({ userId })
    expect(await challengesFor(t, MEMBER)).toEqual([])
    expect(await all(t, 'users')).toHaveLength(1)
  })

  it('the same code a second time is refused — single use', async () => {
    const t = newBackend()
    const userId = await register(t, MEMBER, { isAdmin: false })
    await storeChallenge(t, MEMBER, CODE)

    expect(await consume(t, MEMBER, CODE)).toEqual({ userId })
    expect(await consume(t, MEMBER, CODE)).toBeNull()
    expect(await all(t, 'users')).toHaveLength(1)
  })

  it('an expired challenge is refused although no prune has run', async () => {
    const t = newBackend()
    await register(t, MEMBER, { isAdmin: false })
    const expiresAt = await storeChallenge(t, MEMBER, CODE)
    expect(expiresAt).toBe(Date.now() + SIGN_IN_CODE_TTL_MS)

    // The instant it expires. The row is still in the table — nothing has pruned it —
    // so the check inside the redemption is all that stands between it and a session.
    vi.setSystemTime(expiresAt)
    expect(await challengesFor(t, MEMBER)).toHaveLength(1)

    expect(await consume(t, MEMBER, CODE)).toBeNull()
    // Refused AND retired: a dead code does not linger for the next caller.
    expect(await challengesFor(t, MEMBER)).toEqual([])
    expect(await all(t, 'users')).toHaveLength(1)
  })

  it(`the ${MAX_REDEEM_ATTEMPTS_PER_CHALLENGE}th wrong guess destroys the challenge, and the right code after it is refused`, async () => {
    const t = newBackend()
    await register(t, MEMBER, { isAdmin: false })
    await storeChallenge(t, MEMBER, CODE)

    for (let guess = 1; guess < MAX_REDEEM_ATTEMPTS_PER_CHALLENGE; guess++) {
      expect(await consume(t, MEMBER, WRONG)).toBeNull()
    }
    // Counted on the row, one per guess — the refusal COMMITS, or the cap bounds nothing.
    const [survivor] = await challengesFor(t, MEMBER)
    expect(survivor.failedAttempts).toBe(MAX_REDEEM_ATTEMPTS_PER_CHALLENGE - 1)

    expect(await consume(t, MEMBER, WRONG)).toBeNull()
    expect(await challengesFor(t, MEMBER)).toEqual([])

    // The input that would succeed without the cap.
    expect(await consume(t, MEMBER, CODE)).toBeNull()
    expect(await all(t, 'users')).toHaveLength(1)
  })

  it('a correct code for a registered but inactive person is refused, and still spent', async () => {
    const t = newBackend()
    const userId = await register(t, MEMBER, { isAdmin: false })
    await storeChallenge(t, MEMBER, CODE)
    // Deactivated between the mail and the redemption — the membership decision is
    // taken again on this side, against the row as it is now.
    await deactivate(t, userId)

    expect(await consume(t, MEMBER, CODE)).toBeNull()
    expect(await challengesFor(t, MEMBER)).toEqual([])
    expect(await all(t, 'users')).toHaveLength(1)
  })

  it('a correct code for an address nobody registered is refused, and creates nobody', async () => {
    const t = newBackend()
    // What the request path never writes — the closest real case is a person erased
    // between the mail and the redemption. Proving control of a mailbox is not
    // membership: this is the input a find-or-create would turn into a `users` row.
    await storeChallenge(t, STRANGER, CODE)

    expect(await consume(t, STRANGER, CODE)).toBeNull()
    expect(await all(t, 'users')).toEqual([])
  })

  it('every refusal returns the same value, and none writes a users row', async () => {
    const t = newBackend()
    const results: Array<{ userId: Id<'users'> } | null> = []

    // No challenge.
    await register(t, 'a@example.test', { isAdmin: false })
    results.push(await consume(t, 'a@example.test', CODE))
    // A wrong code.
    await register(t, 'b@example.test', { isAdmin: false })
    await storeChallenge(t, 'b@example.test', CODE)
    results.push(await consume(t, 'b@example.test', WRONG))
    // A spent code.
    await register(t, 'c@example.test', { isAdmin: false })
    await storeChallenge(t, 'c@example.test', CODE)
    expect(await consume(t, 'c@example.test', CODE)).not.toBeNull()
    results.push(await consume(t, 'c@example.test', CODE))
    // A tripped cap.
    await register(t, 'd@example.test', { isAdmin: false })
    await storeChallenge(t, 'd@example.test', CODE)
    for (let guess = 0; guess < MAX_REDEEM_ATTEMPTS_PER_CHALLENGE; guess++) {
      results.push(await consume(t, 'd@example.test', WRONG))
    }
    results.push(await consume(t, 'd@example.test', CODE))
    // Deactivated.
    const e = await register(t, 'e@example.test', { isAdmin: false })
    await deactivate(t, e)
    await storeChallenge(t, 'e@example.test', CODE)
    results.push(await consume(t, 'e@example.test', CODE))
    // Never registered.
    await storeChallenge(t, 'f@example.test', CODE)
    results.push(await consume(t, 'f@example.test', CODE))
    // Malformed, and no code at all (the empty hash is the "nothing was sent" sentinel).
    results.push(await consume(t, 'mailto:a@example.test', CODE))
    results.push(
      await t.mutation(internal.otpRedeem.consumeSignInChallenge, { email: 'a@example.test', codeHash: '' }),
    )
    // Expired — last, because it moves the clock for everything after it.
    await register(t, 'g@example.test', { isAdmin: false })
    const expiresAt = await storeChallenge(t, 'g@example.test', CODE)
    vi.setSystemTime(expiresAt)
    results.push(await consume(t, 'g@example.test', CODE))

    expect(results).toEqual(results.map(() => null))
    // a, b, c, d, e and g — registration's rows, and not one more.
    expect(await all(t, 'users')).toHaveLength(6)
  })

  it('the challenge table has no index on the code hash — a redemption has to name the address', () => {
    // The runtime half of the structural pin in `signInInvariants.test.ts`: what the
    // deployment would actually be given.
    const fields = schema.tables.signInChallenges[' indexes']().flatMap((index) => index.fields)
    expect(fields).toContain('email')
    expect(fields).not.toContain('codeHash')
  })
})

/* -------------------------------------------------------------------------- */
/* The library's public door                                                   */
/* -------------------------------------------------------------------------- */

describe("auth:signIn — the library's own public door, for a registered address", () => {
  it('otp-redeem with no challenge row mints no session and inserts no users row, whatever the params', async () => {
    const t = newBackend()
    await register(t, MEMBER, { isAdmin: false })

    // What a caller MAY send, not what the form sends: `params` is `v.any()`.
    const attempts: Array<Record<string, unknown>> = [
      { email: MEMBER, code: CODE },
      { email: ` ${MEMBER.toUpperCase()} `, code: CODE },
      { email: MEMBER },
      { code: CODE },
      { email: [MEMBER], code: Number(CODE) },
      { email: MEMBER, code: CODE, userId: 'anything', sessionId: 'anything' },
    ]
    for (const params of attempts) {
      const refusal = await refusalOf(t.action(api.auth.signIn, { provider: OTP_REDEEM_PROVIDER_ID, params }))
      expect(refusal.data, JSON.stringify(params)).toEqual({ code: OTP_REDEEM_REFUSED })
    }

    expect(await all(t, 'users')).toHaveLength(1)
    expect(await all(t, 'authSessions')).toEqual([])
    expect(await all(t, 'authAccounts')).toEqual([])
  })

  it('no provider with a code inserts no users row — not even with the live code of a real challenge', async () => {
    const t = newBackend()
    const userId = await register(t, MEMBER, { isAdmin: false })
    await storeChallenge(t, MEMBER, CODE)

    // The library's bare-`?code=` route runs `verifyCodeAndSignIn` whatever this app
    // does. It is inert only because `authVerificationCodes` has no writer on this
    // provider list — so it cannot redeem the app's challenge even holding its code.
    expect(await t.action(api.auth.signIn, { params: { email: MEMBER, code: CODE } })).toEqual({ tokens: null })
    expect(await t.action(api.auth.signIn, { params: { code: CODE } })).toEqual({ tokens: null })

    expect(await all(t, 'users')).toHaveLength(1)
    expect(await all(t, 'authSessions')).toEqual([])
    expect(await all(t, 'authAccounts')).toEqual([])
    // The app's challenge was not touched by the library's door…
    const [challenge] = await challengesFor(t, MEMBER)
    expect(challenge.failedAttempts).toBe(0)
    // …and what that door DID write is one `authRateLimits` row, keyed on the string
    // the caller chose — the growth `crons.pruneAuthRateLimits` exists for.
    expect((await all(t, 'authRateLimits')).map((row) => row.identifier)).toEqual([MEMBER])

    // The app's own door still redeems the code for the person it was mailed to.
    expect(await consume(t, MEMBER, CODE)).toEqual({ userId })
  })

  it('every refusal class answers with the same error, and none mints or inserts anything', async () => {
    const t = newBackend()
    const classes: Array<{ name: string; arrange: () => Promise<Record<string, unknown>> }> = [
      {
        name: 'no challenge',
        arrange: async () => {
          await register(t, 'a@example.test', { isAdmin: false })
          return { email: 'a@example.test', code: CODE }
        },
      },
      {
        name: 'wrong code',
        arrange: async () => {
          await register(t, 'b@example.test', { isAdmin: false })
          await storeChallenge(t, 'b@example.test', CODE)
          return { email: 'b@example.test', code: WRONG }
        },
      },
      {
        name: 'expired',
        arrange: async () => {
          await register(t, 'c@example.test', { isAdmin: false })
          vi.setSystemTime(await storeChallenge(t, 'c@example.test', CODE))
          return { email: 'c@example.test', code: CODE }
        },
      },
      {
        name: 'spent',
        arrange: async () => {
          await register(t, 'd@example.test', { isAdmin: false })
          await storeChallenge(t, 'd@example.test', CODE)
          expect(await consume(t, 'd@example.test', CODE)).not.toBeNull()
          return { email: 'd@example.test', code: CODE }
        },
      },
      {
        name: 'capped',
        arrange: async () => {
          await register(t, 'e@example.test', { isAdmin: false })
          await storeChallenge(t, 'e@example.test', CODE)
          for (let guess = 0; guess < MAX_REDEEM_ATTEMPTS_PER_CHALLENGE; guess++) {
            await consume(t, 'e@example.test', WRONG)
          }
          return { email: 'e@example.test', code: CODE }
        },
      },
      {
        name: 'deactivated',
        arrange: async () => {
          await deactivate(t, await register(t, 'f@example.test', { isAdmin: false }))
          await storeChallenge(t, 'f@example.test', CODE)
          return { email: 'f@example.test', code: CODE }
        },
      },
      {
        name: 'never registered',
        arrange: async () => {
          await storeChallenge(t, STRANGER, CODE)
          return { email: STRANGER, code: CODE }
        },
      },
      {
        name: 'malformed address',
        arrange: async () => {
          await register(t, 'g@example.test', { isAdmin: false })
          await storeChallenge(t, 'g@example.test', CODE)
          return { email: 'mailto:g@example.test', code: CODE }
        },
      },
      {
        name: 'no code',
        arrange: async () => {
          await register(t, 'h@example.test', { isAdmin: false })
          await storeChallenge(t, 'h@example.test', CODE)
          return { email: 'h@example.test' }
        },
      },
    ]

    const answers: string[] = []
    for (const { name, arrange } of classes) {
      const params = await arrange()
      const refusal = await refusalOf(t.action(api.auth.signIn, { provider: OTP_REDEEM_PROVIDER_ID, params }))
      answers.push(`${name}: ${JSON.stringify(refusal.data)} / ${refusal.message}`)
    }

    // One code, one message, on every path — nothing a caller can tell apart.
    const first = answers[0].slice(answers[0].indexOf(':'))
    expect(answers[0]).toContain(JSON.stringify({ code: OTP_REDEEM_REFUSED }))
    expect(answers).toEqual(classes.map(({ name }) => `${name}${first}`))

    // a, b, c, d, e, f, g and h — registration's rows, and not one more.
    expect(await all(t, 'users')).toHaveLength(8)
    expect(await all(t, 'authSessions')).toEqual([])
    expect(await all(t, 'authAccounts')).toEqual([])
  })
})
