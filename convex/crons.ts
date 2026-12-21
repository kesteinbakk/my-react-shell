/**
 * SCHEDULED HOUSEKEEPING — the retention this backend promises, and the
 * enumeration of everything it deliberately does not sweep.
 *
 * Convex picks this file up by name: a default-exported `cronJobs()` in
 * `convex/crons.ts` is the whole registration, there is nothing else to wire.
 * The prune mutations live here too, beside the schedule, so a retention number
 * and the frequency that enforces it cannot be read apart — bar the passkey
 * challenge prune (`passkeys/retention.ts`), scheduled below.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * WHAT IS PRUNED, AND ITS RETENTION.
 *
 *   - `signInChallenges` — retention is the code's own life,
 *     `signInChallengeCore.SIGN_IN_CODE_TTL_MS` (ten minutes), stamped on each
 *     row as `expiresAt`. Rows at or past it are deleted.
 *   - `signInAttempts` — `signInGate.ATTEMPT_RETENTION_MS` (thirty days),
 *     measured from the counter bucket's start.
 *   - `signInRequests` — `signInGate.SIGN_IN_REQUEST_RETENTION_MS` (one hour),
 *     measured from the row's creation, whatever became of the request. The
 *     scheduled decision deletes each row within seconds; this sweeps the rest.
 *   - `signInIpCounters` — retention is the counter's own window,
 *     `signInGate.ATTEMPT_WINDOW_MS` (one hour): a row is deleted once the hour
 *     it counts has ended, because nothing reads it after that and an IP key is
 *     personal data.
 *   - `authRateLimits` — no time retention: a row is deleted once its allowance
 *     has fully grown back, which is when it answers every question identically
 *     to no row at all. {@link pruneAuthRateLimits} carries the arithmetic.
 *
 * THE PRUNES ARE THE ONLY THING THAT MAKES THOSE RETENTIONS REAL. Nothing else
 * reads `signInGate.ATTEMPT_RETENTION_MS` or `SIGN_IN_REQUEST_RETENTION_MS`, and
 * nothing else deletes a counter row whose hour is over, so deleting a cron entry
 * below deletes the promise with it; deleting the constant's *use* leaves the
 * promise in a docstring and nowhere else.
 *
 * EVERY PRUNE IS BOUNDED PER TRANSACTION and continues itself when the page was
 * full ({@link PRUNE_ROWS_PER_TRANSACTION}, and the far smaller
 * {@link AUTH_RATE_LIMIT_PRUNE_ROWS_PER_TRANSACTION} for the one table whose row
 * size a stranger chooses). That matters because four of the
 * five tables are grown by an UNAUTHENTICATED endpoint: a fixed page per hour
 * cannot drain a table somebody filled at attack speed, and a prune that cannot
 * keep up is the same defect as no prune. Each continuation is argued for
 * termination at its own function — a self-scheduling mutation that can skip
 * rows will loop forever if the skipped rows stay in range, and one of these
 * five skips rows. The continuations are scheduled jobs like any other, so under
 * a flood of sign-in requests they wait in the same queue as the flood
 * (`convex/signIn.ts` → *What a flood costs*).
 *
 * Two consequences of continuing, both benign and both easier to read here than
 * to rediscover: a chain still draining when the next cron fires simply overlaps
 * with it, which is safe because every operation is the delete of a row the same
 * transaction just read; and the one cursored prune advances on `_creationTime`,
 * so two rows sharing an instant would leave the second for the next run rather
 * than never — the cron always restarts from the beginning of the range.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * ════════════════════════════════════════════════════════════════════════════
 * WHAT IS **NOT** PRUNED, AND WHY — ENUMERATED, BECAUSE "NOTHING TO SWEEP" IS A
 * CLAIM AND NOT AN ASSUMPTION.
 *
 * The spec requires every table the login surface can grow to be named. Eight
 * are not pruned here and each is a different reason. Verified against the
 * installed `@convex-dev/auth` 0.0.94 by enumerating `ctx.db.insert` across
 * `dist/server/implementation/` rather than by reading the documentation.
 *
 * ── Cannot grow, CONTINGENT ON THE PROVIDER LIST — not on the library ───────
 *
 * This backend registers exactly two providers, both `ConvexCredentials`:
 * `otp-redeem` and `passkey` (`convex/auth.ts`). A copier who adds `ResendOTP`
 * flips all three of these in one line and then needs prunes nobody has written:
 *
 *   - **`authVerificationCodes`** — two insert sites,
 *     `mutations/createVerificationCode.js:50` (reached only from
 *     `handleEmailAndPhoneProvider`) and `mutations/userOAuth.js:36` (reached
 *     only from the OAuth callback route). Neither is reachable with no e-mail,
 *     phone or OAuth provider registered.
 *   - **`authVerifiers`** — one insert site, `mutations/verifier.js:3`, reached
 *     only from `callVerifier` at `signIn.js:138`, inside `handleOAuthProvider`.
 *     The HTTP route that later fills in its signature (`index.js:164`) is
 *     registered only when the config `hasOAuth`, and it PATCHES rather than
 *     inserting, so it cannot grow the table either.
 *   - **`authAccounts`** — its only insert is `users.js:109`, inside
 *     `upsertUserAndAccount`, whose four call sites (`createVerificationCode`,
 *     `verifyCodeAndSignIn`, `userOAuth`, `createAccountFromCredentials`) are
 *     all unreachable in this shape. `convex/auth.ts` carries the long form.
 *
 * ── No insert path outside one app module ──────────────────────────────────
 *
 *   - **`users`** — `ctx.db.insert('users', …)` appears at exactly one site in
 *     this backend, `registration.registerMemberRow`, and the library reaches
 *     `users.js:74` on no path here (same four closed call sites as above). A
 *     row is a PERSON: it is removed by the erase path
 *     (`convex/memberRemoval.ts`), never by a schedule. A cron that deleted
 *     people on a timer would be a retention policy nobody stated.
 *
 * ── Grows, does not self-prune, and is DELIBERATELY not swept here ──────────
 *
 *   - **`authSessions`** — one row per successful sign-in by a registered,
 *     active member (a code or a passkey; `passkeySessions` links the second
 *     kind, one small row each, bounded the same way and removed with the
 *     passkey or the person). It does not self-prune: `createNewAndDeleteExistingSession`
 *     (`sessions.js:19-28`) deletes only THE CALLER'S OWN prior session, so a
 *     person signing in from three devices holds three rows; and an expired row
 *     is deleted only if a client comes back and presents its refresh token
 *     (`mutations/refreshSession.js:13-21`). A client that never returns leaves
 *     the row forever.
 *   - **`authRefreshTokens`** — one row per token issue AND one per refresh
 *     (`refreshTokens.js:9`), deleted only with their session
 *     (`deleteAllRefreshTokens`). So the count is not "one per sign-in": it is
 *     roughly the number of refreshes over a session's life, per session.
 *
 * Both are bounded PER MEMBER (devices × session life), and membership is
 * closed, so neither is strangers-growable. They are not pruned for a concrete
 * reason: **the field a prune would range on is not indexed.** `authSessions`
 * indexes `userId` only and `authRefreshTokens` indexes `sessionId` — no
 * `expirationTime` index, so a sweep is a full table scan. Shipping a scan is
 * worse than naming the gap. A copied project that
 * accumulates these restates `authSessions` in `schema.ts` the way `users` is
 * restated (verbatim columns plus an `expirationTime` index — and the spread
 * must stay first) and adds the prune here.
 *
 * ── Not ours to delete ─────────────────────────────────────────────────────
 *
 *   - **`_scheduled_functions`** — a Convex system table. It persists the
 *     arguments of every scheduled call, and it GROWS WITH EVERY SIGN-IN REQUEST:
 *     each one leaves a completed decision job, and each send a completed deliver
 *     job, which Convex keeps for seven days after they finish. No app code can
 *     delete a row in it; its lifetime is Convex's. What keeps that harmless is
 *     what the rows hold: every call this backend schedules carries ids or
 *     numbers and nothing else — the request row's id, the `sent` attempt row's
 *     id, the prunes' `{}` and `{ after }` — pinned in
 *     `convex/signInInvariants.test.ts`. **Its arguments hold no address and no
 *     code**; `convex/memberRemoval.ts` states the one residual.
 *   - **`releaseMeta`** — one row, rewritten on each release. Nothing to prune.
 * ════════════════════════════════════════════════════════════════════════════
 */

import { cronJobs } from 'convex/server'
import { v } from 'convex/values'
import { internal } from './_generated/api'
import { systemMutation } from './gates'
import { ATTEMPT_RETENTION_MS, SIGN_IN_REQUEST_RETENTION_MS, attemptWindowStart } from './signInGate'

/* -------------------------------------------------------------------------- */
/* The knobs                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Rows one prune transaction may touch before handing the rest to the next one.
 *
 * It bounds the transaction, not the run: a full page schedules a continuation,
 * so a backlog drains back-to-back rather than at this many rows per hour —
 * `signInAttempts`, `signInRequests`, `signInIpCounters` and `authRateLimits` are
 * grown by callers nobody authenticated, and a prune capped per *run* would fall
 * permanently behind anyone who cared to fill them.
 *
 * It is safe as a page size only for tables whose rows are small whatever was
 * typed: `signInChallenges` and `signInAttempts` store an address capped at
 * `authGate.MAX_STORED_EMAIL_LENGTH`, `signInRequests` one character above it,
 * and `signInIpCounters` an IP key the platform supplied and `ipKey`
 * canonicalised. `authRateLimits` is not such a table: its own page size is below.
 */
export const PRUNE_ROWS_PER_TRANSACTION = 256

/**
 * Rows one {@link pruneAuthRateLimits} transaction may read — its own page size,
 * far below {@link PRUNE_ROWS_PER_TRANSACTION}, and not to be raised to meet it.
 *
 * `authRateLimits.identifier` is whatever a caller put in `params.email`, so its
 * size is the attacker's choice, bounded only by Convex's 1 MiB document limit.
 * Fifteen rows of 1 MiB stay under the 16 MiB a transaction may read, whatever
 * was written. At the shared page size, a first page of oversized rows would
 * exceed that read limit and fail the prune on every run — each cron restarts
 * from the beginning of the range — so it would never advance, and the table's
 * retention would stop for good while the cron errored every hour.
 */
export const AUTH_RATE_LIMIT_PRUNE_ROWS_PER_TRANSACTION = 15

/**
 * How long after its last failure an `authRateLimits` row is certainly spent.
 *
 * ONE HOUR, AND IT IS DERIVED RATHER THAN CHOSEN — see {@link pruneAuthRateLimits}
 * for the derivation from the library's own decay. Deliberately independent of
 * `signIn.maxFailedAttempsPerHour`, which `convex/auth.ts` leaves unset today
 * and a copier may set tomorrow.
 */
export const RATE_LIMIT_FULL_RECOVERY_MS = 60 * 60 * 1000

/**
 * How often {@link pruneSignInRequests} runs. It must run more often than
 * `signInGate.SIGN_IN_REQUEST_RETENTION_MS` — the retention is only a bound if a
 * run comes round inside it — and `crons.test.ts` holds it to that. A quarter of
 * an hour against an hour: no request row outlives the retention by more than
 * this, outside a flood.
 */
export const SIGN_IN_REQUEST_PRUNE_EVERY = { minutes: 15 }

/* -------------------------------------------------------------------------- */
/* The prunes                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Delete challenges at or past their expiry.
 *
 * **Retention is the code's own life** — `SIGN_IN_CODE_TTL_MS`, ten minutes,
 * already stamped on the row as `expiresAt`, so there is no second retention
 * constant to get out of step with the first. A row past it is a dead credential
 * and an address, and the necessity for both ended at that instant.
 *
 * **This is HYGIENE AND NOT THE EXPIRY CONTROL.** `otpRedeem.consumeSignInChallenge`
 * checks `expiresAt` itself, on the request, precisely because an expired row the
 * prune has not reached yet is otherwise a live code. Nothing about redemption
 * may ever be moved to depend on this cron: a prune runs on a timer, and a timer
 * is not a check.
 *
 * Every row the range returns is deleted, so the candidate set strictly shrinks
 * and the self-continuation terminates. Ranged on `by_expires`; without that
 * index this would be a full table scan.
 */
export const pruneSignInChallenges = systemMutation({
  args: {},
  returns: v.object({ deleted: v.number(), isDone: v.boolean() }),
  handler: async (ctx): Promise<{ deleted: number; isDone: boolean }> => {
    const now = Date.now()

    const page = await ctx.db
      .query('signInChallenges')
      .withIndex('by_expires', (q) => q.lte('expiresAt', now))
      .take(PRUNE_ROWS_PER_TRANSACTION)

    for (const row of page) await ctx.db.delete(row._id)

    const isDone = page.length < PRUNE_ROWS_PER_TRANSACTION
    if (!isDone) {
      await ctx.scheduler.runAfter(0, internal.crons.pruneSignInChallenges, {})
    }
    return { deleted: page.length, isDone }
  },
})

/**
 * Delete attempt rows whose window closed more than
 * `signInGate.ATTEMPT_RETENTION_MS` ago.
 *
 * **Thirty days, and the constant is imported rather than restated.** It lives
 * beside the table's own model in `signInGate.ts` — the module that also keeps
 * the send budget in that record — so the retention and the thing that reads the
 * record cannot disagree. A copier shortening retention edits one line there and
 * this follows.
 *
 * **What is being deleted matters more than the number.** Every row holds an
 * address somebody typed into a public login box: personal data about a person
 * who may have no relationship with this app at all, written by an
 * unauthenticated caller. The necessity ends when the counter bucket it
 * describes is long over.
 *
 * Measured from `windowStart`, the bucket's start rather than its last activity —
 * so a row's newest entry is kept for the retention minus up to one
 * `ATTEMPT_WINDOW_MS`, and the hourly schedule adds up to an hour on top. Ranged
 * on `by_window`; every candidate is deleted, so the continuation terminates for
 * the same reason as above.
 *
 * **It deletes the send ledger along with the audit log**, because they are one
 * table (`schema.ts`). That is harmless only while retention stays far above
 * `ATTEMPT_WINDOW_MS`: pruning inside the budget's two-bucket memory would hand
 * a throttled address its send budget back. Thirty days against one hour leaves
 * no room for that by accident; the two numbers may not be brought close.
 */
export const pruneSignInAttempts = systemMutation({
  args: {},
  returns: v.object({ deleted: v.number(), isDone: v.boolean() }),
  handler: async (ctx): Promise<{ deleted: number; isDone: boolean }> => {
    const cutoff = Date.now() - ATTEMPT_RETENTION_MS

    const page = await ctx.db
      .query('signInAttempts')
      .withIndex('by_window', (q) => q.lt('windowStart', cutoff))
      .take(PRUNE_ROWS_PER_TRANSACTION)

    for (const row of page) await ctx.db.delete(row._id)

    const isDone = page.length < PRUNE_ROWS_PER_TRANSACTION
    if (!isDone) {
      await ctx.scheduler.runAfter(0, internal.crons.pruneSignInAttempts, {})
    }
    return { deleted: page.length, isDone }
  },
})

/**
 * Delete request rows older than `signInGate.SIGN_IN_REQUEST_RETENTION_MS`,
 * WHATEVER BECAME OF THEM.
 *
 * A row is normally deleted within seconds by the decision it was queued for
 * (`signIn.processSignInRequest`). What reaches this is the rest: a row whose
 * decision threw and rolled back, and — under a backlog — a row whose decision is
 * still waiting in the scheduler. Deleting the second kind is the retention
 * working, not a casualty of it: the age bound is the promise, and the decision
 * that later finds its row gone returns without writing anything, so the backlog
 * drains faster. The constant's docstring says what that costs a person.
 *
 * **What is being deleted matters more than the number.** Every row is an address
 * somebody typed into a public login box, written by an unauthenticated caller.
 *
 * Ranged on the built-in `by_creation_time`; every row the range returns is
 * deleted, so the candidate set strictly shrinks and the continuation terminates.
 */
export const pruneSignInRequests = systemMutation({
  args: {},
  returns: v.object({ deleted: v.number(), isDone: v.boolean() }),
  handler: async (ctx): Promise<{ deleted: number; isDone: boolean }> => {
    const cutoff = Date.now() - SIGN_IN_REQUEST_RETENTION_MS

    const page = await ctx.db
      .query('signInRequests')
      .withIndex('by_creation_time', (q) => q.lt('_creationTime', cutoff))
      .take(PRUNE_ROWS_PER_TRANSACTION)

    for (const row of page) await ctx.db.delete(row._id)

    const isDone = page.length < PRUNE_ROWS_PER_TRANSACTION
    if (!isDone) {
      await ctx.scheduler.runAfter(0, internal.crons.pruneSignInRequests, {})
    }
    return { deleted: page.length, isDone }
  },
})

/**
 * Delete per-IP counter rows whose hour has ended.
 *
 * **Retention is the counter's own window** — `signInGate.ATTEMPT_WINDOW_MS`,
 * the hour each row's `windowStart` opens. The ceiling reads only the row for the
 * CURRENT window (`signInIpGuard.admitRequestFromIp`), so a row from an earlier
 * one answers nothing the moment its hour ends, and deleting it changes no
 * decision. There is no second retention constant to drift from the first: the
 * cutoff is the current window's start, derived from the same function the
 * ceiling keys on.
 *
 * **What is being deleted matters more than the number.** Every row is an IP key:
 * personal data about whoever was behind it, written by an unauthenticated caller,
 * and of no use once its hour is over.
 *
 * Ranged on `by_window`, strictly below the current window's start — so the live
 * hour is never touched; every row the range returns is deleted, so the candidate
 * set strictly shrinks and the continuation terminates.
 */
export const pruneSignInIpCounters = systemMutation({
  args: {},
  returns: v.object({ deleted: v.number(), isDone: v.boolean() }),
  handler: async (ctx): Promise<{ deleted: number; isDone: boolean }> => {
    const currentWindow = attemptWindowStart(Date.now())

    const page = await ctx.db
      .query('signInIpCounters')
      .withIndex('by_window', (q) => q.lt('windowStart', currentWindow))
      .take(PRUNE_ROWS_PER_TRANSACTION)

    for (const row of page) await ctx.db.delete(row._id)

    const isDone = page.length < PRUNE_ROWS_PER_TRANSACTION
    if (!isDone) {
      await ctx.scheduler.runAfter(0, internal.crons.pruneSignInIpCounters, {})
    }
    return { deleted: page.length, isDone }
  },
})

/**
 * Delete `authRateLimits` rows whose allowance has fully grown back.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * WHY THE TABLE HAS ROWS AT ALL, GIVEN THAT THIS BACKEND'S REDEMPTION PATH
 * NEVER TOUCHES IT.
 *
 * The library writes it from two places, and only one is reachable here:
 *
 *   - `mutations/verifyCodeAndSignIn.js:22,33-34` — `identifier` is
 *     `args.params.email ?? args.params.phone`, and `recordFailedSignIn` runs
 *     ONLY when the caller NAMED one (`if (identifier !== undefined)`). So the
 *     table is **opt-in for whoever is calling**: a stranger who posts
 *     `auth:signIn({ params: { code, email } })` with no provider walks straight
 *     into `verifyCodeAndSignIn` (`signIn.js:13-24`), fails to find a code, and
 *     leaves a row keyed on whatever string they chose. It is not incidental
 *     growth from real sign-ins — this app's own redemption goes through
 *     `handleCredentials` (`signIn.js:102-116`), which touches no rate limit at
 *     all.
 *   - `mutations/retrieveAccountWithCredentials.js:26-30` — keyed on an
 *     `authAccounts._id`, and that table is always empty in this provider shape.
 *
 * The identifier need not be an address, need not be normalised, and need not
 * belong to anybody — and its length is the caller's choice too, which is why
 * this prune reads {@link AUTH_RATE_LIMIT_PRUNE_ROWS_PER_TRANSACTION} rows at a
 * time rather than the shared page. The library deletes a row only when a later
 * attempt SUCCEEDS (`resetSignInRateLimit`), and an identifier that never
 * succeeds never gets one. So without this prune the table grows one row per distinct string an
 * attacker feels like typing, forever.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * ────────────────────────────────────────────────────────────────────────────
 * WHY DELETING IS SAFE, AND THE ONE LINE OF ARITHMETIC IT RESTS ON.
 *
 * `getRateLimitState` (`rateLimit.js:45-48`) restores the allowance linearly:
 *
 *     attemptsLeft + elapsed × (maxFailedAttempsPerHour / 3_600_000)
 *
 * capped at the max. Once that expression reaches the max, the row answers every
 * question identically to no row at all — `isSignInRateLimited` is false either
 * way, and the next failure writes `max - 1` whether it patches this row or
 * inserts a fresh one. A fully recovered row can therefore be deleted with no
 * behavioural change whatsoever. One that is still short of the max must be left
 * alone: deleting it hands a caller mid-lockout their attempts back.
 *
 * **THE TEST HERE IS THE MAX-INDEPENDENT FORM OF THAT CONDITION, NOT A
 * RECOMPUTATION OF IT.** Recomputing the expression above from a local copy of
 * the two constants works, and it has a failure mode this scaffold cannot
 * accept: `convex/auth.ts` deliberately leaves `signIn.maxFailedAttempsPerHour`
 * UNSET (the library default of 10 at `rateLimit.js:1` applies), a copier may
 * set it, and a local copy of that number lower than the configured one deletes
 * rows MID-LOCKOUT — silently, and in the unsafe direction.
 *
 * The rate is `max per hour` whatever the max is, and `attemptsLeft` never falls
 * below zero (`recordFailedSignIn` only runs when the restored allowance was at
 * least 1, so the patched value is at least 0). Recovery from the floor
 * therefore takes at most ONE HOUR, for every possible configured max. So:
 *
 *     now - lastAttemptTime >= one hour  ⟹  the row is fully recovered.
 *
 * One constant, no coupling to `auth.ts`, and wrong in the safe direction if it
 * is ever wrong at all — it keeps a recovered row for up to an hour longer than
 * strictly necessary, and never deletes one early. Do not add the recomputation
 * on top: it re-introduces the coupling and, since anything an hour old is
 * recovered by construction, the recomputed test would be dead code that reads
 * as load-bearing.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * **`lastAttemptTime` decides; `_creationTime` only finds candidates.** There is
 * no index on `lastAttemptTime` (the library indexes `identifier` alone), and
 * `lastAttemptTime >= _creationTime` always, so a creation-time range is a
 * superset of the rows that can pass — which is exactly what a candidate range
 * has to be.
 *
 * **THIS IS THE PRUNE THAT SKIPS ROWS, SO IT IS THE ONE THAT NEEDS A CURSOR.**
 * A skipped row stays in range, so re-reading from the start of the range would
 * hand the next transaction the same page and schedule itself forever. `after`
 * is a `_creationTime` cursor set only by the run's own continuation: each page
 * starts strictly after the last row examined, so the walk advances whether or
 * not anything was deleted, and ends when the range is exhausted.
 */
export const pruneAuthRateLimits = systemMutation({
  args: {
    /** Continuation cursor, set only by this function's own reschedule. */
    after: v.optional(v.number()),
  },
  returns: v.object({
    examined: v.number(),
    deleted: v.number(),
    isDone: v.boolean(),
  }),
  handler: async (
    ctx,
    { after },
  ): Promise<{ examined: number; deleted: number; isDone: boolean }> => {
    const cutoff = Date.now() - RATE_LIMIT_FULL_RECOVERY_MS
    // Absent means "start of the range", which is a real first-page default and
    // not a papered-over missing value: every `_creationTime` is above zero.
    const cursor = after === undefined ? 0 : after

    const page = await ctx.db
      .query('authRateLimits')
      .withIndex('by_creation_time', (q) =>
        q.gt('_creationTime', cursor).lt('_creationTime', cutoff),
      )
      .take(AUTH_RATE_LIMIT_PRUNE_ROWS_PER_TRANSACTION)

    let deleted = 0
    for (const row of page) {
      if (row.lastAttemptTime > cutoff) continue
      await ctx.db.delete(row._id)
      deleted += 1
    }

    const isDone = page.length < AUTH_RATE_LIMIT_PRUNE_ROWS_PER_TRANSACTION
    if (!isDone) {
      await ctx.scheduler.runAfter(0, internal.crons.pruneAuthRateLimits, {
        after: page[page.length - 1]._creationTime,
      })
    }
    return { examined: page.length, deleted, isDone }
  },
})

/* -------------------------------------------------------------------------- */
/* The schedule                                                                */
/* -------------------------------------------------------------------------- */

const crons = cronJobs()

/**
 * Quarter-hourly rather than hourly, because these rows are the sharpest thing
 * this backend stores: an address plus a hash that is equivalent to a live code
 * for anyone who can invert 10^8 candidates (`signInChallengeCore.ts`). The code
 * itself is dead at `expiresAt` regardless — the redemption path checks it — so
 * this is about how long the pair sits in the table afterwards, and ten minutes
 * of life followed by an hour of afterlife is the wrong ratio.
 */
crons.interval(
  'prune expired sign-in challenges',
  { minutes: 15 },
  internal.crons.pruneSignInChallenges,
  {},
)

// Like the code challenges: every 15 minutes (a passkey challenge lives two).
crons.interval('prune passkey challenges', { minutes: 15 }, internal.passkeys.retention.prune, {})

/**
 * Hourly against a thirty-day retention, so each run deletes only what aged out
 * in the last hour and the page is small. Daily would do the same job in bigger
 * bites; hourly keeps every transaction uninteresting.
 */
crons.hourly(
  'prune aged sign-in attempt rows',
  { minuteUTC: 20 },
  internal.crons.pruneSignInAttempts,
  {},
)

/**
 * {@link SIGN_IN_REQUEST_PRUNE_EVERY}, inside the one-hour retention — see there.
 * Most runs find nothing: the decision deletes its own row within seconds.
 */
crons.interval(
  'prune aged sign-in request rows',
  SIGN_IN_REQUEST_PRUNE_EVERY,
  internal.crons.pruneSignInRequests,
  {},
)

/**
 * Hourly, a few minutes past the hour: the attempt windows are aligned to the UTC
 * hour (`signInGate.attemptWindowStart`), so each run finds the hour that has
 * just ended and nothing else, and no counter row outlives its window by more
 * than this offset. Offset from the other hourly prunes so they do not open
 * transactions at the same instant.
 */
crons.hourly(
  'prune per-IP counters whose hour has ended',
  { minuteUTC: 5 },
  internal.crons.pruneSignInIpCounters,
  {},
)

/**
 * Hourly, matching {@link RATE_LIMIT_FULL_RECOVERY_MS}: a row becomes deletable
 * exactly one hour after its last failure, so running more often than that only
 * re-reads rows that are not ready. Offset from the run above so two prunes are
 * not opening transactions at the same instant.
 */
crons.hourly(
  'prune recovered auth rate limits',
  { minuteUTC: 40 },
  internal.crons.pruneAuthRateLimits,
  {},
)

export default crons
