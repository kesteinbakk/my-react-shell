/**
 * TAKING ACCESS AWAY — the two ends `convex/registration.ts` does not own.
 *
 * Registration admits a person and flips their `isActive` flag; those are one
 * transaction each and they live there. The two operations below need something
 * a single gated mutation cannot do, which is why they are a module of their
 * own rather than three more exports beside `registerMember`:
 *
 *   - {@link revokeMemberAccess} needs an ACTION, because the library's
 *     `invalidateSessions` takes an action ctx and a mutation therefore cannot
 *     call it. It is the second half of a two-step contract whose ORDER is
 *     load-bearing, and putting both steps inside one function is what turns
 *     that contract from a docstring into code.
 *   - {@link eraseMember} needs TWO KEYS, because a person in this backend is
 *     not reachable from one.
 *
 * Both are `systemMutation`/`systemAction`, so the deployment's admin key
 * through the Convex CLI is the only thing that can reach them — never a
 * browser, never a signed-in person however privileged. Same authority, and the
 * same reasoning, as `registration.ts`'s module header.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * A PERSON HAS TWO KEYS. THIS IS THE WHOLE DIFFICULTY OF ERASURE HERE, AND IT
 * IS INVISIBLE FROM ANY ONE TABLE.
 *
 *   1. **`users._id`** — the identity key. `authSessions`, `authRefreshTokens`,
 *      `authAccounts` and (through an account) `authVerificationCodes` all hang
 *      off it. A walk from the `users` row reaches every one of them.
 *   2. **The normalised address string** — the pre-identity key.
 *      `signInChallenges`, `signInAttempts`, `signInRequests` and
 *      `authRateLimits` hold what the person TYPED, keyed on the string itself.
 *      **A `users._id` join cannot see any of them.** Not "might miss them":
 *      there is no column to join on.
 *
 * (`signInIpCounters`, the per-IP ceiling's counter, holds NEITHER key — an IP
 * key and a count, linked to no address and no person — so neither walk reaches
 * it and no erasure request could name a row of it. Its one-hour retention is
 * what bounds it; `convex/schema.ts` says so at the table.)
 *
 * So an erase path that walks `users` and "every library row keyed on it" —
 * which is how the contract phrases it, and how anyone would implement it — is
 * an incomplete erasure that looks complete. It leaves the person's address in
 * `signInAttempts` for the full thirty-day retention, plus whatever is live in
 * the other three. So this path names both keys it walks, and every table it
 * reaches through each.
 *
 * **THE ADDRESS KEY IS A DELIBERATE EXCEPTION TO *References are IDs*, NOT AN
 * OVERSIGHT** (`docs/guides/read-by-all/code-craft.md`). That rule says a
 * reference is the target's `_id` and never a mutable value, because joining on
 * a value turns a rename into a migration. It cannot apply here: a challenge is
 * written by an unauthenticated login field, at a moment when **no identity
 * exists yet and may never exist** — the address is a claim, not a person.
 * Keying it on a `users._id` would mean minting the identity to hold the claim,
 * which is the precise defect this whole backend is built against
 * (`docs/specifications/sign-in-identity.md`; code-craft → *A login field writes
 * a challenge, never an identity*). The exception is legitimate, and it is
 * charged for here: the cost of not having an id is that erasure, retention,
 * and any future "everything about this person" question each need both keys.
 * Said once, in this header, rather than rediscovered per table.
 *
 * The two keys agree only because ONE NORMALISER serves every writer
 * (`convex/authGate.ts`). `users.email` is stored in exactly the form the
 * challenge, attempt and lookup paths derive, so the address key can be read off
 * the `users` row rather than asked for separately — and {@link eraseMember}
 * derives it the way the writers derived it rather than by an argument about why
 * the two happen to agree.
 * ════════════════════════════════════════════════════════════════════════════
 *
 * ════════════════════════════════════════════════════════════════════════════
 * AND ONE LOCATION THIS PATH CANNOT REACH — WHICH IS WHY NOTHING PERSONAL IS
 * PUT THERE.
 *
 * **`_scheduled_functions`**, a Convex system table, persists the ARGUMENTS of
 * every scheduled call, and keeps a completed job for seven days. No app code
 * can delete a row in a system table: `ctx.db` cannot address one, and there is
 * no supported mutation that can. So a row there cannot be erased — only kept
 * free of personal data in the first place.
 *
 * It is. Every call this backend schedules carries ids or numbers and nothing
 * else: the sign-in request travels to its decision as the id of its
 * `signInRequests` row, and the send travels to the deliver as the id of its
 * `sent` attempt row, which reads the address back inside its own transaction
 * (`convex/signIn.ts`). Both rows are walked below, so once a person is erased
 * the ids left in the scheduler point at nothing. `convex/signInInvariants.test.ts`
 * holds every scheduled function's argument validator to ids and numbers, and
 * `convex/signIn.test.ts` reads the table after a full sign-in to show no address
 * is in it.
 *
 * **The residual is a failed job's error text.** Convex keeps a failed job's
 * error in the row, and an error whose message embeds a document — a
 * schema-validation failure on an insert, which is a code defect — could put an
 * address there for the job's seven days. Nothing on the sign-in path throws
 * such an error by design: the decision refuses by returning, and the deliver
 * catches everything. So the claim is "the arguments carry ids only", never "no
 * personal data can ever reach it".
 *
 * **It never holds a CODE either, and that is not luck.** The code is minted
 * inside the scheduled deliver, specifically so that no credential ever crosses
 * the scheduler boundary.
 *
 * ERASURE AND AN IN-FLIGHT SIGN-IN. The ids are also what puts a sign-in that is
 * already under way inside erasure's reach. Erased between the request and its
 * decision, the request row is gone, so the decision finds nothing and writes
 * nothing. Erased between the decision and the challenge write, the `sent` row is
 * gone, so the deliver stores nothing and mails nothing. Either way, nothing about
 * the person is written after the erasure. The one window left is an erase that
 * lands after the challenge write and before the mail leaves: that mail still
 * goes, carrying a code whose challenge the erase has already deleted, so it
 * cannot be redeemed.
 * ════════════════════════════════════════════════════════════════════════════
 *
 * ── WHAT THE OPERATOR RUNS ─────────────────────────────────────────────────
 *
 * Revoke a member's access (reversible; `registration:setMemberActive` with
 * `true` puts it back):
 *
 *     pnpm exec convex run memberRemoval:revokeMemberAccess '{"userId":"…"}'
 *
 * Erase a registered person — both keys, everything, irreversibly:
 *
 *     pnpm exec convex run memberRemoval:eraseMember '{"userId":"…"}'
 *
 * Erase somebody who was never registered — a stranger whose address reached
 * these tables only because they typed it into the public login box, which is
 * the erasure request this backend will actually receive:
 *
 *     pnpm exec convex run memberRemoval:eraseAddress '{"email":"them@example.test"}'
 *
 * Add `--prod` for production. Each prints what it deleted; the counts are the
 * operator's only receipt, so they are returned rather than logged.
 */

import { ConvexError, v } from 'convex/values'
import { internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
import { capStoredEmail, normalizeEmail } from './authGate'
import { invalidateSessions, systemAction, systemMutation } from './gates'
import { findMemberByEmail } from './registration'
import { signInRequestEmail } from './signInGate'

/**
 * What this module throws. Distinct from `gates.GateErrorCode` (may this caller
 * be here at all) and from `registration.RegistrationErrorCode` (what was wrong
 * with the write) — these answer *what was wrong with the target*.
 *
 * The audience is an operator reading a `convex run` result, so they are for
 * legibility rather than for client control flow. Closed union with `satisfies`
 * at every throw site, so a typo is a compile error rather than a string nobody
 * matches.
 */
export type RemovalErrorCode = 'not_found' | 'member_exists'

/* -------------------------------------------------------------------------- */
/* The receipts                                                                */
/* -------------------------------------------------------------------------- */

/** Rows deleted under the address key. */
export interface AddressErasureCounts {
  challenges: number
  attempts: number
  requests: number
  rateLimits: number
}

/** Rows deleted under both keys. `users` is always 1 — it is there so the
 *  receipt states the person was removed and not merely emptied around. */
export interface MemberErasureCounts extends AddressErasureCounts {
  users: number
  sessions: number
  refreshTokens: number
  accounts: number
  verificationCodes: number
}

/* -------------------------------------------------------------------------- */
/* The address key                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Delete everything held under the ADDRESS key. The half a `users._id` walk
 * cannot see.
 *
 * Shared by {@link eraseMember} and {@link eraseAddress} rather than written
 * twice, for the reason `authGate.ts` gives about the normaliser: the sharing is
 * the property. A second copy would be written by whoever needed it on a day
 * this comment was not open, and the table it forgot would be the one nobody
 * notices is still full.
 *
 * **IT DOES NOT VALIDATE THE ADDRESS, DELIBERATELY.** `authGate.isValidEmail`
 * refuses malformed input — and `signInAttempts` deliberately RECORDS malformed
 * input, because the endpoint that writes it is unauthenticated and must leave a
 * trace of whatever was typed (`invalid-address`). Applying the shape check here
 * would make the erase path unable to reach exactly the rows that a stranger's
 * unvalidated paste produced, which is the opposite of what an erasure is for.
 * Normalise, cap, walk.
 *
 * The key is derived the way the WRITERS derived it — `capStoredEmail(normalizeEmail(…))`
 * — rather than by an argument about why an already-normalised address needs
 * neither. Both are idempotent, so this costs nothing and removes the argument.
 * `signInRequests` has a writer of its own and so a derivation of its own,
 * `signInGate.signInRequestEmail`: it keeps an overlong address one character
 * above the cap, and the 254-character key would miss exactly those rows.
 *
 * **`signInRequests` is the one table here a stranger can fill for one address
 * without bound** — a row per request, deleted by the decision within seconds or
 * by the prune within the hour. A flood aimed at one address while its decisions
 * are still queued can therefore hand this walk more rows than one transaction
 * may read. The erase then fails whole, having deleted nothing, and succeeds when
 * re-run once the backlog has drained.
 *
 * **`authRateLimits` is only reached on an exact match, and that is a real
 * limit.** Its `identifier` is whatever the caller put in `params.email`
 * (`verifyCodeAndSignIn.js:22`) — never normalised by the library, and not
 * necessarily an address. A row written for `Them@Example.test` is a different
 * key from `them@example.test` and this walk cannot see it; the only index on
 * the table is `identifier`, so finding it would mean scanning. What bounds that
 * residual is `crons.pruneAuthRateLimits`: every row in that table is fully
 * recovered within an hour of its last failure and is deleted on the next run.
 * The address-keyed rows this app itself writes — `signInChallenges`,
 * `signInAttempts` and `signInRequests` — are always normalised, because this app
 * has one normaliser.
 *
 * **THE EMPTY STRING IS A REAL KEY HERE AND IS NOT GUARDED AGAINST.** A caller
 * who sent no address at all is queued as a request row keyed on `''`, and
 * `signInGate.decideSignInRequest` files it as an `invalid-address` attempt keyed
 * on `''`, so rows with that key exist. A `key === ''` early return would look
 * like defensive tidiness and would make exactly those rows unreachable by the
 * only path that can delete them.
 */
async function eraseAddressKeyedRows(
  ctx: MutationCtx,
  email: string,
): Promise<AddressErasureCounts> {
  const normalized = normalizeEmail(email)
  const key = capStoredEmail(normalized)

  const challenges = await ctx.db
    .query('signInChallenges')
    .withIndex('by_email', (q) => q.eq('email', key))
    .collect()
  for (const row of challenges) await ctx.db.delete(row._id)

  // `by_email_outcome_window` is (email, outcome, windowStart); an equality on
  // the leading field alone is the whole-address range. There is no separate
  // by-address index and none is needed.
  const attempts = await ctx.db
    .query('signInAttempts')
    .withIndex('by_email_outcome_window', (q) => q.eq('email', key))
    .collect()
  for (const row of attempts) await ctx.db.delete(row._id)

  // Deleting a queued request is what stops its decision: it finds the row gone
  // and writes nothing (`signIn.processSignInRequest`).
  const requests = await ctx.db
    .query('signInRequests')
    .withIndex('by_email', (q) => q.eq('email', signInRequestEmail(normalized)))
    .collect()
  for (const row of requests) await ctx.db.delete(row._id)

  const rateLimits = await ctx.db
    .query('authRateLimits')
    .withIndex('identifier', (q) => q.eq('identifier', key))
    .collect()
  for (const row of rateLimits) await ctx.db.delete(row._id)

  return {
    challenges: challenges.length,
    attempts: attempts.length,
    requests: requests.length,
    rateLimits: rateLimits.length,
  }
}

/* -------------------------------------------------------------------------- */
/* Both keys                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * ERASE A REGISTERED PERSON. Both keys, one transaction.
 *
 * The `users` row is read FIRST because it carries the address key, and deleted
 * LAST because it is the only way back to everything else. In one transaction
 * that ordering is presentational — Convex mutations are atomic, so either all
 * of this lands or none of it does. It stops being presentational the moment
 * anybody pages this across transactions: delete the `users` row in the first
 * page and the remaining rows are unreachable by any index this schema has, so
 * the paged version must keep that delete in the LAST page.
 *
 * **Whether it ever needs paging.** The counts are bounded per person rather
 * than per attacker — sessions by devices signed in, refresh tokens by how often
 * those sessions refreshed over their life (`authRefreshTokens` gains a row per
 * refresh, `refreshTokens.js:9`), attempts by the thirty-day retention. That is
 * the largest fan-out here and it is the one to measure before assuming a single
 * transaction is enough on an old, busy deployment.
 *
 * **What it does NOT do, and what that costs.** It does not call
 * `invalidateSessions`: it deletes the session and refresh-token rows itself,
 * which is the same work that function does, in the transaction that is already
 * open. It cannot revoke an access token already issued — that token is
 * stateless and verified against the JWKS rather than against a row — so for the
 * rest of its hour the person's client still presents a valid identity. Every
 * gated call refuses it anyway: `gates.requireMember` loads the `users` row on
 * every call and the row is gone, so it throws `not_signed_in`, which is exactly
 * the case that error code was widened to cover.
 *
 * **`authVerifiers` is not walked, and here is why that is complete rather than
 * missed.** Its rows reference `authSessions`, but the library indexes only
 * `signature` — there is no `sessionId` index, so a verifier row belonging to a
 * deleted session would be unreachable by index. It does not arise: the table
 * has one insert site, reached only from `handleOAuthProvider` (`signIn.js:138`),
 * and no OAuth provider is registered (`convex/crons.ts` enumerates this). A
 * copier who adds one must restate `authVerifiers` in `schema.ts` with a
 * `sessionId` index and walk it here, in the same change.
 */
async function eraseMemberRows(
  ctx: MutationCtx,
  userId: Id<'users'>,
): Promise<MemberErasureCounts> {
  const user = await ctx.db.get(userId)
  if (user === null) {
    throw new ConvexError({ code: 'not_found' satisfies RemovalErrorCode })
  }

  // ── Key 1: users._id ──────────────────────────────────────────────────────
  let verificationCodes = 0
  const accounts = await ctx.db
    .query('authAccounts')
    .withIndex('userIdAndProvider', (q) => q.eq('userId', userId))
    .collect()
  for (const account of accounts) {
    const codes = await ctx.db
      .query('authVerificationCodes')
      .withIndex('accountId', (q) => q.eq('accountId', account._id))
      .collect()
    for (const code of codes) {
      await ctx.db.delete(code._id)
      verificationCodes += 1
    }
    await ctx.db.delete(account._id)
  }

  let refreshTokens = 0
  const sessions = await ctx.db
    .query('authSessions')
    .withIndex('userId', (q) => q.eq('userId', userId))
    .collect()
  for (const session of sessions) {
    const tokens = await ctx.db
      .query('authRefreshTokens')
      .withIndex('sessionId', (q) => q.eq('sessionId', session._id))
      .collect()
    for (const token of tokens) {
      await ctx.db.delete(token._id)
      refreshTokens += 1
    }
    await ctx.db.delete(session._id)
  }

  // ── Key 2: the address, read off the row that is about to go ──────────────
  const address = await eraseAddressKeyedRows(ctx, user.email)

  await ctx.db.delete(user._id)

  return {
    users: 1,
    sessions: sessions.length,
    refreshTokens,
    accounts: accounts.length,
    verificationCodes,
    ...address,
  }
}

/**
 * ERASE A REGISTERED PERSON — the operator's door to {@link eraseMemberRows}.
 *
 *     pnpm exec convex run memberRemoval:eraseMember '{"userId":"…"}'
 *
 * Irreversible, and there is no confirmation argument: the authority required to
 * call it is the deployment's admin key, which can already read, rewrite and
 * delete anything here. A second guard in front of that would be a weaker copy
 * of an authority the caller holds unconditionally.
 *
 * Refuses an unknown id loudly (`not_found`) rather than reporting a successful
 * erasure of nothing — an operator who mistyped an id and reads "done" believes
 * a person's data is gone.
 */
export const eraseMember = systemMutation({
  args: { userId: v.id('users') },
  returns: v.object({
    users: v.number(),
    sessions: v.number(),
    refreshTokens: v.number(),
    accounts: v.number(),
    verificationCodes: v.number(),
    challenges: v.number(),
    attempts: v.number(),
    requests: v.number(),
    rateLimits: v.number(),
  }),
  handler: async (ctx, { userId }): Promise<MemberErasureCounts> =>
    eraseMemberRows(ctx, userId),
})

/**
 * ERASE AN ADDRESS THAT WAS NEVER REGISTERED — the erasure request this backend
 * will actually receive.
 *
 *     pnpm exec convex run memberRemoval:eraseAddress '{"email":"them@example.test"}'
 *
 * The login box is unauthenticated and records what it is given, so
 * `signInAttempts` holds addresses belonging to people who never had a `users`
 * row and never will: a stranger who mistyped, somebody a third party typed in,
 * an address that was refused as `not-registered` five times. They are entitled
 * to erasure exactly as a member is, and {@link eraseMember} cannot serve them,
 * because it starts from a row they do not have.
 *
 * **IT REFUSES WHEN A `users` ROW STILL HOLDS THE ADDRESS** (`member_exists`),
 * pointing the operator at {@link eraseMember}. Otherwise this is a half-erase
 * that reports success: the address-keyed rows go and the sessions, refresh
 * tokens and the person's own row stay. An ambiguous pair — two `users` rows on
 * one address, which registration exists to prevent — refuses the same way, and
 * is erased as two `eraseMember` calls.
 */
export const eraseAddress = systemMutation({
  args: { email: v.string() },
  returns: v.object({
    challenges: v.number(),
    attempts: v.number(),
    requests: v.number(),
    rateLimits: v.number(),
  }),
  handler: async (ctx, { email }): Promise<AddressErasureCounts> => {
    const normalized = normalizeEmail(email)
    const { user, ambiguous } = await findMemberByEmail(ctx, normalized)
    if (user !== null || ambiguous) {
      throw new ConvexError({ code: 'member_exists' satisfies RemovalErrorCode })
    }
    return eraseAddressKeyedRows(ctx, normalized)
  },
})

/* -------------------------------------------------------------------------- */
/* Revocation — the two steps, in the one order that fails safe                 */
/* -------------------------------------------------------------------------- */

/**
 * REVOKE A MEMBER'S ACCESS: flip the flag, then kill the sessions.
 *
 *     pnpm exec convex run memberRemoval:revokeMemberAccess '{"userId":"…"}'
 *
 * `gates.ts` states this contract in prose and `registration.setMemberActive`
 * ships step 1; this is where the two become one call, so the ordering stops
 * depending on whoever reads the docstring next.
 *
 * **THE ORDER IS LOAD-BEARING AND IT IS THIS WAY ROUND:**
 *
 *   1. `setMemberActive(false)` — this is what actually revokes. Every gate in
 *      `gates.ts` re-reads the caller's `users` row on every call and requires
 *      `isActive === true`, so the person is denied from their next gated call
 *      onward, not an hour later when their access token expires.
 *   2. `invalidateSessions` — deletes their `authSessions` and
 *      `authRefreshTokens` rows, so their client stops refreshing itself and is
 *      actually signed out, rather than holding a live session against a shell
 *      where every call throws `not_active`. It also closes the surfaces a gate
 *      does not cover, such as the library's own `auth:isAuthenticated`.
 *
 * If step 2 fails, the gates are already closed and the worst case is a session
 * that survives until it is next used. The reverse order fails the other way:
 * the sessions die, the flag never lands, and the person simply signs in again
 * against a row that still says they are allowed. Step 1 throwing `not_found` on
 * an unknown id also means step 2 is never reached with one.
 *
 * **Reversible, and this call is not the reverse.** Re-admitting somebody is
 * `registration:setMemberActive` with `true`; there is no `unrevoke` here,
 * because restoring the flag is the whole of it — the deleted sessions are gone
 * either way and the person signs in again.
 *
 * It does not touch `isAdmin`: a revoked admin who is re-admitted is still an
 * admin, which is what an operator flipping a flag back expects.
 */
export const revokeMemberAccess = systemAction({
  args: { userId: v.id('users') },
  returns: v.null(),
  handler: async (ctx, { userId }): Promise<null> => {
    await ctx.runMutation(internal.registration.setMemberActive, {
      userId,
      isActive: false,
    })
    await invalidateSessions(ctx, { userId })
    return null
  },
})
