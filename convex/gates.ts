/**
 * WHO MAY CALL WHAT — the one vocabulary every function in this backend is
 * defined with.
 *
 * Convex has no row-level security and no framework notion of an audience:
 * `query` and `mutation` are reachable from the public internet, and "who may
 * call this" lives wherever the handler remembers to check. This module moves
 * that decision to the DEFINITION SITE. Every other module under `convex/`
 * imports its builder from here, so choosing a builder is how a function
 * declares its audience — and an unguarded function becomes a visible choice
 * rather than a forgotten line.
 *
 * THE NAMES:
 *
 *   - {@link memberMutation} — a signed-in, active person, writing.
 *   - {@link adminQuery} — the operator, reading.
 *   - {@link systemMutation} — no caller at all: crons, prunes, and functions
 *     reached only from other Convex functions.
 *   - {@link systemAction} — the same audience, where an action runtime is
 *     needed: a scheduled send, a call the library only takes from an action.
 *   - {@link publicAction} — THE UNAUTHENTICATED ONE. A real audience with one
 *     member in this backend, not an escape hatch; read its docstring before
 *     adding a second.
 *   - {@link publicQuery} — an unauthenticated READ, with one member: the
 *     build version a stale tab compares itself against. Same discipline.
 *
 * There is no gated QUERY for a member and no gated MUTATION for an admin yet,
 * and that is a gap rather than a decision — `requireMember` and `requireAdmin`
 * are exported, so each is a one-line addition when something needs it. What
 * must not happen is a handler answering the audience question privately
 * instead: one function with its own answer is how a vocabulary stops being one
 * vocabulary.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * THE ONE THING THIS FILE EXISTS FOR, because the obvious implementation is
 * the wrong one and it fails silently:
 *
 *   `getAuthUserId(ctx) !== null` IS NOT A GATE.
 *
 * It answers "did somebody sign in at some point", never "may this person use
 * the app right now" — it does not read `users`, and **nothing downstream
 * re-reads it either**. At `@convex-dev/auth` 0.0.94 the access token lives one
 * hour (`dist/server/implementation/tokens.js:4`) and the session thirty days
 * (`dist/server/implementation/sessions.js:4`), and `refreshSessionImpl`
 * (`dist/server/implementation/mutations/refreshSession.js:8-60`) mints fresh
 * tokens from the **session row alone** — it never consults `users`.
 *
 * So a gate keyed only on the id means deactivating somebody has NO EFFECT AT
 * ALL: their session goes on refreshing itself and every gate goes on passing,
 * indefinitely. Deactivation is the only revocation this backend has, and
 * revocation is the control that has to work on the worst day.
 *
 * Which is why {@link requireMember} loads the caller's `users` row on every
 * single call, and why every gated builder goes through it — so that guarantee
 * cannot be forgotten one function at a time.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * WHAT THAT FORECLOSES, deliberately: a deactivated person's browser still
 * holds a valid token, so the app chrome renders while every gated call throws
 * `not_active`. A copied project is expected to sign them out on that code
 * rather than leave somebody staring at a shell where nothing works.
 *
 * A BUILDER ANSWERS *WHO*, NEVER *WHICH ROW*. Being active is permission to
 * call a member function; it is not permission to touch a particular row.
 * Per-person data needs owner scoping on top of the builder — `ctx.user._id` in
 * the handler, or a named `requireOwn…` helper per relation called from the
 * handler. Never a builder for it: two mechanisms for one question is how the
 * second one gets forgotten.
 */

import { ConvexError, type PropertyValidators, type Validator } from 'convex/values'
import type {
  ArgsArrayForOptionalValidator,
  ArgsArrayToObject,
  DefaultArgsForOptionalValidator,
  RegisteredMutation,
  RegisteredQuery,
  ReturnValueForOptionalValidator,
} from 'convex/server'
import { getAuthUserId } from '@convex-dev/auth/server'
import {
  action,
  internalAction,
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from './_generated/server'
import type { Doc } from './_generated/dataModel'

/* -------------------------------------------------------------------------- */
/* Resolving the caller                                                        */
/* -------------------------------------------------------------------------- */

/** The caller's own `users` row, freshly read on this call. */
export type Principal = Doc<'users'>

/**
 * What a gated function throws. The client branches on `error.data.code`.
 *
 * `not_signed_in` covers two situations on purpose — no identity at all, and an
 * identity naming a `users` row that no longer exists. Both mean "there is
 * nobody here to serve", both want the same client response (sign out and show
 * the login form), and the second is what an erased person's still-valid token
 * produces for the rest of its hour.
 */
export type GateErrorCode = 'not_signed_in' | 'not_active' | 'not_admin'

/**
 * Signed in, and still allowed in. Throws rather than returning `null`: a gated
 * function has no sensible behaviour for "no caller", and a thrown code is what
 * the client branches on.
 *
 * Takes a `QueryCtx`, which a `MutationCtx` satisfies structurally (its writer
 * database extends the reader, its storage writer extends the storage reader),
 * so one implementation serves reads and writes and the two cannot drift.
 */
export async function requireMember(ctx: QueryCtx): Promise<Principal> {
  const userId = await getAuthUserId(ctx)
  if (userId === null) {
    throw new ConvexError({ code: 'not_signed_in' satisfies GateErrorCode })
  }

  // THE ROW IS READ ON EVERY CALL, and this is the only place in the backend
  // where that happens — so if this line is ever "optimised" into a cached
  // principal, a memoised lookup, or a check moved to sign-in, revocation
  // stops working and nothing fails to say so.
  //
  // Why it cannot be checked once at sign-in: the library's own sign-in-time
  // seam (`callbacks.beforeSessionCreation`) runs before the session row is
  // written and never again — the refresh path reuses the existing session and
  // re-enters no callback at all. A token issued to somebody who was active an
  // hour ago is indistinguishable from one issued to somebody who is active
  // now, and `ctx.auth` cannot tell them apart, because the token is stateless
  // and is verified against the JWKS rather than against any row.
  //
  // This read is therefore the whole of revocation's latency: deactivating or
  // erasing somebody takes effect on their NEXT call, not up to an hour later
  // when their access token expires.
  const user = await ctx.db.get(userId)
  if (user === null) {
    throw new ConvexError({ code: 'not_signed_in' satisfies GateErrorCode })
  }

  // A PRESENT, POSITIVE ALLOW-SIGNAL. Not `!== false`, not `!== undefined`:
  // both of those grant access on the *absence* of a deny signal, which is
  // what a half-written row, a future migration, or a widened schema produces.
  // `users.isActive` is a required `v.boolean()` in `schema.ts` precisely so
  // that this can be `=== true` and every inserter is forced to decide.
  if (user.isActive !== true) {
    throw new ConvexError({ code: 'not_active' satisfies GateErrorCode })
  }

  return user
}

/**
 * Signed in, allowed in, and the operator.
 *
 * `=== true` for the same reason as `isActive`, in the other direction: absent
 * must not mean admin, and it must not mean "undecided" either.
 */
export async function requireAdmin(ctx: QueryCtx): Promise<Principal> {
  const user = await requireMember(ctx)
  if (user.isAdmin !== true) {
    throw new ConvexError({ code: 'not_admin' satisfies GateErrorCode })
  }
  return user
}

/* -------------------------------------------------------------------------- */
/* The gated contexts                                                          */
/* -------------------------------------------------------------------------- */

/*
 * A gated builder hands its handler the row it just read, so the handler never
 * loads it a second time and never has to decide whether to. A handler that
 * reads `ctx.user` under a builder that does not supply it is a type error, so
 * downgrading a function from `memberMutation` to `mutation` cannot pass review
 * silently — it stops compiling.
 */

/** The context a {@link memberMutation} handler receives. */
export type MemberMutationCtx = MutationCtx & { user: Principal }

/** The context an {@link adminQuery} handler receives. */
export type AdminQueryCtx = QueryCtx & { user: Principal }

/* -------------------------------------------------------------------------- */
/* The builders                                                                */
/* -------------------------------------------------------------------------- */

/*
 * HOW THESE ARE BUILT — hand-rolled, and why.
 *
 * The usual way to write a custom function builder is
 * `convex-helpers/server/customFunctions` (`customQuery` + `customCtx`). THAT
 * PACKAGE IS NOT A DEPENDENCY OF THIS SCAFFOLD and adding one is the user's
 * call, so the two builder types below restate the shape of Convex's own
 * `QueryBuilder` / `MutationBuilder` — using Convex's own exported helper types,
 * so they cannot drift from the real signature without a compile error — and
 * differ from them in exactly one place: the `ctx` the handler is given.
 *
 * A copied project that does take the `convex-helpers` dependency can replace
 * the two type aliases and the two `const`s below with `customMutation(mutation,
 * customCtx(...))` and `customQuery(query, customCtx(...))` and change nothing
 * else — the exported names, contexts and behaviour are identical.
 *
 * TWO DELIBERATE SIMPLIFICATIONS against the raw builder:
 *
 *   - Only the `{ args?, returns?, handler }` object form is accepted. The raw
 *     builders also take a bare function; a gated function should be declaring
 *     its argument validator anyway, so nothing is lost.
 *   - `args` stays OPTIONAL, mirroring the raw builder rather than being
 *     stricter than it. An args validator belongs on every one of these, but
 *     the builder's job is the audience gate, and a builder that also refuses
 *     to compile without an unrelated thing is a builder people route around —
 *     and routing around it is the failure that matters.
 *
 * The implementations take `definition: any` and return `any` on purpose: the
 * exported TYPE is the contract and is exact, while the body forwards a
 * definition object whose generics were bound at the call site and cannot be
 * named again here. Nothing is weakened for a CALLER — every `memberMutation({…})`
 * is checked against the type alias above, including its `ctx.user`. Spread
 * rather than field-by-field, so an option the raw builder gains later is
 * carried through without this file having to be edited.
 */

type GatedMutationBuilder<Ctx> = <
  ArgsValidator extends PropertyValidators | Validator<any, 'required', any> | void,
  ReturnsValidator extends PropertyValidators | Validator<any, 'required', any> | void,
  ReturnValue extends ReturnValueForOptionalValidator<ReturnsValidator> = any,
  OneOrZeroArgs extends
    ArgsArrayForOptionalValidator<ArgsValidator> = DefaultArgsForOptionalValidator<ArgsValidator>,
>(definition: {
  args?: ArgsValidator
  returns?: ReturnsValidator
  handler: (ctx: Ctx, ...args: OneOrZeroArgs) => ReturnValue
}) => RegisteredMutation<'public', ArgsArrayToObject<OneOrZeroArgs>, ReturnValue>

type GatedQueryBuilder<Ctx> = <
  ArgsValidator extends PropertyValidators | Validator<any, 'required', any> | void,
  ReturnsValidator extends PropertyValidators | Validator<any, 'required', any> | void,
  ReturnValue extends ReturnValueForOptionalValidator<ReturnsValidator> = any,
  OneOrZeroArgs extends
    ArgsArrayForOptionalValidator<ArgsValidator> = DefaultArgsForOptionalValidator<ArgsValidator>,
>(definition: {
  args?: ArgsValidator
  returns?: ReturnsValidator
  handler: (ctx: Ctx, ...args: OneOrZeroArgs) => ReturnValue
}) => RegisteredQuery<'public', ArgsArrayToObject<OneOrZeroArgs>, ReturnValue>

/**
 * A SIGNED-IN, ACTIVE PERSON, WRITING. The write gate — every mutation a
 * browser may call is one of these, or it is deliberately something else.
 *
 * The caller's `users` row is re-read on this call and handed to the handler as
 * `ctx.user`, so what the handler acts on is current rather than whatever was
 * true when the token was minted.
 */
export const memberMutation: GatedMutationBuilder<MemberMutationCtx> = (
  definition: any,
): any =>
  mutation({
    ...definition,
    handler: async (ctx: MutationCtx, ...args: any[]) =>
      definition.handler({ ...ctx, user: await requireMember(ctx) }, ...args),
  })

/**
 * THE OPERATOR, READING. The read gate.
 *
 * Public visibility is correct: an admin calls this from a browser like anybody
 * else, and the audience is enforced by {@link requireAdmin}, not by hiding the
 * function. `isAdmin` is checked *after* `isActive`, so a deactivated admin is
 * refused as `not_active` — losing the account loses the operator surface with
 * it, rather than leaving a second door with its own answer.
 *
 * Anything that exposes one person's data to another goes through this builder.
 * `signInAttempts` in particular — an address a stranger typed into a public
 * login box is personal data about somebody who may have no relationship with
 * this app at all. And no query built with ANY builder may return a
 * `signInChallenges` row: the stored hash is equivalent to the code
 * (`signInChallengeCore.ts`), so handing over the row hands over the code.
 */
export const adminQuery: GatedQueryBuilder<AdminQueryCtx> = (
  definition: any,
): any =>
  query({
    ...definition,
    handler: async (ctx: QueryCtx, ...args: any[]) =>
      definition.handler({ ...ctx, user: await requireAdmin(ctx) }, ...args),
  })

/**
 * NO CALLER AT ALL — reachable from another Convex function, from a cron, and
 * from the CLI; from no client, ever. Crons, prunes, the registration write,
 * and the redemption mutation are all these.
 *
 * There is no principal to inject, because the caller is the deployment. A
 * `systemMutation` must therefore never be the place an authorization decision
 * is made: it is the hands, and one of the gated builders above is the gate.
 *
 * It is a plain alias of `internalMutation` rather than a wrapper, because a
 * wrapper here would add a call frame and check nothing. What it buys over
 * importing `internalMutation` directly is the name: `systemMutation` at a
 * definition site says "this audience was chosen", where `internalMutation`
 * says only "this is not public". Keeping every builder import pointed at this
 * file is what lets a structural test read the import sites and assert that no
 * module under `convex/` reaches for a raw builder.
 */
export const systemMutation = internalMutation

/**
 * THE SAME AUDIENCE AS {@link systemMutation}, IN AN ACTION RUNTIME — no caller
 * at all; reachable from another Convex function, from a cron, and from the CLI.
 *
 * It exists because three things this backend does are action-only and none of
 * them has a client: minting a code (`crypto.getRandomValues` and
 * `crypto.subtle` are action-side), sending mail, and calling the library's
 * `invalidateSessions`, which takes an action ctx and so cannot be reached from
 * the mutation that flips the flag beside it.
 *
 * A plain alias of `internalAction`, for the reason {@link systemMutation} is a
 * plain alias: a wrapper would add a call frame and check nothing. What the name
 * buys is that "this audience was chosen" is visible at the definition site, and
 * that every builder import in this backend points at this file — which is what
 * lets a structural test read the import sites and assert that no module reaches
 * for a raw builder.
 *
 * **An action has no `ctx.db`, so it cannot be the place an authorization
 * decision is made** — it cannot even load the `users` row to make one. Like
 * `systemMutation` it is the hands, never the gate.
 */
export const systemAction = internalAction

/**
 * UNAUTHENTICATED, ON PURPOSE. Anybody on the internet may call one of these,
 * and that is the audience rather than a hole in it.
 *
 * **There is exactly one in this backend** — `signIn.requestSignInCode`, the
 * sign-in code request — and there is meant to stay exactly one. A second is not
 * forbidden, but it is a security decision with a written argument, not a
 * convenience: an unauthenticated endpoint is reachable by everyone forever, it
 * cannot be walked back once a client depends on it, and every property the
 * request path spends effort on (constant shape, constant latency, a send budget,
 * a deployment ceiling, a per-IP ceiling, an attempt record) is a property
 * somebody had to build because of this one.
 *
 * **It is not the escape hatch for "this function does not fit a gate".** A
 * function that cannot say who may call it is not ready to be defined. If the
 * caller is a signed-in person, it is {@link memberMutation}; if it is the
 * deployment, {@link systemMutation} or {@link systemAction}; if it is a
 * webhook, it carries a shared secret and is an `httpAction` rather than this.
 *
 * A plain alias of `action`, again for {@link systemMutation}'s reason. Two
 * things a copied project must do with it, both easy to miss:
 *
 *   - **Allowlist it wherever the project pins its unauthenticated set**, and
 *     make the pin match the ACTION builder — a pin written against query and
 *     mutation builders alone silently exempts every action, which is precisely
 *     where this one is.
 *   - **Do not add a `publicMutation` beside it.** The absence of that name is
 *     the statement: this backend has no unauthenticated write, and a function
 *     that needs one is a webhook — an `httpAction` carrying a shared secret.
 */
export const publicAction = action

/**
 * AN UNAUTHENTICATED READ, ON PURPOSE — the same audience as
 * {@link publicAction}, for a query.
 *
 * **There is exactly one:** `release.getCurrentVersion`. It has to be public
 * because a tab that crashed before anybody signed in still needs to learn a
 * newer build exists and offer the reload out of it, and it is safe to be public
 * because a version string and a commit hash are not personal data and are
 * already visible in the served bundle.
 *
 * That pair of conditions is the bar for a second one: it must be needed by a
 * caller who cannot sign in, and it must return nothing about any person. A read
 * that fails either condition is an {@link adminQuery} or a member query.
 * A plain alias of `query`, for {@link systemMutation}'s reason.
 */
export const publicQuery = query

/* -------------------------------------------------------------------------- */
/* Revocation — where deactivation belongs                                     */
/* -------------------------------------------------------------------------- */

/**
 * THE LIBRARY'S SESSION KILL, re-exported so that revocation has one import
 * site and this file can state the contract around it.
 *
 * `invalidateSessions(ctx, { userId, except? })` deletes the person's
 * `authSessions` and `authRefreshTokens` rows, which stops any further token
 * being minted for them. It does **not** revoke an access token already issued:
 * that token is stateless and is verified against the JWKS, not against a row,
 * so it keeps producing a valid identity for the rest of its hour. Closing that
 * hour is {@link requireMember}'s row read, not this call. Both halves are
 * needed and neither replaces the other:
 *
 *   - the row read denies every gated call from the next call onward;
 *   - this stops the refresh loop, so the person's client is actually signed
 *     out instead of holding a live session against a shell where nothing
 *     works — and it closes the surfaces a gate does not cover, such as the
 *     library's own `auth:isAuthenticated`.
 *
 * IT TAKES AN **ACTION** CTX (`GenericActionCtx`, verified at
 * `@convex-dev/auth/dist/server/implementation/index.d.ts:345-348`), so it
 * cannot be called from the mutation that flips the flag. Deactivation is
 * therefore two steps, and THE ORDER IS LOAD-BEARING:
 *
 *   1. a mutation patches `isActive: false` — this is what actually revokes,
 *      because every gate re-reads the row;
 *   2. an action calls this — from `ctx.scheduler.runAfter(0, …)` on that
 *      mutation, or from an action that runs the mutation first.
 *
 * Flip first. If step 2 fails, the gates are already closed and the worst case
 * is a session that survives until it is next used. The reverse order fails the
 * other way: sessions die, the flag never lands, and the person simply signs in
 * again against a row that still says they are allowed.
 *
 * BOTH STEPS EXIST AS ONE CALL: `memberRemoval.revokeMemberAccess` is a
 * {@link systemAction} that runs `registration.setMemberActive(false)` and then
 * this, in that order — so the contract above is enforced by the code rather
 * than by whoever reads this docstring next. `registration.setMemberActive` is
 * still callable alone; what it leaves undone is step 2, and it says so.
 *
 * ERASURE DOES NOT CALL THIS, and the reason is worth stating so its absence
 * does not read as an omission. Deleting the `users` row makes
 * {@link requireMember} throw `not_signed_in`, but it does not delete the
 * session rows — those are keyed on `users._id` and, once the row is gone, are
 * reachable only through their index, so erase has to walk them deliberately or
 * they are orphaned. It walks them **in its own mutation**
 * (`memberRemoval.eraseMember`), which is the same work this function does, in
 * the transaction that is already open and that must be atomic anyway. An action
 * hop would buy nothing and would split an erasure across two transactions.
 */
export { invalidateSessions } from '@convex-dev/auth/server'
