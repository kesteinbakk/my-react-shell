/**
 * THE SIGN-IN GATE — the decision behind every sign-in code request, and every
 * write it makes, as plain functions that run inside ONE transaction.
 *
 * Spec: `docs/specifications/sign-in-identity.md`. The rule the whole model
 * exists for: **`users` holds registered people and nothing else.** A login
 * field writes a CHALLENGE keyed on the address somebody typed; the identity row
 * appears only once the code comes back, and under closed membership it does not
 * appear then either — registration made it first (`convex/registration.ts`).
 *
 * This module holds no Convex function definitions. `convex/signIn.ts` wraps
 * these in the scheduled decision mutation, the scheduled deliver action and the
 * mutations around it; keeping the two apart is what lets the decision be read as
 * a decision rather than as a request handler, and it keeps `_generated/api` out
 * of this file so the import graph cannot close into a cycle.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * WHY THERE IS NO TICKET HERE, although the specification's recommended shape
 * has one. A `signInTickets` row proves *the app's own action ran*,
 * and it is mandatory whenever the library's e-mail or phone provider is
 * registered — because `auth:signIn` is then a second, fully functional
 * code-request front door that reaches `createVerificationCode` (which inserts
 * `users` + `authAccounts` BEFORE the send) having passed none of the gates
 * below. This scaffold registers no such provider: the only provider is
 * `ConvexCredentials`, the app owns the challenge table, and the library has no
 * code-request path to reach. There is no second door to guard, and the spec is
 * explicit that guarding a door is worse than not building it.
 *
 * THAT IS CONTINGENT ON THE PROVIDER LIST, NOT ON THE LIBRARY. A copier who adds
 * `ResendOTP` — and they will, because they need real mail — re-opens that door,
 * and the ticket becomes mandatory again in the same change.
 * ────────────────────────────────────────────────────────────────────────────
 */

import type { Doc, Id } from './_generated/dataModel'
import type { MutationCtx, QueryCtx } from './_generated/server'
import { MAX_STORED_EMAIL_LENGTH, capStoredEmail, isValidEmail, normalizeEmail } from './authGate'
import { findMemberByEmail } from './registration'
import type { SignInOutcome } from './schema'
import { SIGN_IN_CODE_TTL_MS } from './signInChallengeCore'

/* -------------------------------------------------------------------------- */
/* The knobs — one home, so the budget, the ceiling and the prune cannot        */
/* disagree with each other                                                    */
/* -------------------------------------------------------------------------- */

/**
 * The attempt record's counter bucket, and therefore the window every budget
 * below is kept in.
 *
 * One hour. The record is a counter per (address, outcome, window) rather than a
 * row per attempt, so this is also what bounds the table structurally: a flood of
 * one string is one row growing an integer.
 */
export const ATTEMPT_WINDOW_MS = 60 * 60 * 1000

/**
 * How long an attempt row is kept.
 *
 * Thirty days, and it is a declared retention rather than a default: every row
 * here holds an address somebody typed into a public login box, which is personal
 * data about a person who may have no relationship with this app at all. The
 * necessity ends when the window the counter covers is long over.
 *
 * **Enforced by `crons.ts` → `pruneSignInAttempts`**, which ranges on this
 * constant rather than on a copy of it. It is declared here, beside the table's
 * own model, so the retention and the number that implements it cannot drift:
 * a second literal at the cron is how a stated retention quietly stops being
 * the one the code keeps.
 */
export const ATTEMPT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000

/**
 * THE MAXIMUM AGE OF A `signInRequests` ROW — processed, failed or still queued.
 *
 * A request row normally lives for the seconds between the public endpoint writing
 * it and the scheduled decision deleting it. This bounds the rest: a decision that
 * threw (its transaction rolled back, so the row stayed), and a request still
 * waiting behind a backlog.
 *
 * **So it has two jobs, and the second one is easy to miss.** It sweeps
 * stragglers, and it is also the LONGEST WAIT THE REQUEST PATH HONOURS: the prune
 * deletes a row by age whatever became of it, the decision still queued for that
 * row then finds nothing and returns, and the request is dropped without a trace.
 * One hour, because a person who asked for a code an hour ago has stopped waiting
 * for it — and every row here holds an address somebody typed into a public login
 * box, personal data whose necessity ends once the request is decided.
 *
 * **Enforced by `crons.ts` → `pruneSignInRequests`**, which ranges on this
 * constant, on a cron that runs more often than it — so no row outlives this plus
 * one cron interval, except while a flood holds the prune's own continuations in
 * the scheduler's queue (`convex/signIn.ts` → *What a flood costs*).
 */
export const SIGN_IN_REQUEST_RETENTION_MS = 60 * 60 * 1000

/**
 * What an overlong request address is stored with in place of its tail. Any
 * character works that `normalizeEmail` leaves alone — not whitespace, and its
 * own lowercase.
 */
const OVERLONG_ADDRESS_MARK = '…'

/**
 * THE FORM A `signInRequests` ROW STORES AN ADDRESS IN, and the key the erase
 * walk looks it up by — one derivation, so the two cannot disagree. Takes an
 * already-normalised string.
 *
 * **Capped at {@link MAX_STORED_EMAIL_LENGTH} + 1, never at the cap itself.** The
 * decision runs later, on what this stored, and it must see what the caller sent:
 * an address over the cap is `invalid-address`. Truncated to the cap, it would be
 * decided as its first 254 characters instead — a valid-shaped string, looked up
 * in the registry, and mailed a code if a member's registered address is exactly
 * that prefix. So an overlong address keeps its first 254 characters and gains
 * {@link OVERLONG_ADDRESS_MARK}: 255 characters, which `isValidEmail` refuses.
 *
 * **A mark, not the 255th character.** The decision normalises again, and
 * `normalizeEmail` trims: had the 255th character been a space, truncation would
 * leave it last, the trim would remove it, and the decision would see the
 * 254-character prefix after all. The mark is neither trimmed nor lowercased, so
 * normalising a stored value changes nothing.
 *
 * The attempt row the decision files is keyed exactly as a direct request would
 * key it — `recordSignInAttempt` caps to the first 254 characters itself.
 *
 * It branches on the length of the caller's own input and on nothing else, so it
 * tells a caller nothing they did not send.
 */
export function signInRequestEmail(normalized: string): string {
  return normalized.length > MAX_STORED_EMAIL_LENGTH
    ? normalized.slice(0, MAX_STORED_EMAIL_LENGTH) + OVERLONG_ADDRESS_MARK
    : normalized
}

/**
 * The minimum gap between two codes sent to one address.
 *
 * It is a mail-bombing bound, not a guessing bound: without it, one address is a
 * lever for putting a message in somebody else's inbox as fast as the endpoint
 * can be called. A person who did not receive the first code waits a minute.
 */
export const SEND_COOLDOWN_MS = 60_000

/**
 * How many codes one address may be sent inside {@link ATTEMPT_WINDOW_MS}.
 *
 * TWO THINGS DEPEND ON THIS NUMBER AND THE SECOND ONE IS EASY TO MISS.
 *
 * 1. **It is half of the brute-force bound.** In this provider shape the app's
 *    per-challenge failure cap is the ONLY thing counting wrong codes — the
 *    library's `signIn.maxFailedAttempsPerHour` never enters the redemption path
 *    here and bounds nothing. Each new code is a fresh cap, so the real bound on
 *    guessing one address is **the per-challenge cap MULTIPLIED BY this budget**.
 *    Raising either one relaxes it; neither may be raised without reading the
 *    other (the cap is `MAX_REDEEM_ATTEMPTS_PER_CHALLENGE` in `convex/otpRedeem.ts`).
 *    That is the bound per address. Across the deployment the third factor is
 *    {@link DEPLOYMENT_MAX_SENDS_PER_WINDOW}: at most that many codes per window
 *    across all members, each with the same per-challenge cap.
 * 2. **The `sent` attempt row is written BEFORE the send** — inside the decision
 *    mutation, while the mail leaves from a scheduled action afterwards. So a
 *    `sendCode` seam that throws consumes the budget for a mail that never went.
 *    That is the right direction (it throttles rather than opens), and it has a
 *    cost worth stating plainly: a broken mail seam does not degrade, it LOCKS A
 *    MEMBER OUT for the rest of the window. A copier whose members report "no
 *    code, and now it says nothing at all" is reading this failure mode.
 */
export const MAX_SENDS_PER_ADDRESS_PER_WINDOW = 5

/**
 * THE DEPLOYMENT-WIDE CEILING, AND IT COUNTS **SENDS**, NOT REQUESTS.
 *
 * The distinction is the whole safety of this constant and it is in the name on
 * purpose. A ceiling counting *requests* would be an unauthenticated global
 * sign-in lockout: the request action is public, so any stranger could loop it
 * and stop every member of the app from signing in until the window rolled. A
 * ceiling counting *sends* cannot be reached that way — {@link deploymentSendCount}
 * counts `sent` rows only, and the check below runs LAST, after the registry
 * lookup, the eligibility gate and the per-address budget. Reaching it therefore
 * requires the caller to already hold that many REGISTERED, ACTIVE, in-budget
 * addresses (at {@link MAX_SENDS_PER_ADDRESS_PER_WINDOW} each, ≥ 60 of them).
 *
 * The spec calls this lever a self-DoS and it is one: once it trips, nobody can
 * sign in until the window rolls. That is why it sits above everything else as a
 * last resort, and why tripping it has to ALERT A HUMAN rather than quietly
 * refuse everybody until somebody complains — see {@link withinDeploymentSendCeiling}
 * for what this scaffold can and cannot do about that.
 *
 * IT IS ALSO THE DEPLOYMENT-WIDE FACTOR OF THE GUESSING BOUND. Each code carries
 * `MAX_REDEEM_ATTEMPTS_PER_CHALLENGE` (`convex/otpRedeem.ts`), so across all
 * members at most this many codes × that cap wrong guesses land per window —
 * three hundred × five, fifteen hundred an hour. The per-address product does
 * not move when this is raised; this number does.
 *
 * IT ALSO BOUNDS ITS OWN READ, which is why it can be checked with a `.collect()`
 * at all: each `sent` row carries a count of at least one, so at most this many
 * rows exist per window and the ceiling check reads at most twice that. A copier
 * who raises this to five figures has also turned that read into a five-figure
 * scan and must replace it with a counter row before doing so.
 */
export const DEPLOYMENT_MAX_SENDS_PER_WINDOW = 300

/**
 * THE PER-IP CEILING — code REQUESTS one caller key may make inside
 * {@link ATTEMPT_WINDOW_MS}. The sixty-first in a window is refused before it is
 * recorded or scheduled (`convex/signInIpGuard.ts`).
 *
 * A COARSE BACKSTOP, AND NEVER THE KEY A BUDGET IS KEPT ON. An office, a campus or
 * a mobile carrier's NAT puts hundreds of people behind one key, so this number is
 * set for a script and not for a person: sixty is a code a minute for an hour, from
 * one address, with the one-minute cooldown already making a single person's
 * second request in that minute pointless. The per-address budget
 * ({@link MAX_SENDS_PER_ADDRESS_PER_WINDOW}) and the deployment ceiling
 * ({@link DEPLOYMENT_MAX_SENDS_PER_WINDOW}) stay underneath it and do not move when
 * it does: they bound what is MAILED, this bounds what one caller can put into the
 * scheduler's queue. Lowering it far enough to matter to a person locks members
 * out; raising it far enough to stop mattering hands the flood back to the queue
 * (`convex/signIn.ts` → *What a flood costs*).
 *
 * IT COUNTS REQUESTS, NOT SENDS — the count {@link DEPLOYMENT_MAX_SENDS_PER_WINDOW}
 * must never keep, because a deployment-wide request count is a lockout any
 * stranger can trip. This one is keyed on the caller, so tripping it refuses the
 * caller who tripped it, and whoever shares their key, and nobody else.
 *
 * One fixed window, the attempt record's own, so a caller can fit two windows'
 * worth across one boundary. That is the ordinary fixed-window trade, and twice a
 * coarse backstop is still a backstop.
 */
export const MAX_REQUESTS_PER_IP_PER_WINDOW = 60

/* -------------------------------------------------------------------------- */
/* The eligibility gate                                                        */
/* -------------------------------------------------------------------------- */

/**
 * Why a code request was refused — for the ATTEMPT RECORD ONLY.
 *
 * Never returned to a caller, never derivable from a response: every refusal
 * answers the client identically (`convex/signIn.ts`). This exists so an operator
 * can see what the login surface is doing, and so the send budget has something
 * to count.
 */
export type SignInVerdict = 'ok' | 'not-registered' | 'inactive'

/**
 * THE MEMBERSHIP DECISION. Closed membership, and this is where it is made.
 *
 * A code is sent only when the normalised address resolves to exactly one
 * `users` row that is `isActive === true`. The test is POSITIVE — a present
 * allow-signal, never `!== false` — for the reason `schema.ts` makes the column a
 * required `v.boolean()`: absent must not mean allowed.
 *
 * **Synchronous and ctx-free on purpose, and that is a fact about this scaffold
 * rather than about the design.** There is one people table and one flag, so
 * there is nothing to read. A copied project whose eligibility spans more rows —
 * an organisation that must still be active, an approval stamp, a domain grant
 * that can be withdrawn — makes this `async (ctx, user)` and widens it here,
 * which is the one edit. Every call site is a comparison against `'ok'`, so
 * forgetting the `await` is a compile error rather than a gate that silently
 * passes a `Promise`.
 *
 * **THE DOOR IS NOT THE GUARD.** This runs only when a code is issued. Liveness
 * on every subsequent call is `gates.requireMember`'s row read — without it,
 * deactivating somebody would have no effect on a session already minted, for up
 * to thirty days. Two checks, two jobs; neither replaces the other.
 */
export function signInGateVerdict(user: Doc<'users'>): SignInVerdict {
  if (user.isActive !== true) return 'inactive'
  return 'ok'
}

/* -------------------------------------------------------------------------- */
/* The attempt record                                                          */
/* -------------------------------------------------------------------------- */

/** The counter bucket an instant falls in. */
export function attemptWindowStart(at: number): number {
  return Math.floor(at / ATTEMPT_WINDOW_MS) * ATTEMPT_WINDOW_MS
}

/**
 * Record one attempt: a COUNTER per (address, outcome, window), never a row per
 * attempt.
 *
 * It normalises and caps its own input rather than trusting the caller to have
 * done it. `normalizeEmail` is idempotent, so the second call on an
 * already-normalised string costs nothing — and it means this function is correct
 * for whoever calls it next, whatever form of the address they hold.
 *
 * **Returns the id of the row it counted into — the HOUR BUCKET'S row**, shared by
 * every attempt with this address and outcome in this window, not a row per
 * attempt. For a `sent` row that id is what the send is carried by: the scheduled
 * deliver is handed it instead of the address, and reads the address back from the
 * row. `email` is part of the row's key, so no patch ever changes it, and the
 * address read back is exactly the one the decision keyed.
 *
 * `.first()` rather than `.unique()` deliberately: a duplicate bucket (which
 * Convex's OCC should make impossible) must not turn the record-keeping into the
 * thing that fails a sign-in path.
 */
export async function recordSignInAttempt(
  ctx: MutationCtx,
  emailRaw: string,
  outcome: SignInOutcome,
  now: number = Date.now(),
): Promise<Id<'signInAttempts'>> {
  const email = capStoredEmail(normalizeEmail(emailRaw))
  const windowStart = attemptWindowStart(now)

  const existing = await ctx.db
    .query('signInAttempts')
    .withIndex('by_email_outcome_window', (q) =>
      q.eq('email', email).eq('outcome', outcome).eq('windowStart', windowStart),
    )
    .first()

  if (existing !== null) {
    await ctx.db.patch(existing._id, { count: existing.count + 1, lastAt: now })
    return existing._id
  }

  return await ctx.db.insert('signInAttempts', {
    email,
    outcome,
    windowStart,
    count: 1,
    firstAt: now,
    lastAt: now,
  })
}

/* -------------------------------------------------------------------------- */
/* The budgets                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Sends recorded for one address across the current and previous buckets, with
 * the most recent send's instant.
 *
 * Two buckets rather than one is the ordinary fixed-window trade: the bound is at
 * most {@link MAX_SENDS_PER_ADDRESS_PER_WINDOW} inside the current bucket
 * including carry-over, never an unbounded rolling count.
 *
 * **The `sent` rows ARE the send ledger** — that is why no second send-log table
 * exists, and why the attempt record's retention is also the budget's memory.
 */
export async function addressSendRecord(
  ctx: QueryCtx,
  email: string,
  now: number,
): Promise<{ count: number; lastAt: number }> {
  const rows = await ctx.db
    .query('signInAttempts')
    .withIndex('by_email_outcome_window', (q) =>
      q
        .eq('email', capStoredEmail(email))
        .eq('outcome', 'sent')
        .gte('windowStart', attemptWindowStart(now - ATTEMPT_WINDOW_MS)),
    )
    .collect()

  let count = 0
  let lastAt = 0
  for (const row of rows) {
    count += row.count
    if (row.lastAt > lastAt) lastAt = row.lastAt
  }
  return { count, lastAt }
}

/**
 * May another code go to this address now? Cooldown and per-address budget, both
 * as positive tests, both recorded as the same `throttled` outcome so neither is
 * distinguishable from the other or from anything else.
 */
export async function withinAddressSendBudget(
  ctx: QueryCtx,
  email: string,
  now: number,
): Promise<boolean> {
  const { count, lastAt } = await addressSendRecord(ctx, email, now)
  if (lastAt !== 0 && now - lastAt < SEND_COOLDOWN_MS) return false
  if (count >= MAX_SENDS_PER_ADDRESS_PER_WINDOW) return false
  return true
}

/** Every send recorded across the whole deployment, in the same two buckets. */
export async function deploymentSendCount(ctx: QueryCtx, now: number): Promise<number> {
  const rows = await ctx.db
    .query('signInAttempts')
    .withIndex('by_outcome_window', (q) =>
      q.eq('outcome', 'sent').gte('windowStart', attemptWindowStart(now - ATTEMPT_WINDOW_MS)),
    )
    .collect()

  return rows.reduce((sum, row) => sum + row.count, 0)
}

/**
 * The deployment-wide ceiling, checked LAST and alerting when it refuses.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * WHAT THIS SCAFFOLD CAN DO ABOUT "ALERT A HUMAN", STATED HONESTLY BECAUSE THE
 * HALF-MEASURE IS THE THING THE SPEC FORBIDS.
 *
 * The spec requires that tripping this ceiling alerts somebody rather than
 * quietly refusing everybody until a member complains. A Convex backend with no
 * dependencies has exactly one outbound channel: the log. So this writes a
 * distinctive, greppable line —
 *
 *     [sign-in] DEPLOYMENT SEND CEILING TRIPPED
 *
 * — and **that is not yet an alert.** A line in a log nobody reads is precisely
 * the silent refusal the requirement exists to prevent. What turns it into one is
 * a Convex log stream (or exception reporting) with a rule matching that exact
 * string, wired by the copier in the same change that provisions the mail seam.
 * Until they do, this control degrades to "the app is down and the reason is
 * discoverable afterwards". Do not delete this paragraph when wiring the alert;
 * change it to say where the rule lives.
 *
 * **The line carries no address.** Who was refused is not the operator's signal —
 * how many sends the deployment made is — and an address in a log line is the
 * sensitive half of every row this backend keeps.
 *
 * **It logs on every refusal rather than once.** That is deliberate and it is
 * safe only because of the ordering above: a stranger can never reach this
 * branch, because they are refused as `not-registered` several checks earlier.
 * The only callers who can produce this line are registered, active, in-budget
 * members — so the volume is the number of real people being locked out, which is
 * the size of the incident and exactly what an alert rule should see. Moving this
 * check earlier in the decision would hand a stranger a log-flood lever and the
 * ceiling a way to be tripped for free; it is last for both reasons.
 * ────────────────────────────────────────────────────────────────────────────
 */
export async function withinDeploymentSendCeiling(ctx: QueryCtx, now: number): Promise<boolean> {
  const sends = await deploymentSendCount(ctx, now)
  if (sends < DEPLOYMENT_MAX_SENDS_PER_WINDOW) return true

  console.error('[sign-in] DEPLOYMENT SEND CEILING TRIPPED — no member can sign in', {
    sends,
    ceiling: DEPLOYMENT_MAX_SENDS_PER_WINDOW,
    windowStart: attemptWindowStart(now),
    windowMs: ATTEMPT_WINDOW_MS,
  })
  return false
}

/* -------------------------------------------------------------------------- */
/* The challenge                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Write the challenge for an address, REPLACING whatever stood there.
 *
 * Latest-wins is a security property, not tidiness. Two live codes for one
 * address would multiply the guessing surface by the send budget: an attacker
 * would not face one 8-digit code with one failure cap, but
 * {@link MAX_SENDS_PER_ADDRESS_PER_WINDOW} of them at once, each with a cap of its
 * own. Re-issuing a code RETIRES the previous one, which is also what a person
 * clicking "send it again" expects — the older mail stops working.
 *
 * The delete is a loop over every row for the address rather than a single
 * `.first()`: the table is only ever written here, so a second row should be
 * impossible, and an impossible row that survives is a live code nobody can see.
 *
 * `failedAttempts` starts at 0 and lives ON THIS ROW — see `schema.ts` for why
 * the counter cannot be kept anywhere else. Returns the expiry it wrote, so the
 * mail states the same deadline the redemption enforces rather than a second one
 * computed beside it.
 */
export async function replaceSignInChallenge(
  ctx: MutationCtx,
  email: string,
  codeHash: string,
  now: number = Date.now(),
): Promise<number> {
  const existing = await ctx.db
    .query('signInChallenges')
    .withIndex('by_email', (q) => q.eq('email', email))
    .collect()
  for (const row of existing) await ctx.db.delete(row._id)

  const expiresAt = now + SIGN_IN_CODE_TTL_MS
  await ctx.db.insert('signInChallenges', { email, codeHash, expiresAt, failedAttempts: 0 })
  return expiresAt
}

/**
 * Retire a challenge whose code was never delivered — the deliver action's
 * cleanup when the send throws (`signIn.abandonSignInSend`).
 *
 * **Matched on the hash, not merely on the address.** A blind delete-by-address
 * would let a failing send retire a *newer* challenge that a later request had
 * already replaced it with, which is a member locked out by somebody else's
 * failure. Deleting only the row still holding this code's hash makes the cleanup
 * idempotent and unable to touch anything but what it wrote.
 *
 * A challenge left standing behind a failed send would not be a catastrophe — it
 * expires in minutes and nobody has the code — but nothing was requested from the
 * caller's point of view, so nothing should stand.
 */
export async function discardSignInChallenge(
  ctx: MutationCtx,
  email: string,
  codeHash: string,
): Promise<void> {
  const rows = await ctx.db
    .query('signInChallenges')
    .withIndex('by_email', (q) => q.eq('email', email))
    .collect()
  for (const row of rows) {
    if (row.codeHash === codeHash) await ctx.db.delete(row._id)
  }
}

/* -------------------------------------------------------------------------- */
/* The whole request decision                                                  */
/* -------------------------------------------------------------------------- */

/**
 * THE REQUEST DECISION, top to bottom, in one transaction.
 *
 * It runs inside `signIn.processSignInRequest`, a scheduled mutation: no client
 * awaits it, so nothing in it — the registry read, the budget reads, the ceiling's
 * log line — is on a path a caller can time.
 *
 * Returns whether to send and, on a send, the id of the `sent` attempt row the
 * send is carried by — NOTHING ELSE: no reason, no verdict, no normalised address
 * echoed back. The id is there so the scheduled deliver can be handed an id rather
 * than an address (`convex/signIn.ts` → `deliverSignInCode`); a refusal carries
 * none, so nothing downstream can be pointed at a row that is not a send. A later
 * reader cannot widen this return "just for logging" without the change being
 * visible at the type.
 *
 * THE ORDER OF THE CHECKS IS LOAD-BEARING, and not for the usual reason of doing
 * cheap work first:
 *
 *   1. shape      — a malformed address is refused without a single read.
 *   2. registry   — exactly one row, or refuse. An `ambiguous` pair is filed as
 *                   `inactive`: two rows on one address is a broken registration
 *                   invariant, and the fail-closed answer to a broken invariant
 *                   is to refuse, not to pick one.
 *   3. gate       — the membership decision.
 *   4. budget     — cooldown and per-address send budget.
 *   5. ceiling    — LAST, so that only a registered, active, in-budget caller can
 *                   reach it. That is what keeps the deployment-wide ceiling out
 *                   of a stranger's reach and its alert out of a stranger's
 *                   log-flood. See {@link withinDeploymentSendCeiling}.
 *
 * Every branch writes exactly one attempt row and returns. The `sent` row is
 * written HERE, before the mail leaves — see {@link MAX_SENDS_PER_ADDRESS_PER_WINDOW}
 * for what that costs when the seam is broken.
 *
 * **It decides; it does not mint.** No code is generated and no challenge is
 * written in this transaction. The code comes from `crypto.getRandomValues`,
 * which `signInChallengeCore.ts` requires to run in the ACTION runtime rather
 * than in the deterministic mutation runtime, and the hash is taken beside it —
 * so the challenge is written by a later, scheduled transaction. The cost is
 * that a `sent` row can exist for a moment with no challenge behind it; the
 * benefit is that a credential is never minted where its randomness is in
 * question.
 *
 * `now` is the moment the decision runs, not the moment the request arrived, so
 * the cooldown compares sends as they actually happen: a resend clicked while a
 * backlog held the first request is throttled rather than mailed twice.
 */
export async function decideSignInRequest(
  ctx: MutationCtx,
  submittedEmail: string,
  now: number = Date.now(),
): Promise<{ send: false } | { send: true; sentAttemptId: Id<'signInAttempts'> }> {
  const email = normalizeEmail(submittedEmail)

  if (email === '' || !isValidEmail(email)) {
    await recordSignInAttempt(ctx, email, 'invalid-address', now)
    return { send: false }
  }

  const { user, ambiguous } = await findMemberByEmail(ctx, email)
  if (ambiguous) {
    await recordSignInAttempt(ctx, email, 'inactive', now)
    return { send: false }
  }
  if (user === null) {
    await recordSignInAttempt(ctx, email, 'not-registered', now)
    return { send: false }
  }

  if (signInGateVerdict(user) !== 'ok') {
    await recordSignInAttempt(ctx, email, 'inactive', now)
    return { send: false }
  }

  if (!(await withinAddressSendBudget(ctx, email, now))) {
    await recordSignInAttempt(ctx, email, 'throttled', now)
    return { send: false }
  }

  if (!(await withinDeploymentSendCeiling(ctx, now))) {
    await recordSignInAttempt(ctx, email, 'throttled', now)
    return { send: false }
  }

  const sentAttemptId = await recordSignInAttempt(ctx, email, 'sent', now)
  return { send: true, sentAttemptId }
}
