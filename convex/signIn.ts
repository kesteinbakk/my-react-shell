/**
 * THE PUBLIC REQUEST PATH — the one unauthenticated endpoint this backend has,
 * the send seam behind it, and the scheduled action that mints and mails a code.
 *
 * Spec: `docs/specifications/sign-in-identity.md`. The decision itself is in
 * `convex/signInGate.ts`; this module is the plumbing around it — the Convex
 * function definitions, the constant boundary, and the one seam a copied project
 * has to fill.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * CONSTANT SHAPE. {@link requestSignInCode} returns `null` for a registered,
 * unregistered, deactivated, throttled or mistyped address alike — identically in
 * value and in never throwing. Everything behind the boundary that fails becomes
 * a `send-failed` attempt ROW rather than an error RESPONSE.
 *
 * Two conditions make that true rather than merely intended, and both are easy to
 * break by accident:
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
 *      statement that can fail is inside the `try`; the `catch` does only
 *      best-effort work wrapped in its own `try`; the pad cannot throw by
 *      construction; and the handler's last statement is `return null`.
 *
 * CONSTANT LATENCY, AND THE MECHANISM IT IS BOUGHT WITH — the single most misread
 * property in this whole contract, so the code names the mechanism it uses.
 *
 * Equalising the branches is NOT achievable: each refusal below does strictly
 * less work than the next and the success branch does strictly more than all of
 * them, so an attacker calibrates on a known-registered address and reads the
 * membership roll of a closed app off the clock, unauthenticated and for free.
 * The mechanism here is **padding to a fixed floor**: the entry instant is taken
 * before any work and {@link padToRequestFloor} sleeps the remainder of
 * {@link SIGN_IN_REQUEST_FLOOR_MS} on the way out, on every path including the
 * one that caught.
 *
 * **Why padding and not the other two options.** The alternative that gives
 * genuinely equal work — always write a challenge row and always hand off to the
 * scheduler, moving the send decision behind it — turns `signInChallenges` into a
 * stranger-growable table holding addresses nobody registered: new personal data,
 * with its own retention, created by anyone who can type. That trade needs
 * ratifying, not inheriting. Padding adds no storage and no personal data. The
 * third option, documenting the leak and dropping the claim, is what this falls
 * back to if the floor is ever removed.
 *
 * **The precondition, verified rather than assumed.** Padding needs a timer, and
 * a timer is not free in Convex: `setTimeout` is implemented in the shared UDF
 * runtime on top of an async `sleep` op that lives in the **action** environment
 * of the isolate (`crates/isolate/src/environment/action/task_executor.rs` in
 * `convex-backend` handles `AsyncOpRequest::Sleep`). Queries and mutations are the
 * deterministic environment and have no such op — which is a second, independent
 * reason the pad lives in the action and not in the decision mutation.
 *
 * **The residual leak, stated so nobody reads the floor as a guarantee.** Padding
 * equalises the branches only while every branch finishes INSIDE the floor. A
 * branch that overruns is measured at its own length, and the branch most likely
 * to overrun is `sent` — the one doing the most work and the one worth hiding. So
 * the floor is set far above the slowest expected branch, it may never be lowered
 * toward it, and a deployment whose p99 request time approaches it has lost this
 * property and needs the floor raised. A global slowdown is not hidden by it at
 * all, and does not need to be: it moves every branch together.
 *
 * PER-IP LIMITING IS DELIBERATELY ABSENT, not forgotten. A Convex action ctx
 * carries no client IP — only an `httpAction` does — so building one means moving
 * this endpoint onto the HTTP router, which changes the login surface's shape.
 * Convex's own guidance rejects IP as the key a budget is kept on, because real
 * users share virtual IPs; it is a coarse backstop at best. The per-address budget
 * and the deployment ceiling in `signInGate.ts` are NOT that limit and do not
 * stand in for it. Recorded as dropped, with its reasoning, rather than dropped
 * silently — and with its cost, which the floor multiplies and which is written
 * beside {@link SIGN_IN_REQUEST_FLOOR_MS}.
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
import { signInOutcome } from './schema'
import { generateSignInCode, hashSignInCode } from './signInChallengeCore'
import {
  decideSignInRequest,
  discardSignInChallenge,
  recordSignInAttempt,
  replaceSignInChallenge,
} from './signInGate'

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
  /** The normalised address, as `authGate.normalizeEmail` produced it. */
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
 * `send-failed` attempt row, and the caller — who was answered `null` a second
 * ago by an action that never awaited this — cannot tell.
 */
export type SendSignInCode = (mail: SignInCodeMail) => Promise<void>

/**
 * The environment variable that selects the development logger, and the ONLY
 * thing that can select it.
 *
 * A POSITIVE ALLOW-SIGNAL COMPARED TO A LITERAL — `=== 'true'` — the shape a
 * dev-only sign-in path is gated with (`code-craft.md` → *Auth and access checks
 * fail closed*): selected by exactly this comparison, and absent for every other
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
/*  The decision, and the writes behind the boundary                            */
/* ════════════════════════════════════════════════════════════════════════════ */

/**
 * The whole request decision in one transaction — see
 * `signInGate.decideSignInRequest` for the check order and why it is what it is.
 *
 * Returning `{ send }` rather than a reason is the point: the action above has
 * nothing to leak even if a later reader wanted it to.
 */
export const openSignInAttempt = systemMutation({
  args: { email: v.string() },
  returns: v.object({ send: v.boolean() }),
  handler: async (ctx, { email }): Promise<{ send: boolean }> =>
    decideSignInRequest(ctx, email),
})

/**
 * Write one attempt row from an action — `send-failed`, the one outcome only an
 * action discovers. The decision mutation and `otpRedeem.consumeSignInChallenge`
 * write their rows inside their own transactions, not through this.
 */
export const recordAttempt = systemMutation({
  args: { email: v.string(), outcome: signInOutcome },
  returns: v.null(),
  handler: async (ctx, { email, outcome }): Promise<null> => {
    await recordSignInAttempt(ctx, email, outcome)
    return null
  },
})

/**
 * Store the challenge for an address, replacing whatever stood there, and return
 * the expiry it wrote.
 *
 * It takes a HASH and never a code: the plaintext exists only in the deliver
 * action's local scope and in the mail. Returning the expiry rather than
 * recomputing it in the caller is what keeps the mailed deadline and the enforced
 * deadline the same number.
 */
export const storeSignInChallenge = systemMutation({
  args: { email: v.string(), codeHash: v.string() },
  returns: v.number(),
  handler: async (ctx, { email, codeHash }): Promise<number> =>
    replaceSignInChallenge(ctx, email, codeHash),
})

/** Retire a challenge whose code was never delivered. Matched on the hash — see
 *  `signInGate.discardSignInChallenge` for why address alone would be wrong. */
export const dropSignInChallenge = systemMutation({
  args: { email: v.string(), codeHash: v.string() },
  returns: v.null(),
  handler: async (ctx, { email, codeHash }): Promise<null> => {
    await discardSignInChallenge(ctx, email, codeHash)
    return null
  },
})

/* ════════════════════════════════════════════════════════════════════════════ */
/*  The send — scheduled, never awaited by the request                          */
/* ════════════════════════════════════════════════════════════════════════════ */

/**
 * MINT THE CODE, STORE ITS HASH, MAIL IT. Scheduled by
 * {@link requestSignInCode} and never awaited by it, so neither the mail
 * provider's latency nor a delivery failure is observable in the response.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * THE CODE IS MINTED HERE, NOT IN THE REQUEST ACTION, AND THAT IS THE POINT OF
 * THIS FUNCTION EXISTING AT ALL.
 *
 * Three constraints meet, and only this shape satisfies all three.
 *
 *   - `signInChallengeCore.generateSignInCode` must run in an ACTION runtime.
 *     Convex's query and mutation runtime is deterministic by design; whether
 *     `crypto.getRandomValues` is seeded there is a question a credential is the
 *     wrong place to answer, because the failure would be silent — the codes
 *     would still look random. The hash is taken beside it, in the same action.
 *     So the mint cannot live in the decision mutation.
 *   - A code must never be passed through `ctx.scheduler`. Scheduler arguments
 *     are PERSISTED, in the `_scheduled_functions` system table, which this app
 *     neither gates nor prunes and whose retention it does not control. Minting
 *     in the request action and handing the code to a scheduled one would put a
 *     live credential in a table that outlives the ten-minute challenge by days.
 *   - The send must not run inside a function the requester called. On a DEV
 *     deployment Convex forwards a function's log lines to the client that
 *     called it, and the development sender's entire output is a log line
 *     holding the code. A scheduled function has no calling client, so that line
 *     reaches the deployment's log and nobody's browser console. Awaiting
 *     `sendCode` inside {@link requestSignInCode} — the obvious simplification of
 *     this hand-off — would show every requester, in their own console, the code
 *     for any member's address they typed, on every dev deployment with
 *     {@link SIGN_IN_CODE_LOG_ENV_VAR} set: account takeover by typing an address.
 *
 * Minting and sending inside the scheduled action satisfies all three: it is an
 * action runtime, the code never crosses a scheduler boundary, and no client is
 * listening to its logs. The address does cross — that is
 * unavoidable for any hand-off, it is already stored with a declared retention in
 * two app tables, and `convex/memberRemoval.ts` names it as the one location its
 * erase path cannot reach.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * ORDER: hash stored BEFORE the mail leaves. A code that arrives with no row
 * behind it is a person told to type something that cannot work; a row with no
 * mail behind it is a challenge that expires unused. Only the second is
 * recoverable, so it is the one this risks.
 *
 * ANYTHING THROWN HERE — a missing transport, a provider outage, a malformed
 * template — becomes a `send-failed` attempt row and a log line, never an error
 * response. The challenge it wrote is retired, because nothing was requested from
 * the caller's point of view and nothing should stand.
 *
 * NO ADDRESS IN THE LOG LINE: the address is the sensitive half. A real outage
 * still shows as a global run of these.
 */
export const deliverSignInCode = systemAction({
  args: { email: v.string() },
  returns: v.null(),
  handler: async (ctx, { email }): Promise<null> => {
    let codeHash: string | null = null
    try {
      const code = generateSignInCode()
      codeHash = await hashSignInCode(code)
      const expiresAt: number = await ctx.runMutation(internal.signIn.storeSignInChallenge, {
        email,
        codeHash,
      })
      await sendCode({ email, code, expiresAt })
    } catch (err) {
      console.error('[sign-in] the code could not be sent', {
        reason: err instanceof ConvexError ? err.data : undefined,
        error: err instanceof Error ? err.message : String(err),
      })
      try {
        await ctx.runMutation(internal.signIn.recordAttempt, { email, outcome: 'send-failed' })
      } catch {
        // Best effort. The record is worth having; nothing downstream depends on
        // it, and a failure here must not replace the one already logged above.
      }
      if (codeHash !== null) {
        try {
          await ctx.runMutation(internal.signIn.dropSignInChallenge, { email, codeHash })
        } catch {
          // Likewise. A surviving challenge expires on its own in minutes and
          // nobody holds its code.
        }
      }
    }
    return null
  },
})

/* ════════════════════════════════════════════════════════════════════════════ */
/*  The public endpoint                                                         */
/* ════════════════════════════════════════════════════════════════════════════ */

/**
 * The fixed floor every request is padded out to. See the module header for the
 * mechanism, the verified precondition and the residual leak.
 *
 * One second. It has to sit far above the slowest branch — normalise, one indexed
 * `users` read, three indexed `signInAttempts` reads, one attempt write, one
 * scheduler hand-off — not just above it, because the property survives only while
 * every branch finishes inside it. It may be RAISED, at the price below growing
 * with it; lowering it toward measured request time gives the enumeration oracle
 * back, quietly.
 *
 * The cost to a person is small: whoever asks for a sign-in code waits a second
 * before a screen that then waits for an e-mail.
 *
 * **THE COST TO THE DEPLOYMENT IS NOT SMALL.** Every call to
 * {@link requestSignInCode} — and anyone can make one — holds one of the
 * deployment's concurrent-action permits for the whole floor, sleep included.
 * Convex caps concurrent actions per deployment (64 on Free and Starter, 512 on
 * Pro), and HTTP actions draw on the same pool. So a few dozen concurrent
 * requests from one script keep the pool full, and while they do every other
 * action waits for a permit and is then refused — sign-in AND session refresh
 * among them, because `auth:signIn` is itself an action and a client refreshes
 * its token through it. Members drop out as their one-hour access tokens expire.
 * An unpadded request would release its permit in a small fraction of this
 * second, so the floor makes that starvation 10–20× cheaper than it would be
 * without it.
 *
 * **The remedy for a project expecting hostile traffic is a per-IP front end** —
 * an `httpAction` in `convex/http.ts`, or Convex's rate-limiter component — that
 * refuses a flood before it reaches this action. **Lowering the floor is not a
 * remedy**: it gives the timing oracle back.
 */
export const SIGN_IN_REQUEST_FLOOR_MS = 1_000

/**
 * Sleep out the remainder of {@link SIGN_IN_REQUEST_FLOOR_MS}.
 *
 * **Cannot throw, by construction.** A rejection here would escape the constant
 * boundary and become the one response shape that tells a caller something, so
 * the timer call is wrapped: if `setTimeout` is ever absent from the runtime this
 * resolves immediately, losing constant LATENCY (the weaker of the two
 * properties, and the one that is conditional on the membership model) rather
 * than constant SHAPE (which holds in both models and protects the budget probe
 * and the suppression oracle as well as membership).
 */
async function padToRequestFloor(startedAt: number): Promise<void> {
  const remaining = SIGN_IN_REQUEST_FLOOR_MS - (Date.now() - startedAt)
  if (remaining <= 0) return
  await new Promise<void>((resolve) => {
    try {
      setTimeout(resolve, remaining)
    } catch {
      resolve()
    }
  })
}

/**
 * ASK FOR A SIGN-IN CODE. The one unauthenticated, public endpoint in this
 * backend — allowlist it as such wherever a copied project pins its
 * unauthenticated set, and note that the pin must match the ACTION builder and
 * not only query and mutation builders.
 *
 * Returns `null` for a registered, unregistered, deactivated, throttled or
 * mistyped address alike. There is no enumeration oracle here, and there is none
 * on the direct path either: `auth:signIn` has no code-request path to reach,
 * because no e-mail or phone provider is registered.
 *
 * **`email` is `v.optional(v.any())` deliberately, and it is the one line in this
 * file most likely to be "tidied" into `v.string()`.** Do not. A narrower
 * validator refuses a missing or wrong-typed argument with a distinguishable
 * validation error while a well-formed one returns `null` — the constant shape,
 * defeated at the argument boundary rather than in the handler, by a change that
 * reads like an improvement. The coercion below is where a non-string becomes the
 * empty string and takes the `invalid-address` branch like every other unusable
 * input.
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
    // Taken before any work, so the pad measures the whole handler.
    const startedAt = Date.now()

    // Hoisted out of the `try` so the `catch` can still file the attempt against
    // the address that was typed.
    let email = ''

    try {
      const submitted: unknown = args.email
      email = normalizeEmail(typeof submitted === 'string' ? submitted : '')

      const decision: { send: boolean } = await ctx.runMutation(
        internal.signIn.openSignInAttempt,
        { email },
      )

      if (decision.send) {
        await ctx.scheduler.runAfter(0, internal.signIn.deliverSignInCode, { email })
      }
    } catch (err) {
      console.error('[sign-in] request refused behind the constant boundary', {
        reason: err instanceof ConvexError ? err.data : undefined,
        error: err instanceof Error ? err.message : String(err),
      })
      try {
        await ctx.runMutation(internal.signIn.recordAttempt, { email, outcome: 'send-failed' })
      } catch {
        // The RECORD is best effort. The RESPONSE is not: a caller must never be
        // able to tell this branch from any other, so nothing may escape here.
      }
    }

    await padToRequestFloor(startedAt)
    return null
  },
})
