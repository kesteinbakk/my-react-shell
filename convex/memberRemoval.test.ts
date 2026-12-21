// @vitest-environment edge-runtime
//
// ERASURE, EXERCISED — `memberRemoval.eraseMember` walks BOTH of a person's keys.
//
// A person here is two keys: `users._id`, which every library table hangs off, and
// the normalised address, which `signInChallenges`, `signInAttempts`,
// `signInRequests` and `authRateLimits` are keyed on because a challenge exists
// before any identity does. A walk from the `users` row cannot see the second set at
// all — so the test seeds every table under both keys, for the person and for a
// bystander, erases the person, and requires that exactly the person's rows went.
//
// Where a writer exists it is used: registration for the person, the challenge's and
// the attempt record's own writers (one attempt typed with different casing and
// spacing, the way a stranger would), and the library's own `auth:signIn` for the
// rate-limit row. The request row is inserted in the form the enqueue stores, rather
// than through the endpoint: this suite runs on real timers, so the decision the
// endpoint queues would fire mid-test and take the row. Sessions, refresh tokens,
// accounts and verification codes are inserted directly — minting a session needs a
// signing key this repo lacks, and no function in this provider shape writes the
// other two. The erase path walks them anyway, because a copier's next provider will.
//
// Erasing while a sign-in is between its hops is `signIn.test.ts`.

import { describe, expect, it } from 'vitest'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { normalizeEmail } from './authGate'
import { OTP_REDEEM_PROVIDER_ID } from './signInChallengeCore'
import { recordSignInAttempt, signInRequestEmail } from './signInGate'
import { all, newBackend, register, storeChallenge, type Backend } from './test.helpers'

const MEMBER = 'member@example.test'
const BYSTANDER = 'bystander@example.test'
const CODE = '31415926'
const DAY_MS = 24 * 60 * 60 * 1000

/** One of everything, under both keys. */
async function seedEverything(t: Backend, userId: Id<'users'>, email: string): Promise<void> {
  // Key 1 — `users._id`.
  await t.run(async (ctx) => {
    const sessionId = await ctx.db.insert('authSessions', { userId, expirationTime: Date.now() + 30 * DAY_MS })
    // A refresh adds a row, so a session that has refreshed once holds two.
    await ctx.db.insert('authRefreshTokens', { sessionId, expirationTime: Date.now() + DAY_MS })
    await ctx.db.insert('authRefreshTokens', { sessionId, expirationTime: Date.now() + DAY_MS })
    const accountId = await ctx.db.insert('authAccounts', {
      userId,
      provider: OTP_REDEEM_PROVIDER_ID,
      providerAccountId: email,
    })
    await ctx.db.insert('authVerificationCodes', {
      accountId,
      provider: OTP_REDEEM_PROVIDER_ID,
      code: `not-a-real-hash-for-${email}`,
      expirationTime: Date.now() + DAY_MS,
    })
  })

  // Key 2 — the address.
  await storeChallenge(t, email, CODE)
  await t.run(async (ctx) => {
    await recordSignInAttempt(ctx, `  ${email.toUpperCase()} `, 'sent')
    await recordSignInAttempt(ctx, email, 'redeem-failed')
    await ctx.db.insert('signInRequests', { email: signInRequestEmail(normalizeEmail(` ${email.toUpperCase()}`)) })
  })
  // The library keys this row on exactly the string the caller put in `params.email`.
  expect(await t.action(api.auth.signIn, { params: { email, code: CODE } })).toEqual({ tokens: null })
}

describe('eraseMember', () => {
  it('removes the users row, its library rows, and the rows keyed on the address — and nobody else’s', async () => {
    const t = newBackend()
    const member = await register(t, MEMBER, { isAdmin: false })
    const bystander = await register(t, BYSTANDER, { isAdmin: false })
    await seedEverything(t, member, MEMBER)
    await seedEverything(t, bystander, BYSTANDER)

    const receipt = await t.mutation(internal.memberRemoval.eraseMember, { userId: member })

    expect(receipt).toEqual({
      users: 1,
      sessions: 1,
      refreshTokens: 2,
      accounts: 1,
      verificationCodes: 1,
      passkeys: 0,
      challenges: 1,
      attempts: 2,
      requests: 1,
      rateLimits: 1,
    })

    // Key 1 — only the bystander's rows are left.
    expect((await all(t, 'users')).map((row) => row._id)).toEqual([bystander])
    const sessions = await all(t, 'authSessions')
    expect(sessions.map((row) => row.userId)).toEqual([bystander])
    const bystanderSessions = new Set<string>(sessions.map((row) => row._id))
    const refreshTokens = await all(t, 'authRefreshTokens')
    expect(refreshTokens).toHaveLength(2)
    expect(refreshTokens.filter((row) => !bystanderSessions.has(row.sessionId))).toEqual([])
    const accounts = await all(t, 'authAccounts')
    expect(accounts.map((row) => row.userId)).toEqual([bystander])
    const bystanderAccounts = new Set<string>(accounts.map((row) => row._id))
    const codes = await all(t, 'authVerificationCodes')
    expect(codes).toHaveLength(1)
    expect(codes.filter((row) => !bystanderAccounts.has(row.accountId))).toEqual([])

    // Key 2 — the half a `users._id` walk cannot see.
    expect((await all(t, 'signInChallenges')).map((row) => row.email)).toEqual([BYSTANDER])
    const attempts = await all(t, 'signInAttempts')
    expect(attempts).toHaveLength(2)
    expect(attempts.filter((row) => row.email !== BYSTANDER)).toEqual([])
    expect((await all(t, 'signInRequests')).map((row) => row.email)).toEqual([BYSTANDER])
    expect((await all(t, 'authRateLimits')).map((row) => row.identifier)).toEqual([BYSTANDER])
  })
})
