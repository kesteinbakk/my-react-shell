/**
 * THE REDEMPTION PATH — the person types the code they were mailed, and this is
 * what turns it into a session.
 *
 * Spec: `docs/specifications/sign-in-identity.md` → *Redeeming a code*. The
 * request half is `convex/signIn.ts` + `convex/signInGate.ts`; this is the other
 * half, and the two share one normaliser (`authGate.normalizeEmail`), one
 * challenge core (`signInChallengeCore.ts`), one membership gate
 * (`signInGate.signInGateVerdict`) and one attempt record
 * (`signInGate.recordSignInAttempt`).
 *
 * ────────────────────────────────────────────────────────────────────────────
 * WHY A CREDENTIALS PROVIDER AND NOT AN ACTION THAT RETURNS TOKENS.
 *
 * The obvious shape — an app action that verifies the code and hands the client
 * `{ tokens }` — cannot work: `@convex-dev/auth/react` exposes `signIn` and
 * `signOut` and nothing else, and its `setToken` is a `useCallback` inside the
 * hook rather than an export, so a client has no supported way to store tokens
 * an action gave it. A credentials provider inverts that — the library issues
 * the tokens and stores them itself. `signIn('otp-redeem', { email, code })`.
 *
 * WHAT THE LIBRARY DOES *NOT* DO FOR US HERE, AND WHY THAT IS THE WHOLE DESIGN
 * OF THIS FILE.
 *
 * With an e-mail provider registered, `verifyCodeAndSignIn` performed seven
 * things inside ONE `auth:store` mutation: the failed-attempt cap, the hash
 * lookup, the delete-in-the-same-transaction, the expiry check, the provider
 * pin, `Email.authorize`'s address match, and the session mint. This scaffold
 * registers no e-mail provider (`convex/signInGate.ts` says why at length), so
 * only the last of those is still the library's. Everything else is ours — and
 * the one property that does not survive being re-implemented naively is the
 * word **ONE**:
 *
 *   `ConvexCredentials.authorize` receives an **action** ctx
 *   (`GenericActionCtxWithAuthConfig`, `dist/providers/ConvexCredentials.d.ts:52`).
 *   It has no `ctx.db` and cannot open a transaction.
 *
 * So the shape an implementer reaches for by default — `runQuery` the challenge,
 * compare in the action, `runMutation` to delete and count — spans two or three
 * transactions and loses BOTH guarantees at once:
 *
 *   - **single use**: concurrent redemptions of one code each read the row, each
 *     find it present, each mint a session;
 *   - **the failure cap**: N parallel guesses all read `failedAttempts` at its
 *     pre-attempt value, so the cap bounds nothing under parallelism — and in
 *     this provider shape the app's cap is the ONLY bound on guessing, because
 *     the library's own cap never enters this path.
 *
 * Convex mutations are serializable, so both come back the moment the work is
 * inside one. Hence {@link consumeSignInChallenge}: read, expiry, compare,
 * increment, delete and the membership decision in a single `systemMutation`,
 * which {@link OtpRedeem}'s `authorize` calls EXACTLY ONCE and branches only on
 * its return. Do not split it. Do not add a `runQuery` before it "to check
 * first" — the check and the consume have to be the same transaction or they are
 * not a check.
 *
 * AND IT RETURNS A VERDICT RATHER THAN THROWING, which is the other half of the
 * same property. A mutation that threw on a wrong code would roll its own
 * transaction back — including the `failedAttempts` increment that bounds
 * guessing. The cap only exists because the refusal path COMMITS.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * THE SELF-REFERENCE CYCLE, and why the two type annotations below are not
 * decoration. This module names `internal.otpRedeem.consumeSignInChallenge`,
 * and the generated `internal` API is built from every module under `convex/` —
 * including this one. Inferring `OtpRedeem`'s type from the `ConvexCredentials(…)`
 * call would therefore require typing `authorize`, which names `internal`, which
 * names this module, which is what we were trying to type. The explicit
 * `ConvexCredentialsConfig` annotation on the export and the explicit type on
 * the `runMutation` result cut that loop. Do not remove either "because the type
 * is obvious".
 *
 * NEVER THE CODE IN A LOG, AND NEVER THE CODE AS AN ARGUMENT. The plaintext code
 * exists in this file's local scope for exactly as long as it takes to hash it;
 * what crosses into the mutation is the HASH. No branch here puts the code (or
 * the address) into a `console` call, an error payload or a row.
 */

import { ConvexCredentials } from '@convex-dev/auth/providers/ConvexCredentials'
import type { ConvexCredentialsConfig } from '@convex-dev/auth/server'
import { ConvexError, v } from 'convex/values'
import { internal } from './_generated/api'
import type { DataModel, Doc, Id } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
import { capStoredEmail, isValidEmail, normalizeEmail } from './authGate'
import { systemMutation } from './gates'
import { findMemberByEmail } from './registration'
import { OTP_REDEEM_PROVIDER_ID, hashSignInCode, signInCodeHashesMatch } from './signInChallengeCore'
import {
  ATTEMPT_WINDOW_MS,
  attemptWindowStart,
  recordSignInAttempt,
  signInGateVerdict,
} from './signInGate'

/* -------------------------------------------------------------------------- */
/* The knobs                                                                   */
/* -------------------------------------------------------------------------- */


/**
 * HOW MANY WRONG CODES ONE CHALLENGE TOLERATES BEFORE IT IS DESTROYED.
 *
 * **The cap, its window and its decay, stated explicitly because two of the
 * three are "none" and a reader who expects a decaying counter will go looking
 * for one that is not there.**
 *
 *   - **Cap:** five wrong guesses. The fifth destroys the challenge row rather
 *     than merely marking it, so the cap and single use have ONE enforcement
 *     point and neither can be raced (see the module header).
 *   - **Window:** the challenge's own lifetime — `SIGN_IN_CODE_TTL_MS`, ten
 *     minutes. The counter lives ON the challenge row, so it cannot outlive it
 *     and there is no separate window to configure or to get wrong.
 *   - **Decay:** none, and none is needed. The counter is not decayed back
 *     toward zero; the row is deleted — on redemption, on expiry, on the cap,
 *     and on re-issue (`signInGate.replaceSignInChallenge` replaces rather than
 *     joins). Deletion is the decay, and it is total.
 *
 * **THE ACTUAL BRUTE-FORCE BOUND IS A PRODUCT, AND ITS TWO FACTORS LIVE IN TWO
 * DIFFERENT FILES.** Each new code is a fresh cap, so the bound on guessing one
 * address is this constant MULTIPLIED BY `signInGate.MAX_SENDS_PER_ADDRESS_PER_WINDOW`
 * — five guesses per code, five codes per hour, twenty-five guesses per hour
 * against 10^8 candidates. Raising either constant relaxes the bound; neither
 * may be raised without reading the other. The same sentence is written beside
 * the send budget, in the other file, for the reader who arrives from that side.
 *
 * **ACROSS THE DEPLOYMENT THERE IS A THIRD FACTOR.** An attacker is not confined
 * to one address — every registered, active member is a target with a budget of
 * their own — so what caps the total is the deployment ceiling: at most
 * `signInGate.DEPLOYMENT_MAX_SENDS_PER_WINDOW` codes per window across all
 * members, each carrying this cap. Three hundred codes × five guesses, fifteen
 * hundred wrong guesses an hour across the whole deployment. That is the number
 * that moves when the ceiling is raised.
 *
 * **The library's `signIn.maxFailedAttempsPerHour` is NOT a second bound here.**
 * It lives in `verifyCodeAndSignIn`, which this path never enters —
 * `convex/auth.ts` says so where it declines to set it.
 */
export const MAX_REDEEM_ATTEMPTS_PER_CHALLENGE = 5

/**
 * THE ONE REFUSAL. An unknown address, a mistyped one, no challenge, an expired
 * challenge, a wrong code, a spent code, a tripped cap, a deregistered person
 * and a deactivated one are INDISTINGUISHABLE to the caller: one code, on every
 * path, carrying nothing about which branch produced it.
 *
 * A redemption that answered *why* would be an oracle over who is registered and
 * who is still admitted — the same fact `convex/signIn.ts` keeps off the request
 * side's clock by answering before anything is decided. The login form renders
 * one message for this code and must not try to be more helpful.
 *
 * Constant LATENCY is a property of the request path only: a refusal here does
 * one more write when a challenge exists than when none does, and nothing
 * equalises that, because a caller gets at most {@link MAX_REDEEM_ATTEMPTS_PER_CHALLENGE}
 * × `signInGate.MAX_SENDS_PER_ADDRESS_PER_WINDOW` samples an hour per address,
 * and every one of them runs against a code that was mailed to the member.
 */
export const OTP_REDEEM_REFUSED = 'otp_redeem_refused'

/** What {@link OtpRedeem} throws. A closed union of one, so a typo is a compile
 *  error rather than a string nobody ever matches. */
export type OtpRedeemErrorCode = typeof OTP_REDEEM_REFUSED

/**
 * What a successful redemption resolves to: the registered person the address
 * belongs to. The library mints the session from this id.
 */
export interface RedeemedIdentity {
  userId: Id<'users'>
}

/* -------------------------------------------------------------------------- */
/* The one transaction                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Stamp the `sent` attempt row this redemption belongs to, so the attempt record
 * shows which issued codes were actually used.
 *
 * Two buckets, matching `signInGate.addressSendRecord`: a code minted late in
 * one window can be redeemed in the next, and the ten-minute TTL is what bounds
 * how far back it is worth looking.
 *
 * **"Best effort" here means *a missing row never fails a sign-in*, and nothing
 * stronger.** It cannot mean "a throw here is survivable": this runs inside the
 * redemption transaction, so a throw rolls back the challenge delete along with
 * everything else. That is a recoverable failure (the code stays live and the
 * person retries) rather than a safe one, and it is the reason this is the last
 * write in the transaction and reads exactly one index.
 */
async function stampVerifiedSend(ctx: MutationCtx, email: string, now: number): Promise<void> {
  const rows = await ctx.db
    .query('signInAttempts')
    .withIndex('by_email_outcome_window', (q) =>
      q
        // `capStoredEmail` is a no-op on an address that passed `isValidEmail`,
        // and it is here anyway: the key is derived exactly as
        // `recordSignInAttempt` derived it when it wrote the row, rather than
        // by an argument about why the two happen to agree.
        .eq('email', capStoredEmail(email))
        .eq('outcome', 'sent')
        .gte('windowStart', attemptWindowStart(now - ATTEMPT_WINDOW_MS)),
    )
    .collect()

  let newest: Doc<'signInAttempts'> | null = null
  for (const row of rows) {
    if (newest === null || row.lastAt > newest.lastAt) newest = row
  }

  if (newest !== null && newest.verifiedAt === undefined) {
    await ctx.db.patch(newest._id, { verifiedAt: now })
  }
}

/**
 * READ, EXPIRY, COMPARE, INCREMENT, DELETE AND THE MEMBERSHIP DECISION — all of
 * it, in one transaction, called exactly once per redemption.
 *
 * It takes a **hash and never a code**, for two independent reasons:
 *
 *   1. `signInChallengeCore.hashSignInCode` uses `crypto.subtle`, which this
 *      backend treats as action-side (`convex/signIn.ts` mints and hashes in the
 *      scheduled action for the same reason). The mutation runtime is the
 *      deterministic one; a credential is the wrong place to find out what is
 *      seeded there, because the failure would be silent.
 *   2. Convex records a function's arguments in the deployment's function log. A
 *      plaintext code passed here would be a live credential sitting in a log
 *      this app neither gates nor prunes. The hash is not — see
 *      `signInChallengeCore.ts` on what hashing does and does not buy, and note
 *      that the hash is still equivalent to the code for anybody who can invert
 *      10^8 candidates, which is why the ten-minute expiry and single use are
 *      the real bounds and why this row is never returned to anybody.
 *
 * **It returns `null` on every refusal and NEVER throws on one.** A throw would
 * roll back the `failedAttempts` increment that is the only thing bounding
 * guessing in this provider shape. The verdict is the return value; the refusal
 * the caller sees is `authorize`'s single `OTP_REDEEM_REFUSED`.
 *
 * Every refusal path also writes one `redeem-failed` row through the request
 * path's own {@link recordSignInAttempt} — the same counter-per-(address,
 * outcome, window) the send budget is kept in, rather than a second record
 * invented for this side. It is written HERE rather than by a second
 * `runMutation` from the action precisely because it is part of the same
 * transaction as the increment: a count that could be lost while the guess
 * landed would not be a count.
 */
export const consumeSignInChallenge = systemMutation({
  args: { email: v.string(), codeHash: v.string() },
  returns: v.union(v.object({ userId: v.id('users') }), v.null()),
  handler: async (ctx, { email, codeHash }): Promise<RedeemedIdentity | null> => {
    const now = Date.now()

    // Shape first, so a malformed address never becomes a lookup key. An empty
    // `codeHash` is the action's sentinel for "the caller sent no code" — it
    // does not consume a cap slot, because the cap counts GUESSES and nothing
    // was compared against anything.
    if (email === '' || codeHash === '' || !isValidEmail(email)) {
      await recordSignInAttempt(ctx, email, 'redeem-failed', now)
      return null
    }

    // THE LOOKUP, AND THE STRUCTURAL PROPERTY IT CARRIES.
    //
    // The address is the lookup key, so a redemption that does not name it finds
    // nothing — and the library's own bare-`?code=` route
    // (`auth:signIn({ params: { code } })` with no provider, which reaches
    // `verifyCodeAndSignIn` whatever this app does) is separately inert only
    // while no e-mail, phone or OAuth provider is registered, because
    // `authVerificationCodes` has no writer without one.
    //
    // THERE IS DELIBERATELY NO `challenge.email === email` COMPARISON BELOW.
    // The row was fetched BY that value; comparing the submitted address to the
    // stored one compares a value to itself. `schema.ts` keeps the property
    // structural by indexing this table on the address alone and on nothing
    // else — a redundant check that reads as load-bearing is the hazard here,
    // because the next reader who has to decide whether it can be removed will
    // assume it cannot.
    const rows = await ctx.db
      .query('signInChallenges')
      .withIndex('by_email', (q) => q.eq('email', email))
      .collect()

    if (rows.length === 0) {
      await recordSignInAttempt(ctx, email, 'redeem-failed', now)
      return null
    }

    // More than one row for an address is an invariant the only writer of this
    // table (`signInGate.replaceSignInChallenge`, which deletes before it
    // inserts) is built to prevent. If it happens anyway, refuse — and delete
    // the pair, because the alternative is two live codes nobody can see. Both
    // would have expired within minutes; the person asks for a new one.
    if (rows.length > 1) {
      for (const row of rows) await ctx.db.delete(row._id)
      await recordSignInAttempt(ctx, email, 'redeem-failed', now)
      return null
    }

    const challenge = rows[0]

    // EXPIRY IS CHECKED HERE, NOT LEANED ON THE RETENTION CRON. An expired row
    // the prune has not reached yet is still a live code if nobody reads
    // `expiresAt` — and the prune runs on a schedule measured in minutes while
    // this runs on the request.
    if (challenge.expiresAt <= now) {
      await ctx.db.delete(challenge._id)
      await recordSignInAttempt(ctx, email, 'redeem-failed', now)
      return null
    }

    if (!signInCodeHashesMatch(challenge.codeHash, codeHash)) {
      // THE CAP, incremented in the same transaction that read it — which is the
      // whole of it under parallel guessing. Tripping it DESTROYS the challenge
      // rather than flagging it, so the cap and single use share one enforcement
      // point and there is no "capped but still present" state for a later read
      // to get wrong.
      const failedAttempts = challenge.failedAttempts + 1
      if (failedAttempts >= MAX_REDEEM_ATTEMPTS_PER_CHALLENGE) {
        await ctx.db.delete(challenge._id)
      } else {
        await ctx.db.patch(challenge._id, { failedAttempts })
      }
      await recordSignInAttempt(ctx, email, 'redeem-failed', now)
      return null
    }

    // SINGLE USE. The delete happens on the match, in this transaction, before
    // the membership decision — so a code cannot be spent twice even if what
    // follows refuses.
    await ctx.db.delete(challenge._id)

    // THE MEMBERSHIP DECISION, run AGAIN on this side.
    //
    // The request's decision already checked it, and that is not enough: somebody
    // deregistered or deactivated between the mail and the redemption would
    // otherwise mint a session against a decision that is minutes stale. Closed
    // membership means this is also the only thing standing between a correct
    // code and a `users` row — proving control of a mailbox is not membership.
    //
    // `findMemberByEmail` refuses an ambiguous pair rather than picking a row
    // (see `convex/registration.ts`); the three refusals collapse into one
    // return, because none of them may be distinguishable from the others.
    const { user, ambiguous } = await findMemberByEmail(ctx, email)
    if (ambiguous || user === null || signInGateVerdict(user) !== 'ok') {
      await recordSignInAttempt(ctx, email, 'redeem-failed', now)
      return null
    }

    await stampVerifiedSend(ctx, email, now)

    return { userId: user._id }
  },
})

/* -------------------------------------------------------------------------- */
/* The provider                                                                */
/* -------------------------------------------------------------------------- */

/**
 * THE `otp-redeem` PROVIDER — the only provider `convex/auth.ts` registers.
 *
 * `authorize` does three things and no more: coerce the two credentials, hash
 * the code in the action runtime, and call {@link consumeSignInChallenge} once.
 * Every decision is in that mutation; this function may not grow a branch that
 * decides anything, because a branch out here is a branch outside the
 * transaction.
 *
 * **It returns `{ userId }` and no `sessionId`,** so the library runs
 * `createNewAndDeleteExistingSession` and mints a session of its own —
 * `dist/server/implementation/mutations/signIn.js:11-13`. That is correct for a
 * first-party sign-in: the person proved control of their mailbox at this
 * origin, and there is no pre-existing session to adopt.
 *
 * **What follows this return, and what does not.** The library inserts the
 * session row (`sessions.js:40-47`) and issues the JWT and the first refresh
 * token. `callbacks.beforeSessionCreation` would run just before that insert
 * (`sessions.js:41`) — and is deliberately not wired; `convex/auth.ts` carries
 * the reasoning.
 */
export const OtpRedeem: ConvexCredentialsConfig = ConvexCredentials<DataModel>({
  id: OTP_REDEEM_PROVIDER_ID,
  authorize: async (credentials, ctx) => {
    const email = normalizeEmail(typeof credentials.email === 'string' ? credentials.email : '')
    const code = typeof credentials.code === 'string' ? credentials.code : ''

    // The annotation is load-bearing — see the module header on the cycle.
    let redeemed: RedeemedIdentity | null = null
    try {
      // Hashed HERE, in the action runtime, and the plaintext goes no further.
      // The empty string is the sentinel for "no code was sent"; the mutation
      // refuses it without spending a cap slot.
      const codeHash = code === '' ? '' : await hashSignInCode(code)
      redeemed = await ctx.runMutation(internal.otpRedeem.consumeSignInChallenge, {
        email,
        codeHash,
      })
    } catch (err) {
      // NO CODE AND NO ADDRESS IN THE LOG. The code is the credential itself and
      // the address is the sensitive half of every row this backend keeps; a
      // real outage still shows as a global run of these lines.
      //
      // Reaching here means the mutation could not be RUN, which is an
      // infrastructure failure and not a guess: nothing was compared against any
      // challenge, so there is nothing to count and no `redeem-failed` row to
      // write. (If the mutation committed and only its response was lost, it
      // already wrote its own row.) The caller is refused identically either
      // way, so this branch is indistinguishable from every other.
      console.error('[sign-in] the code did not redeem', {
        reason: err instanceof ConvexError ? err.data : undefined,
        error: err instanceof Error ? err.message : String(err),
      })
      redeemed = null
    }

    if (redeemed === null) {
      throw new ConvexError({ code: OTP_REDEEM_REFUSED satisfies OtpRedeemErrorCode })
    }

    return { userId: redeemed.userId }
  },
})
