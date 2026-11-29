/**
 * THE PUBLIC REQUEST PATH — the one unauthenticated endpoint this backend has,
 * the send seam behind it, and the scheduled functions that decide, mint and
 * mail.
 *
 * Spec: `docs/specifications/sign-in-identity.md`. The decision itself is in
 * `convex/signInGate.ts`; this module is the plumbing around it — the Convex
 * function definitions, the constant boundary, and the one seam a copied project
 * has to fill.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * FOUR HOPS, AND THE PUBLIC ONES DECIDE NOTHING ABOUT THE ADDRESS.
 *
 *   1. {@link requestSignInCode} — the public action. Reads the caller's IP,
 *      coerces and normalises its argument, makes ONE call, and returns `null`.
 *   2. {@link enqueueSignInRequest} — checks the caller's per-IP ceiling, then
 *      inserts one `signInRequests` row and schedules {@link processSignInRequest}
 *      with that row's id. The ceiling's counter row is the one thing it reads.
 *   3. {@link processSignInRequest} — scheduled, so no client awaits it. Takes the
 *      row, runs the whole decision (`signInGate.decideSignInRequest`), and on a
 *      send schedules {@link deliverSignInCode} with the id of the `sent` attempt
 *      row.
 *   4. {@link deliverSignInCode} — mints the code, stores its hash against the
 *      address it reads back from that `sent` row, and mails it.
 *
 * Hops 1 and 2 are THE REQUEST PATH: everything a caller's clock can measure.
 * Hops 3 and 4 run behind the scheduler, where nobody is timing them. And the
 * scheduler is handed an id at both hand-offs, never an address — so no address
 * lands in the arguments `_scheduled_functions` persists, the one table the erase
 * path cannot reach (`convex/memberRemoval.ts`).
 *
 * CONSTANT SHAPE. {@link requestSignInCode} returns `null` for a registered,
 * unregistered, deactivated, throttled or mistyped address alike — identically in
 * value and in never throwing. Two conditions make that true rather than merely
 * intended, and both are easy to break by accident:
 *
 *   1. **The argument validator cannot refuse where the handler would not.** A
 *      Convex validator narrower than the handler answers a bad address with a
 *      validation error and a good one with `null` — an enumeration oracle
 *      assembled out of two decisions that each looked reasonable alone. Hence
 *      `v.optional(v.any())` below, with the coercion in the handler. The
 *      property required is exactly this: *the validator cannot refuse on the
 *      basis of the address*. (It still refuses an unknown extra argument, which
 *      leaks nothing — the caller chose that shape and learns only what they
 *      already knew.)
 *   2. **A throw escaping the handler is impossible, not merely unlikely.** Every
 *      statement that can fail is inside the `try`; the `catch` only logs; and
 *      the handler's last statement is `return null`.
 *
 * CONSTANT TIME, BY CONSTRUCTION — the single most misread property in this whole
 * contract, so the code names the mechanism it uses.
 *
 * Equalising the DECISION's branches is not achievable: each refusal does strictly
 * less work than the next and the success branch does strictly more than all of
 * them, so an attacker who could time the decision would calibrate on a
 * known-registered address and read the membership roll of a closed app off the
 * clock, unauthenticated and for free. So the request path does not contain the
 * decision. It reads NOTHING KEYED ON THE ADDRESS — no `users` row, no attempt
 * record, no budget, no earlier request for the same address — so there is no
 * branch in it that depends on what was typed: its work is one insert and one
 * scheduler call, whatever was typed. The row is always inserted and never upserted
 * for the same reason: an upsert reads first, and "a row for this address already
 * exists" is a fact about somebody else.
 *
 * THE ONE DECISION ON THE PATH IS THE PER-IP CEILING, and it is allowed there for
 * the reason the rest is not: it reads only the caller's own counter row, found by
 * the caller's own IP key, and it is never handed the address. What it lets a
 * caller time is whether THEY have made sixty requests this hour — which they know
 * already. `convex/signInIpGuard.ts` carries the argument in full.
 *
 * All of it is pinned (`convex/signInInvariants.test.ts`): the two handlers may use
 * `ctx` for exactly the calls named above and call nothing else, the ceiling may
 * touch no table but its own, and every scheduled function in this backend
 * validates its arguments as ids or numbers.
 *
 * **Why not pad every request out to a fixed floor instead**, decision included.
 * A floor equalises the branches only while every one of them finishes inside
 * it, and it holds one of the deployment's concurrent-action permits for its whole
 * length — 64 on Free/Starter, shared with HTTP actions and with `auth:signIn`,
 * through which every client refreshes its session. A few dozen requests a second
 * would starve sign-in and session refresh across the deployment. Do not add one,
 * and do not add a read to the request path "to check first" — the ceiling's own
 * row is the only read it may hold, because it is the only one about the caller
 * rather than about the address.
 *
 * WHAT A FAILURE BEHIND THE BOUNDARY LEAVES — never an error response, and not
 * always a row:
 *
 *   - the send fails (no transport, a provider outage) → a `send-failed` attempt
 *     row and a log line, from {@link deliverSignInCode};
 *   - the decision throws (a code defect) → a failed scheduled job in the
 *     dashboard, and the request row waits for the prune; no attempt row;
 *   - the enqueue fails (the platform refused the write or the schedule) → the
 *     request action's log line, and nothing else;
 *   - the per-IP ceiling refuses → no request row and no job; the first refusal
 *     per key per window logs a line, and a request with no usable IP logs one
 *     every time (`signInIpGuard.admitRequestFromIp` says why the two differ).
 *
 * The request action's `catch` records nothing. A record written there would be a
 * second, address-keyed write on the request path — and the attempt record reads
 * before it writes, so its timing says whether the address was asked for this
 * hour.
 *
 * WHAT A FLOOD COSTS — the residual of this shape, stated so nobody reads "the
 * request returns at once" as "a flood costs nothing":
 *
 *   1. A request holds an action permit for one mutation round trip — what
 *      `auth:signIn` holds for its own `auth:store` call. A refused one too.
 *   2. Every ADMITTED request is one scheduled job until it is processed, and the
 *      rate those jobs are processed at is capped by the plan's concurrent
 *      scheduled-job limit: 8 on Free/Starter, 256 on Pro. On Free/Starter a
 *      flood can outpace it.
 *   3. The queue is first in, first out. A legitimate code waits behind the
 *      backlog twice — once for its decision, once for its send — and the wait
 *      lasts until the queue drains, not until the flood stops.
 *   4. At 1,000,000 outstanding scheduled functions the platform refuses more,
 *      and every mutation in the deployment that schedules then fails: sign-in
 *      (the enqueue fails, the caller still gets `null`, and the request is
 *      lost), the prunes' continuations, and any scheduled work the copied app
 *      adds.
 *   5. The tables a stranger can grow grow at the admitted rate.
 *      `signInAttempts` (thirty-day retention) grows with every decision,
 *      `signInRequests` is bounded by the drain and its prune, every admitted
 *      request leaves a completed `_scheduled_functions` row — ids only — which
 *      Convex keeps for seven days, and `signInIpCounters` holds one row per key
 *      per hour, pruned when the hour ends.
 *   6. What bounds all of the above is the PER-IP CEILING
 *      (`signInGate.MAX_REQUESTS_PER_IP_PER_WINDOW`, enforced in
 *      {@link enqueueSignInRequest}): one key puts at most sixty jobs an hour into
 *      the queue, and a request past that is refused before its row or its job
 *      exists. A flood from one caller is therefore sixty jobs and a log line. A
 *      flood spread across many keys — a botnet, or many IPv6 /64s — still costs
 *      items 1–5 at sixty jobs per key per hour; that is the residual this shape
 *      keeps. To recover from a backlog, cancel the pending
 *      `signIn:processSignInRequest` runs in the dashboard's Schedules view; their
 *      request rows then fall to the prune.
 *
 * The mail limits hold exactly under a flood. Every mail follows a `sent` row
 * written by a decision that read the address's and the deployment's send ledger
 * in the same serializable transaction (`signInGate.ts`), so five codes per
 * address per hour, a minute apart, and three hundred per deployment per hour
 * still bound what leaves. The per-IP ceiling does not replace any of them, and
 * none of them replaces it: they bound what is mailed, it bounds what one caller
 * can queue.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * EVERY FUNCTION HERE DECLARES ITS AUDIENCE THROUGH `convex/gates.ts`:
 * `publicAction` for the one unauthenticated endpoint in this backend
 * (`requestSignInCode`), `systemAction` for the scheduled deliver, and
 * `systemMutation` for every mutation.
 */

import { ConvexError, v } from 'convex/values'
import { internal } from './_generated/api'
import { normalizeEmail } from './authGate'
import { publicAction, systemAction, systemMutation } from './gates'
import { requestIp } from './requestIp'
import { generateSignInCode, hashSignInCode } from './signInChallengeCore'
import {
  decideSignInRequest,
  discardSignInChallenge,
  recordSignInAttempt,
  replaceSignInChallenge,
  signInRequestEmail,
} from './signInGate'
import { admitRequestFromIp } from './signInIpGuard'

/* ════════════════════════════════════════════════════════════════════════════ */
/*                                                                              */
/*  THE SEND SEAM — THE ONE THING A COPIED PROJECT MUST FILL IN                 */
/*                                                                              */
/* ════════════════════════════════════════════════════════════════════════════ */

/**
 * What a copied project's mail transport is handed. Nothing else about the
 * request reaches it: not the verdict, not the attempt record, not whether this
 * address had asked before.
 */
export interface SignInCodeMail {
  /** The normalised address, as `authGate.normalizeEmail` produced it — read back
   *  from the `sent` attempt row the send is carried by. */
  email: string
  /**
   * The code in plaintext. This is the ONLY place it exists outside the person's
   * inbox — the challenge row stores a hash, and nothing returns it to a caller.
   * Do not log it, do not put it in an error, do not pass it to anything that
   * persists its arguments.
   */
  code: string
  /**
   * When it stops being redeemable — the same instant the challenge row holds, so
   * the mail states the deadline the redemption actually enforces rather than a
   * second one computed beside it.
   */
  expiresAt: number
}

/**
 * THE CONTRACT. Deliver the code, or throw.
 *
 * **Required, never optional.** There is no `sendCode?: SendSignInCode` and no
 * `await config.sendCode?.(…)` anywhere in this backend, and there must never be:
 * an optional function invoked with `?.` SILENTLY SUCCEEDS when it is absent,
 * which is the same defect as a dev logger reaching production, in a different
 * costume. An absent transport must be a failure.
 *
 * Throwing is the correct refusal, and it costs the enumeration guarantee
 * nothing: the throw is caught by {@link deliverSignInCode}, becomes a
 * `send-failed` attempt row, and the caller — who was answered `null` before the
 * request was even decided — cannot tell.
 */
export type SendSignInCode = (mail: SignInCodeMail) => Promise<void>

/**
 * The environment variable that selects the development logger, and the ONLY
 * thing that can select it.
 *
 * A POSITIVE ALLOW-SIGNAL COMPARED TO A LITERAL — `=== 'true'` — the shape a
 * dev-only sign-in path is gated with (`docs/code/readme.md` → *Rules*: a guard
 * names the one safe case): selected by exactly this comparison, and absent for every other
 * value.
 *
 * WHY IT MUST BE THIS SHAPE AND NOT ANY OF THE OBVIOUS ONES. A Convex function
 * has no built-in dev/prod discriminator, so every implicit gate an implementer
 * reaches for fails OPEN:
 *
 *   - `process.env.NODE_ENV !== 'production'` is `undefined !== 'production'` →
 *     **true on production**;
 *   - a deployment-name or `CONVEX_SITE_URL` substring allowlist grants on a
 *     string it does not recognise;
 *   - `import.meta.env.DEV` is a client-bundle notion and this repo already
 *     records it as unreliable in a consumed dist (`src/providers/convexClient.ts`).
 *
 * The variable being ABSENT must therefore select refusal, not the logger. It
 * does: see {@link sendCode}.
 */
export const SIGN_IN_CODE_LOG_ENV_VAR = 'SIGN_IN_CODE_LOG_ENABLED'

/** What the unconfigured seam throws. Never reaches a caller — see the type. */
export type SignInSendErrorCode = 'send_not_configured'

/**
 * THE DEVELOPMENT SENDER: it writes the code into the Convex log instead of
 * mailing it, so a developer with no mail transport can still sign in.
 *
 * It is a LIVE CREDENTIAL FOR A NAMED PERSON, written somewhere a contractor with
 * dashboard access, a forwarded log stream or a retained log export can read it.
 * That is account takeover with no exploit skill required, and it is why this
 * function is unreachable without {@link SIGN_IN_CODE_LOG_ENV_VAR} being set to
 * the literal `'true'` — never on a deployment where nobody set it.
 */
const logSignInCodeToConvexLog: SendSignInCode = async ({ email, code, expiresAt }) => {
  console.info('[sign-in] DEVELOPMENT SENDER — the code below is a live credential', {
    email,
    code,
    expiresAt,
  })
}

/**
 * THE SHIPPED SENDER, and the reason a copier who forgets to wire mail gets a
 * failing sign-in rather than a working one.
 *
 * With the flag absent — the state every deployment starts in — this throws. No
 * code is minted into a log, no code is delivered, nobody signs in, and the
 * attempt record fills with `send-failed`. That is the loud, fail-closed failure
 * the seam is supposed to have.
 *
 * **Replace THIS constant to wire real mail**, e.g.
 *
 *     export const sendCode: SendSignInCode = async ({ email, code, expiresAt }) => {
 *       const apiKey = process.env.RESEND_API_KEY
 *       if (apiKey === undefined) throw new Error('RESEND_API_KEY is not set')
 *       await new Resend(apiKey).emails.send({ … })
 *     }
 *
 * and delete the development sender above once the project has staging mail. The
 * spec's mail rules apply to whatever goes here: name the context in the message
 * ("somebody asked for a sign-in code for this address; if that was not you, you
 * can ignore this"), send from a dedicated subdomain with its own SPF/DKIM/DMARC,
 * consume the provider's bounce and complaint webhook, and send NOTHING but the
 * code to an address nobody has proved control of.
 *
 * **The flag is read per call, not once at module load.** Both are fail-closed;
 * per call means an operator who unsets the variable has it take effect on the
 * next send rather than on the next isolate, and there is no module-evaluation
 * order to reason about. (A flag that selects a *provider array* has to be read
 * at module level, because `convexAuth()` is handed the array at definition
 * time. A function seam has no such constraint.)
 */
export const sendCode: SendSignInCode = async (mail) => {
  if (process.env[SIGN_IN_CODE_LOG_ENV_VAR] === 'true') {
    await logSignInCodeToConvexLog(mail)
    return
  }
  throw new ConvexError({ code: 'send_not_configured' satisfies SignInSendErrorCode })
}

/* ════════════════════════════════════════════════════════════════════════════ */
/*  The request path — everything a caller's clock can measure                  */
/* ════════════════════════════════════════════════════════════════════════════ */

/**
 * CHECK THE CALLER'S CEILING, RECORD THE REQUEST AND HAND IT TO THE SCHEDULER —
 * the request path's whole server-side work, and the only thing
 * {@link requestSignInCode} calls.
 *
 * ONE GUARD, THEN one insert and one `runAfter`, and NOTHING ELSE.
 *
 * **The guard is the per-IP ceiling** (`signInIpGuard.admitRequestFromIp`), and it
 * runs FIRST, in the same transaction, so a caller over
 * `signInGate.MAX_REQUESTS_PER_IP_PER_WINDOW` gets no row and no scheduled job —
 * the point of the limit is to keep a flood out of the scheduler's queue, and a
 * check behind the scheduler would already have paid for the job. It is handed
 * `ctx` and the caller's IP, never the address, and it reads only the caller's own
 * counter row: the one decision this path may hold, because what it decides is a
 * fact about the caller and not about anybody they named (the module header has
 * the argument). A null IP and one that is not an address are refused the same
 * way. Every refusal returns `null`, like everything else here.
 *
 * **Past the guard, no read of any kind, no branch of its own, no helper that
 * takes `ctx`** — the one branch it reaches, in `signInGate.signInRequestEmail`,
 * is on the length of the caller's own string. That is what makes its work
 * depend on nothing but what was sent, by construction rather than by
 * measurement. Its read set is the caller's counter row and nothing else, so the
 * only commit that can make OCC retry it is another request from the same key:
 * contention on an ADDRESS never reaches the caller's clock. The count, the
 * insert and the schedule commit together or not at all.
 *
 * The scheduler is handed the ROW'S ID, never the address. Returns `null`, so the
 * id stops here: it never reaches the action, let alone the caller — a later "did
 * my code go out?" read keyed on it would rebuild the oracle this path exists to
 * close.
 *
 * Malformed input is enqueued like any other. Refusing it here would leak
 * nothing — it is the caller's own input — but it would put a branch on the path
 * and buy nothing: well-formed addresses cost an attacker nothing to generate.
 */
export const enqueueSignInRequest = systemMutation({
  args: {
    email: v.string(),
    /** From `requestIp` in the public action — the one reader. `null` is refused, never defaulted. */
    ip: v.union(v.string(), v.null()),
  },
  returns: v.null(),
  handler: async (ctx, { email, ip }): Promise<null> => {
    if (!(await admitRequestFromIp(ctx, ip))) return null
    const key = signInRequestEmail(normalizeEmail(email))
    const requestId = await ctx.db.insert('signInRequests', { email: key })
    await ctx.scheduler.runAfter(0, internal.signIn.processSignInRequest, { requestId })
    return null
  },
})

/**
 * ASK FOR A SIGN-IN CODE. The one unauthenticated, public endpoint in this
 * backend — allowlist it as such wherever a copied project pins its
 * unauthenticated set, and note that the pin must match the ACTION builder and
 * not only query and mutation builders.
 *
 * Returns `null` for a registered, unregistered, deactivated, throttled or
 * mistyped address alike, and for a caller over the per-IP ceiling, and returns it
 * before anything about the address has been decided — see the module header.
 * There is no enumeration oracle here, and there is none on the direct path
 * either: `auth:signIn` has no code-request path to reach, because no e-mail or
 * phone provider is registered.
 *
 * **The caller's IP is read HERE and nowhere below** (`requestIp`), and handed to
 * the enqueue as an argument. A function reached through `runMutation` inherits
 * this call's request metadata, and a scheduled one has none, so the entry point
 * is the only place the read is right by construction. It sits inside the `try`:
 * a platform that cannot answer is a logged line and `null`, like any failure.
 *
 * **`email` is `v.optional(v.any())` deliberately, and it is the one line in this
 * file most likely to be "tidied" into `v.string()`.** Do not. A narrower
 * validator refuses a missing or wrong-typed argument with a distinguishable
 * validation error while a well-formed one returns `null` — the constant shape,
 * defeated at the argument boundary rather than in the handler, by a change that
 * reads like an improvement. The coercion below is where a non-string becomes the
 * empty string and, once decided, takes the `invalid-address` branch like every
 * other unusable input.
 *
 * **The catch logs, and does nothing else.** No address in the line — on a dev
 * deployment it reaches the calling client — and no call: a write from here would
 * be a second, address-keyed write on the request path (see the module header).
 *
 * **The form is the other half of this.** The login form must not carry
 * `noValidate`, and must validate before calling here: with `noValidate`, a
 * pasted `mailto:` link or URL reaches this endpoint as an address. The server
 * check (`authGate.isValidEmail`) is the authority; the client check is what
 * stops a typo becoming a silent nothing.
 */
export const requestSignInCode = publicAction({
  args: {
    /** See the docstring. `v.optional(v.any())` is the enumeration guarantee. */
    email: v.optional(v.any()),
  },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    try {
      const ip = await requestIp(ctx)
      const submitted: unknown = args.email
      const email = normalizeEmail(typeof submitted === 'string' ? submitted : '')
      await ctx.runMutation(internal.signIn.enqueueSignInRequest, { email, ip })
    } catch (err) {
      console.error('[sign-in] request not enqueued', {
        reason: err instanceof ConvexError ? err.data : undefined,
        error: err instanceof Error ? err.message : String(err),
      })
    }
    return null
  },
})

/* ════════════════════════════════════════════════════════════════════════════ */
/*  Behind the scheduler — the decision, the send, and the writes around them   */
/* ════════════════════════════════════════════════════════════════════════════ */

/**
 * DECIDE ONE REQUEST — scheduled by {@link enqueueSignInRequest}, awaited by
 * nobody. The check order, and why it is what it is, is
 * `signInGate.decideSignInRequest`.
 *
 * The request row is read, deleted, decided and — on a send — handed to the
 * deliver in ONE transaction, and a scheduled mutation runs exactly once. So a
 * request is decided at most once, and a send is counted in the `sent` row only
 * in the transaction that schedules it: nothing is counted that was not also
 * handed on.
 *
 * **A missing row means stop, with no write and no schedule.** It is gone because
 * the erase path deleted it (`convex/memberRemoval.ts`) or the prune reached it
 * (`crons.ts` → `pruneSignInRequests`); either way nothing may be written about
 * the address after that. A decision that throws rolls its delete back with
 * everything else, so the row stays for the prune — that failure leaves a failed
 * job in the dashboard and no attempt row.
 *
 * The deliver is handed the id of the `sent` attempt row, never the address.
 */
export const processSignInRequest = systemMutation({
  args: { requestId: v.id('signInRequests') },
  returns: v.null(),
  handler: async (ctx, { requestId }): Promise<null> => {
    const request = await ctx.db.get(requestId)
    if (request === null) return null
    await ctx.db.delete(requestId)

    const decision = await decideSignInRequest(ctx, request.email)
    if (decision.send) {
      await ctx.scheduler.runAfter(0, internal.signIn.deliverSignInCode, {
        sentAttemptId: decision.sentAttemptId,
      })
    }
    return null
  },
})

/**
 * Store the challenge for the address a `sent` attempt row holds, replacing
 * whatever stood there, and return that address with the expiry it wrote.
 *
 * **It writes no challenge unless the row it is handed exists AND is a `sent`
 * row** — a positive check. The id always comes from {@link processSignInRequest},
 * and only on a send, but this is where a wrong id would become a code in
 * somebody's inbox outside the send budget, so it is where the refusal lives. A
 * row that is gone — erased between the decision and the send — returns `null`,
 * and the deliver sends nothing.
 *
 * It takes a HASH and never a code: the plaintext exists only in the deliver
 * action's local scope and in the mail. Returning the expiry rather than
 * recomputing it in the caller is what keeps the mailed deadline and the enforced
 * deadline the same number; returning the address is how the deliver learns where
 * to send without the scheduler ever carrying it.
 */
export const storeSignInChallenge = systemMutation({
  args: { sentAttemptId: v.id('signInAttempts'), codeHash: v.string() },
  returns: v.union(v.null(), v.object({ email: v.string(), expiresAt: v.number() })),
  handler: async (
    ctx,
    { sentAttemptId, codeHash },
  ): Promise<{ email: string; expiresAt: number } | null> => {
    const attempt = await ctx.db.get(sentAttemptId)
    if (attempt !== null && attempt.outcome === 'sent') {
      const expiresAt = await replaceSignInChallenge(ctx, attempt.email, codeHash)
      return { email: attempt.email, expiresAt }
    }
    return null
  },
})

/**
 * A SEND THAT FAILED: record `send-failed` and retire the challenge it wrote, in
 * one transaction, keyed on the `sent` row the send was carried by.
 *
 * Keyed on the id rather than an address because the deliver may not hold one:
 * it learns the address only from {@link storeSignInChallenge}'s reply, and a
 * mint, a hash or a store that throws leaves it with none. The row does, so every
 * one of those failures is still recorded.
 *
 * `codeHash` is `null` when the failure came before the hash existed — then there
 * is no challenge of this send's to retire. The challenge is matched on its hash,
 * never retired by address alone (`signInGate.discardSignInChallenge` says why).
 *
 * A row that is gone, or is not a `sent` row, means stop: nothing is recorded
 * about an address after its erasure, and nothing is filed against a row this
 * send was not carried by.
 */
export const abandonSignInSend = systemMutation({
  args: {
    sentAttemptId: v.id('signInAttempts'),
    codeHash: v.union(v.string(), v.null()),
  },
  returns: v.null(),
  handler: async (ctx, { sentAttemptId, codeHash }): Promise<null> => {
    const attempt = await ctx.db.get(sentAttemptId)
    if (attempt !== null && attempt.outcome === 'sent') {
      await recordSignInAttempt(ctx, attempt.email, 'send-failed')
      if (codeHash !== null) await discardSignInChallenge(ctx, attempt.email, codeHash)
    }
    return null
  },
})

/**
 * MINT THE CODE, STORE ITS HASH, MAIL IT. Scheduled by
 * {@link processSignInRequest} and awaited by nobody, so neither the mail
 * provider's latency nor a delivery failure is observable by whoever asked.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * THE CODE IS MINTED HERE, AND THE ADDRESS IS READ HERE — NEITHER CROSSES THE
 * SCHEDULER.
 *
 * Four constraints meet, and only this shape satisfies all four.
 *
 *   - `signInChallengeCore.generateSignInCode` must run in an ACTION runtime.
 *     Convex's query and mutation runtime is deterministic by design; whether
 *     `crypto.getRandomValues` is seeded there is a question a credential is the
 *     wrong place to answer, because the failure would be silent — the codes
 *     would still look random. The hash is taken beside it, in the same action.
 *     So the mint cannot live in the decision mutation.
 *   - A code must never be passed through `ctx.scheduler`. Scheduler arguments
 *     are PERSISTED, in the `_scheduled_functions` system table, which this app
 *     can neither gate nor prune and whose retention it does not control.
 *     Minting before the hand-off and passing the code along would put a live
 *     credential in a table that outlives the ten-minute challenge by days.
 *   - An address must not be passed through it either, for the same reason: it
 *     would be personal data in the one table the erase path cannot reach. So
 *     this is handed the id of the `sent` attempt row, and
 *     {@link storeSignInChallenge} reads the address back from that row inside
 *     its own transaction. That also puts the send inside erasure's reach: an
 *     erased row stops it before a challenge is written.
 *   - The send must not run inside a function the requester called. On a DEV
 *     deployment Convex forwards a function's log lines to the client that
 *     called it, and the development sender's entire output is a log line
 *     holding the code. A scheduled function has no calling client, so that line
 *     reaches the deployment's log and nobody's browser console. Awaiting
 *     `sendCode` inside {@link requestSignInCode} — the obvious simplification of
 *     this hand-off — would show every requester, in their own console, the code
 *     for any member's address they typed, on every dev deployment with
 *     {@link SIGN_IN_CODE_LOG_ENV_VAR} set: account takeover by typing an address.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * ORDER: hash stored BEFORE the mail leaves. A code that arrives with no row
 * behind it is a person told to type something that cannot work; a row with no
 * mail behind it is a challenge that expires unused. Only the second is
 * recoverable, so it is the one this risks.
 *
 * ANYTHING THROWN HERE — a missing transport, a provider outage, a malformed
 * template, a mint or a store that failed — becomes a `send-failed` attempt row
 * and a log line through {@link abandonSignInSend}, never an error. The challenge
 * it wrote is retired, because nothing was requested from the caller's point of
 * view and nothing should stand.
 *
 * NO ADDRESS IN THE LOG LINE: the address is the sensitive half. A real outage
 * still shows as a global run of these.
 */
export const deliverSignInCode = systemAction({
  args: { sentAttemptId: v.id('signInAttempts') },
  returns: v.null(),
  handler: async (ctx, { sentAttemptId }): Promise<null> => {
    let codeHash: string | null = null
    try {
      const code = generateSignInCode()
      codeHash = await hashSignInCode(code)
      const stored: { email: string; expiresAt: number } | null = await ctx.runMutation(
        internal.signIn.storeSignInChallenge,
        { sentAttemptId, codeHash },
      )
      // The `sent` row is gone — erased since the decision — or was never a send.
      // No challenge was written, so there is nothing to mail or retire.
      if (stored === null) return null
      await sendCode({ email: stored.email, code, expiresAt: stored.expiresAt })
    } catch (err) {
      console.error('[sign-in] the code could not be sent', {
        reason: err instanceof ConvexError ? err.data : undefined,
        error: err instanceof Error ? err.message : String(err),
      })
      try {
        await ctx.runMutation(internal.signIn.abandonSignInSend, { sentAttemptId, codeHash })
      } catch {
        // Best effort. The record is worth having and a surviving challenge
        // expires on its own in minutes with nobody holding its code; a failure
        // here must not replace the one already logged above.
      }
    }
    return null
  },
})
