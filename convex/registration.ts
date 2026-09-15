/**
 * REGISTRATION — the only place a `users` row is ever created.
 *
 * Spec: `docs/specifications/sign-in-identity.md` → *Registration is where
 * `users` is written*. MEMBERSHIP IS CLOSED in this scaffold: a person exists in
 * the app before they can sign in, and the act that makes them exist is an
 * operator's, never anything typed into a login box. Sign-in *finds* a row; it
 * cannot create one.
 *
 * WHICH MAKES THIS MODULE LOAD-BEARING IN A WAY THAT IS EASY TO MISS, because
 * every other Convex Auth app a reader has seen gets the row for free. In this
 * provider shape the library inserts into `users` on NO PATH AT ALL:
 * `ConvexCredentials.authorize` returns a `userId` the APP supplies, and
 * `callbacks.createOrUpdateUser` — the library's own insert site — is not called
 * on a credentials path at all (`@convex-dev/auth` 0.0.94,
 * `dist/server/types.d.ts:144-145`: for credentials providers it runs only when
 * `createAccount` is called, and nothing here calls it). So there is no
 * fallback, no "they get a row when they first sign in", and no second door.
 * Without the function below the backend has a working gate, a working
 * redemption, and no way to create the first person.
 *
 * THE ONE INSERT SITE. `ctx.db.insert('users', …)` appears exactly once in this
 * backend — in {@link registerMember} — and that is an invariant to be pinned by
 * a structural test, not a coincidence to be preserved by review: a second
 * insert elsewhere would be a second answer to "who may become a person of this
 * app", and the second answer is always the one nobody reads. If something needs
 * a `users` row it calls this; if it needs a different shape of row, that is a
 * change to this file.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * WHO CREATES THE FIRST PERSON — the bootstrap case, answered rather than
 * assumed, because it is the question closed membership always runs into: the
 * registry is admin-authorised, and at `t=0` there is no admin to authorise it.
 *
 * THE ANSWER IS THAT THERE IS NO BOOTSTRAP CASE, because registration never
 * depends on an in-app admin in the first place. Every registration — the first
 * and the thousandth — runs on the deployment's own admin credential, through
 * the one function below:
 *
 *     pnpm exec convex run registration:registerMember \
 *       '{"email":"you@example.test","isAdmin":true}'
 *
 * (add `--prod` for production). {@link registerMember} is a `systemMutation`,
 * so the Convex CLI's admin key is the only thing that can reach it — never a
 * browser, never a `ConvexHttpClient`, never a signed-in person however
 * privileged. One door, one authority, and therefore no privileged first-run
 * path that somebody has to remember to disable afterwards.
 *
 * WHY THE DEPLOY KEY IS THE RIGHT AUTHORITY AND NOT A SHORTCUT. Whoever holds
 * it already controls the deployment completely: they can read every row, change
 * the schema, and push code that grants them anything they like. Admitting the
 * first person on that key therefore confers no authority its holder did not
 * already have — it sits strictly ABOVE any in-app admin, which is what makes it
 * a correct root of the trust chain rather than a hole in it. It is also the
 * recovery path: when the last admin is deactivated or erased, this is how the
 * app gets one back, and it keeps working precisely because it never consulted
 * `users` to decide.
 *
 * THREE ALTERNATIVES, AND WHY EACH IS WORSE. Written down because each one is
 * what an implementer reaches for by default, and because the bad ones fail
 * quietly:
 *
 *   1. **"The first person to sign in becomes the admin."** It puts an insert
 *      back on the request path, which is the one invariant this whole design
 *      exists to hold — and it is a race whose prize is the app: anyone who
 *      reaches the deployment between the deploy and the operator's first
 *      sign-in wins it. Under closed membership it is also self-contradictory,
 *      since the sign-in path has no insert to reach.
 *   2. **A bootstrap address in an env var, auto-registered on first boot.** An
 *      allow decision keyed on an environment-provided literal is fail-open by
 *      construction (`code-craft.md` → *Auth and access checks fail closed*): a
 *      typo, an unset variable or a copied `.env` decides who owns the app, and
 *      the failure is silent. It also leaves a standing auto-insert path in the
 *      code forever to serve a one-time act.
 *   3. **A public "claim this deployment while `users` is empty" mutation.** An
 *      unauthenticated write endpoint into `users`, guarded by a condition an
 *      attacker can observe and race. Emptiness is not an authorisation.
 *
 * A FOURTH OPTION IS LEGITIMATE AND SIMPLY NOT THE FIRST ROW'S DOOR: an in-app
 * admin registry screen. A copied project that wants one adds an `adminMutation`
 * builder to `gates.ts` (which ships `memberMutation` / `adminQuery` /
 * `systemMutation`; an admin *write* has no builder yet) and wraps
 * `registerMemberRow` — the file-local function below the CLI lane is built from
 * — in it, in this file. That is a few lines in two files, and the CLI lane
 * stays as the break-glass beneath it. What must not happen is the audience
 * check migrating into a handler: choosing a builder is how a function declares
 * who may call it, and one function with its own private answer is how the
 * vocabulary stops being one vocabulary.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * WHAT THIS MODULE DOES NOT OWN. The erase path — deleting a `users` row and
 * every library row keyed on it, plus the normalised-address walk over
 * `signInAttempts` / `signInChallenges` / `authRateLimits` — is not here; a
 * person has two keys and erasure has to walk both, which is a bigger contract
 * than registration's. Promoting or demoting an admin is not here either; see
 * {@link setMemberActive} for what is, and why.
 */

import { ConvexError, v } from 'convex/values'
import type { Doc, Id } from './_generated/dataModel'
import type { MutationCtx, QueryCtx } from './_generated/server'
import { isValidEmail, normalizeEmail } from './authGate'
import { systemMutation } from './gates'

/**
 * What a registration write throws. Distinct from `gates.GateErrorCode`, which
 * answers a different question — that one is *may this caller be here at all*,
 * these are *what was wrong with the write*.
 *
 * The audience is an operator reading a `convex run` result rather than a
 * browser branching on a code, so these are for legibility rather than for
 * control flow. They are still a closed union with `satisfies` at every throw
 * site, so a typo is a compile error rather than a string nobody ever matches.
 * If a copied project grows a client error registry (T037's `clientErrors`
 * shape), these three move into it rather than becoming a second vocabulary.
 */
export type RegistrationErrorCode = 'invalid_email' | 'email_taken' | 'not_found'

/* -------------------------------------------------------------------------- */
/* One person, one row — the lookup both halves of the contract share          */
/* -------------------------------------------------------------------------- */

/**
 * The result of looking a person up by address: exactly one row, or nothing —
 * and `ambiguous` says which kind of nothing.
 *
 * A bare `Doc<'users'> | null` would collapse "nobody holds this address" into
 * "more than one row holds it", and those two must not be answered the same
 * way. The first is a stranger; the second is a corrupted registry where
 * picking either row signs somebody in as somebody else.
 */
export interface MemberLookup {
  /** The one row holding this address, or `null` when there is not exactly one. */
  user: Doc<'users'> | null
  /** True when more than one row holds it — a state registration exists to prevent. */
  ambiguous: boolean
}

/**
 * THE ADDRESS → PERSON LOOKUP. `.take(2)`, and anything but exactly one row is
 * a refusal.
 *
 * **Every path that resolves an address to a person calls this**: the uniqueness
 * refusal below, and the sign-in gate and redemption paths that have to find the
 * registered person. It is exported from the registration module rather than
 * re-rolled per caller because the *sharing* is the property — a second copy
 * written with `.first()` would silently pick a row instead of refusing, and it
 * would be written by whoever needed a lookup on a day this comment was not
 * open.
 *
 * WHY EXACTLY-ONE-OR-NOTHING, and not "take the first". The spec's reason is the
 * library's, and it survives even though this shape never reaches the callback:
 * `createOrUpdateAccount` re-points an existing `authAccounts.userId` to
 * whatever the account lookup returns (`dist/server/implementation/users.js`),
 * so an ambiguous match moves a live account from one person to another. In this
 * provider shape the more immediate consequence is simpler and just as bad — two
 * rows on one address means a redemption either picks one arbitrarily, signing
 * the code's owner in as whichever row sorted first, or it refuses. It refuses,
 * here, on both sides: this returns `user: null`, and the caller treats that as
 * "no such person".
 *
 * A LOCKED-OUT PERSON IS THE DESIGNED FAILURE MODE, and it is the right one — a
 * pair of rows an operator can see and delete, rather than a session issued
 * against a row nobody chose. {@link registerMember}'s uniqueness refusal is what
 * stops the pair existing at all.
 *
 * **Expects an already-normalised address** — `authGate.normalizeEmail` first,
 * always. A raw string here finds nothing, and finding nothing is exactly what
 * a lookup that skipped the normaliser looks like.
 */
export async function findMemberByEmail(
  ctx: QueryCtx,
  normalizedEmail: string,
): Promise<MemberLookup> {
  if (normalizedEmail === '') return { user: null, ambiguous: false }

  // The library's own index name (`email`, not `by_email`) — see `schema.ts`.
  const rows = await ctx.db
    .query('users')
    .withIndex('email', (q) => q.eq('email', normalizedEmail))
    .take(2)

  if (rows.length === 1) return { user: rows[0], ambiguous: false }
  return { user: null, ambiguous: rows.length > 1 }
}

/* -------------------------------------------------------------------------- */
/* The registration write                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Normalise and validate an address for storage, or throw.
 *
 * **The one normaliser** — `authGate.normalizeEmail`, imported, never
 * re-implemented. The sharing is the security property and not tidiness: the
 * challenge is keyed on the normalised address and the redemption reads it back
 * the same way, so a registration that stored some other form would write a
 * person the sign-in lookup cannot find, and closed membership would admit
 * nobody. That one normaliser serves both the registration write and the
 * redemption read is meant to be *asserted* by a structural test rather than
 * trusted: a private copy of it here would pass every typecheck and break
 * sign-in silently, for exactly the addresses whose casing or spacing differed.
 *
 * REGISTRATION THROWS WHERE THE SIGN-IN PATH IS SILENT, and the asymmetry is
 * deliberate. The unauthenticated request endpoint answers identically on every
 * branch because a differentiated answer tells a stranger whether an address is
 * a member. This function has no such audience — its caller holds the
 * deployment's admin key — so a silent refusal here would buy nothing and cost
 * the operator the only signal they get: an address that was quietly dropped
 * looks exactly like one that was registered, until the person cannot sign in
 * weeks later.
 *
 * IT ALSO NEVER TRUNCATES. `authGate.capStoredEmail` exists for the attempt
 * record, which must write down whatever a stranger typed; a truncated
 * *registration* address is a person who can never sign in, so an over-long
 * address is refused outright (`isValidEmail` caps at
 * `MAX_STORED_EMAIL_LENGTH`).
 */
function registrationEmail(raw: string): string {
  const email = normalizeEmail(raw)
  if (!isValidEmail(email)) {
    throw new ConvexError({ code: 'invalid_email' satisfies RegistrationErrorCode })
  }
  return email
}

/**
 * THE UNIQUENESS RULE: registration refuses an identifier another row holds.
 *
 * The spec states this as a guarantee — *one person, one row* — and gives the
 * reason it is not merely tidiness: the sign-in lookup must resolve to exactly
 * one row, so a second row on one address does not create a duplicate, it
 * creates an address nobody can sign in with, or worse a session minted against
 * whichever row happened to sort first. See {@link findMemberByEmail}.
 *
 * AN AMBIGUOUS LOOKUP IS ALSO "TAKEN". `findMemberByEmail` returns
 * `user: null, ambiguous: true` when a pair already exists, and treating that as
 * free would let registration add a third row to a registry that is already
 * broken. The test is therefore `user !== null || ambiguous`, never `user !==
 * null` alone.
 *
 * WHAT MAKES THIS HOLD UNDER CONCURRENCY, since Convex has no unique
 * constraint and one cannot be added: the read above is an INDEXED RANGE read on
 * `users.email`, and Convex's optimistic concurrency control includes the index
 * ranges a transaction read in its read set — so a second registration of the
 * same address, committing between this read and the insert, invalidates this
 * transaction and it retries against the row that landed. This is the same
 * property `offansk`'s security review leaned on for its own registration writes
 * (its M3). It is worth naming because it is the *only* thing standing in for a
 * unique constraint here: a future "optimisation" that replaces the indexed read
 * with a full-table scan and a filter, or that moves the check into an action
 * before the mutation, removes it silently.
 */
async function assertAddressFree(ctx: QueryCtx, normalizedEmail: string): Promise<void> {
  const { user, ambiguous } = await findMemberByEmail(ctx, normalizedEmail)
  if (user !== null || ambiguous) {
    throw new ConvexError({ code: 'email_taken' satisfies RegistrationErrorCode })
  }
}

/**
 * The registration write itself, as a plain function so an in-app admin lane can
 * be built on it later without duplicating any of it — see the fourth option in
 * the module header. It takes a `MutationCtx` and no principal: authorising the
 * caller is the builder's job, one frame up, and a function that did both would
 * be a second place the audience question gets answered.
 *
 * WHAT IT STAMPS, AND WHAT IT DELIBERATELY DOES NOT:
 *
 *   - `isActive: true` — a literal at the one insert site, not a defaulted
 *     argument. Registering somebody IS the act of admitting them, so a row born
 *     inactive would be a pre-deactivated person, and one insert with two
 *     possible meanings. Staging people ahead of a launch is
 *     {@link setMemberActive} immediately afterwards, which says the same thing
 *     out loud.
 *   - `isAdmin` — a REQUIRED argument with no default in either direction.
 *     `schema.ts` makes the column required for exactly this reason: absent must
 *     not mean admin, and it must not mean "undecided" either, so the operator
 *     states it.
 *   - `emailVerificationTime` — deliberately absent. An operator typing an
 *     address is a vouching, not proof that the person controls the mailbox;
 *     the code round-trip is the only thing that proves that. The column exists
 *     because the library's `users` shape has it, and nothing in this backend
 *     reads it.
 *   - `name` — optional, trimmed, and absent stays absent. An empty string is
 *     not a name, and the set/unset split is a fact about the person.
 */
async function registerMemberRow(
  ctx: MutationCtx,
  args: { email: string; isAdmin: boolean; name?: string },
): Promise<Id<'users'>> {
  const email = registrationEmail(args.email)
  await assertAddressFree(ctx, email)

  const name = args.name?.trim()
  return await ctx.db.insert('users', {
    email,
    ...(name !== undefined && name !== '' ? { name } : {}),
    isActive: true,
    isAdmin: args.isAdmin,
  })
}

/**
 * REGISTER A PERSON. The one authorised `users` insert, and the app's front door
 * for admitting anybody — including the first.
 *
 *     pnpm exec convex run registration:registerMember \
 *       '{"email":"you@example.test","isAdmin":true,"name":"You"}'
 *
 * A `systemMutation`, so the only caller that can reach it is the deployment's
 * own admin key through the Convex CLI or the dashboard — never a browser, never
 * a `ConvexHttpClient`, never a signed-in person. The module header explains why
 * that authority is the right one and what the alternatives cost; read it before
 * adding a second, more convenient door.
 *
 * REFUSALS ARE LOUD AND THERE ARE TWO: `invalid_email` for an address that could
 * not be delivered to, `email_taken` for one another row already holds. Neither
 * is idempotent-on-purpose — re-registering an existing address does NOT quietly
 * return the existing id, because a mistyped re-run that "succeeds" while
 * `isAdmin` and `name` silently fail to land is the failure an operator would
 * never notice. It throws; the operator reads it and decides.
 *
 * Returns the new `users._id`, which the CLI prints — the value a copied
 * project's own tooling keys on.
 */
export const registerMember = systemMutation({
  args: {
    /** As typed. Normalised and shape-checked here, never trusted or truncated. */
    email: v.string(),
    /** Required: the operator states it. The first person registered is `true`. */
    isAdmin: v.boolean(),
    name: v.optional(v.string()),
  },
  returns: v.id('users'),
  handler: async (ctx, args): Promise<Id<'users'>> => registerMemberRow(ctx, args),
})

/* -------------------------------------------------------------------------- */
/* Revocation — the flip half                                                  */
/* -------------------------------------------------------------------------- */

/**
 * ADMIT OR REVOKE. The only writer of `users.isActive`, and therefore the only
 * revocation this backend has.
 *
 *     pnpm exec convex run registration:setMemberActive \
 *       '{"userId":"…","isActive":false}'
 *
 * THE FLIP IS WHAT ACTUALLY REVOKES. Every gate in `gates.ts` re-reads the
 * caller's `users` row on every single call and requires `isActive === true`, so
 * this patch denies the person from their next gated call onward — not up to an
 * hour later when their access token expires. That is the whole reason the row
 * read is there, and it is why this direction of the flip is complete on its
 * own.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * THE SECOND HALF IS OWED, AND IS NOT IN THIS FILE. `gates.ts` re-exports the
 * library's `invalidateSessions` with the ordering contract in its docstring:
 * **flip first, then invalidate.** This is step 1. Step 2 —
 * `invalidateSessions(ctx, { userId })`, which deletes the person's
 * `authSessions` and `authRefreshTokens` rows and so stops their client
 * refreshing itself — takes an **action** ctx and therefore cannot be called
 * from a mutation. Wiring it needs two things this module cannot have yet:
 *
 *   - a function reference (`ctx.scheduler.runAfter(0, internal.<module>.<fn>)`)
 *     — and `convex codegen` cannot run in this repo, so `_generated/api.d.ts`
 *     is stale and any `internal.*` reference fails to typecheck today;
 *   - a system *action* builder, which `gates.ts` does not export (it ships
 *     `memberMutation` / `adminQuery` / `systemMutation`, and names the missing
 *     audiences in its own notes).
 *
 * SO WHAT IS MISSING, EXACTLY, AND WHY FLIP-FIRST MAKES THE GAP SAFE: the gates
 * are already closed, so a deactivated person can do nothing. What survives is
 * their client believing it is signed in — the library's own
 * `auth:isAuthenticated` still answers yes and the session goes on refreshing —
 * against a shell where every gated call throws `not_active`. That is the
 * ordering contract's stated worst case, and it is the one that fails safe. The
 * reverse order fails the other way: sessions die, the flag never lands, and the
 * person simply signs in again against a row that still says they are allowed.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * IDEMPOTENT: a patch to the value the row already holds writes nothing, so a
 * double-run is a no-op rather than a second entry in the row's history.
 *
 * NO LAST-ADMIN GUARD, deliberately. Deactivating the only admin leaves the app
 * with no operator surface — and no lockout, because the same admin key that ran
 * this can run it again with `true`, or register somebody new. A guard here
 * would be a weaker second copy of an authority the CLI already holds
 * unconditionally, and the first thing it would do is block the recovery it was
 * meant to protect.
 *
 * `isAdmin` has its own setter below, for the recovery case rather than as a
 * general role-management surface.
 */
export const setMemberActive = systemMutation({
  args: {
    userId: v.id('users'),
    /** Explicit in both directions — there is no `deactivate` with an implied value. */
    isActive: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const user = await ctx.db.get(args.userId)
    if (user === null) {
      throw new ConvexError({ code: 'not_found' satisfies RegistrationErrorCode })
    }
    if (user.isActive === args.isActive) return null

    await ctx.db.patch(args.userId, { isActive: args.isActive })
    return null
  },
})


/**
 * SET SOMEBODY'S ADMIN FLAG.
 *
 * This exists for one reason: an operator who registers the first person with
 * `isAdmin: false` has otherwise painted themselves into a corner. Re-running
 * `registerMember` refuses with `email_taken` — correctly, because the
 * uniqueness rule is what keeps the redemption lookup unambiguous — so without
 * this function the only remaining route is hand-editing the row in the Convex
 * dashboard, which is exactly the kind of undocumented manual step a scaffold
 * exists to remove.
 *
 * It is NOT an in-app role-management surface. Like every function in this
 * module it is a `systemMutation`, so reaching it requires the deployment's
 * admin key — an authority strictly above any in-app admin, which is why
 * granting `isAdmin` through it confers nothing its holder did not already
 * have. A copied project that wants admins promoting admins from a screen
 * builds that with `adminQuery`/`memberMutation` and its own audit trail; this
 * is the operator's wrench, not that screen.
 *
 * IDEMPOTENT, and with NO last-admin guard, for the same reasons as
 * `setMemberActive` above.
 */
export const setMemberAdmin = systemMutation({
  args: {
    userId: v.id('users'),
    /** Explicit in both directions — there is no `promote` with an implied value. */
    isAdmin: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const user = await ctx.db.get(args.userId)
    if (user === null) {
      throw new ConvexError({ code: 'not_found' satisfies RegistrationErrorCode })
    }
    if (user.isAdmin === args.isAdmin) return null

    await ctx.db.patch(args.userId, { isAdmin: args.isAdmin })
    return null
  },
})
