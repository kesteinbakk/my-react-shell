# Phase 3 — registration

**Status:** done — not verified in this repo (`pnpm typecheck` is the task owner's to run).

**Files:** `convex/registration.ts` (new). Nothing else was touched — not `schema.ts`, not
`authGate.ts`, not `signInChallengeCore.ts`, not `gates.ts`, and nothing under `src/`.

**Not in this phase:** the erase path and `crons.ts` (Phase 5b), the redemption lookup's
call site (Phase 4), and any admin UI — the Plan says backend only and this is backend
only.

---

## What shipped

| Export | Kind | What it is |
|---|---|---|
| `registerMember` | `systemMutation` | **the one `users` insert** — normalise, refuse a taken address, write the row |
| `setMemberActive` | `systemMutation` | the only writer of `users.isActive`; the flip half of revocation |
| `findMemberByEmail` | `(ctx: QueryCtx, normalizedEmail) => Promise<MemberLookup>` | the address → person lookup: `.take(2)`, exactly one row or nothing |
| `MemberLookup` | type | `{ user: Doc<'users'> \| null; ambiguous: boolean }` |
| `RegistrationErrorCode` | type | `'invalid_email' \| 'email_taken' \| 'not_found'` |

File-local, deliberately: `registrationEmail` (normalise + validate or throw),
`assertAddressFree` (the uniqueness refusal), `registerMemberRow` (the write itself, taking
a `MutationCtx` and no principal, so an in-app admin lane can be built on it without
duplicating any of it).

`ctx.db.insert('users', …)` appears **once** in this backend, in `registerMemberRow`.

---

## Why this phase exists at all

The design review's M1: under closed membership the `users` row is created by registration,
and in this provider shape **the library creates it on no path whatsoever** — `authorize`
returns a `userId` the app supplies, and `callbacks.createOrUpdateUser` (the library's own
insert site) is never invoked on a credentials path at all (`dist/server/types.d.ts:144-145`
— for credentials providers it runs only when `createAccount` is called, and nothing here
calls it). There is no "they get a row when they first sign in" fallback to rely on. Without
this module the scaffold ships a working gate, a working redemption, and no way to create
the first person.

That is also the thing a copier will get wrong from prior experience rather than from
carelessness: every other Convex Auth app they have seen gets the row for free. The module
header says so in the first paragraph.

---

## The bootstrap answer

**There is no bootstrap case, because registration never depends on an in-app admin.**

Every registration — the first and the thousandth — runs on the deployment's own admin
credential, through the one function:

```
pnpm exec convex run registration:registerMember \
  '{"email":"you@example.test","isAdmin":true}'
```

(`--prod` for production). `registerMember` is a `systemMutation`, so the CLI's admin key is
the only thing that can reach it: never a browser, never a `ConvexHttpClient`, never a
signed-in person however privileged. One door, one authority, and therefore **no privileged
first-run path anybody has to remember to disable afterwards** — which is the class of
defect the alternatives all belong to.

**Why the deploy key is the right authority and not a shortcut.** Whoever holds it already
controls the deployment completely: they can read every row, change the schema, and push
code granting themselves anything. Admitting the first person on that key confers no
authority its holder did not already have — it sits strictly *above* any in-app admin, which
is what makes it a correct root of the trust chain rather than a hole in it. It is also the
recovery path when the last admin is deactivated or erased, and it keeps working precisely
because it never consulted `users` to decide.

**The three alternatives, each written into the module header with its failure mode**,
because each is what somebody reaches for by default and the bad ones fail quietly:

1. **"The first person to sign in becomes the admin."** Puts an insert back on the request
   path — the one invariant the whole design exists to hold — and makes ownership of the app
   a race anybody who reaches the deployment before the operator can win. Under closed
   membership it is also self-contradictory: the sign-in path has no insert to reach.
2. **A bootstrap address in an env var, auto-registered on first boot.** An allow decision
   keyed on an environment-provided literal is fail-open by construction
   (`code-craft.md` → *Auth and access checks fail closed*): a typo, an unset variable or a
   copied `.env` decides who owns the app, silently. It also leaves a standing auto-insert
   path in the code forever to serve a one-time act. (It would also need an env change,
   which the task has already decided against.)
3. **A public "claim this deployment while `users` is empty" mutation.** An unauthenticated
   write endpoint into `users`, guarded by a condition an attacker can observe and race.
   Emptiness is not an authorisation — and Phase 6's "no unauthenticated write endpoint"
   assertion would have to be written around it.

**A fourth option is legitimate and simply not the first row's door:** an in-app admin
registry screen. The header gives the recipe — add an `adminMutation` builder to `gates.ts`
(an admin *write* is one of the five audiences Phase 5a names as having no builder yet) and
wrap `registerMemberRow` in it, in this file. `registerMemberRow` is split out for exactly
that: it takes a `MutationCtx` and no principal, so the audience question stays at the
builder and never migrates into a handler.

---

## The uniqueness rule, and why it is not tidiness

`assertAddressFree` refuses an address another row holds. Three things about it are
load-bearing:

**It refuses an *ambiguous* lookup too.** `findMemberByEmail` returns
`{ user: null, ambiguous: true }` when a pair already exists, and the test is
`user !== null || ambiguous`, never `user !== null` alone — otherwise registration would
happily add a third row to a registry that is already broken.

**`.take(2)`, exactly-one-or-nothing, never `.first()`.** The spec's reason is the library's
and survives even though this shape never reaches the callback: `createOrUpdateAccount`
re-points an existing `authAccounts.userId` to whatever the account lookup returns
(`dist/server/implementation/users.js`), so an ambiguous match moves a live account from one
person to another. In *this* shape the immediate consequence is simpler and just as bad — two
rows on one address means a redemption either picks one arbitrarily (signing the code's owner
in as whichever row sorted first) or refuses. It refuses, on both sides. **A locked-out person
is the designed failure mode** and the right one: a visible pair an operator can delete,
rather than a session minted against a row nobody chose.

**What makes it hold under concurrency.** Convex has no unique constraint and one cannot be
added. The read is an *indexed range* read on `users.email`, and Convex's OCC includes the
index ranges a transaction read in its read set — so a second registration of the same
address committing between the read and the insert invalidates this transaction and it
retries against the row that landed. This is the property `offansk`'s own security review
leaned on for its registration writes (its M3); it is not something this repo can demonstrate,
since nothing here can run against a deployment. The comment names it explicitly because it is
the *only* thing standing in for a unique constraint: an "optimisation" that replaces the
indexed read with a scan-and-filter, or moves the check into an action ahead of the mutation,
removes the guarantee silently.

`findMemberByEmail` is **exported** for this reason: Phase 2's gate and Phase 4's redemption
need the same lookup, and a second copy written with `.first()` would pick a row instead of
refusing — written by whoever needed a lookup on a day this comment was not open. See
*Cross-phase notes* below.

---

## One normaliser

`registrationEmail` calls `authGate.normalizeEmail` and `authGate.isValidEmail` — imported,
never re-implemented, no local copy of either. Phase 6 asserts that one normaliser serves
both the registration write and the redemption read; the docstring states why the assertion
is needed rather than the sharing being trusted: a private copy here would pass every
typecheck and break sign-in silently, for exactly the addresses whose casing or spacing
differed.

**Registration throws where the sign-in path is silent, and the asymmetry is deliberate.**
The unauthenticated request endpoint answers identically on every branch because a
differentiated answer tells a stranger whether an address is a member. This function has no
such audience — its caller holds the deployment's admin key — so a silent refusal would buy
nothing and cost the operator their only signal: an address quietly dropped looks exactly
like one registered, until the person cannot sign in weeks later.

**It never truncates.** `capStoredEmail` exists for the attempt record, which has to write
down whatever a stranger typed. A truncated *registration* address is a person who can never
sign in, so an over-long address is refused outright (`isValidEmail` already caps at
`MAX_STORED_EMAIL_LENGTH`).

---

## What the insert stamps, and what it deliberately does not

- **`isActive: true`** — a literal at the one insert site, not a defaulted argument.
  Registering somebody *is* the act of admitting them; a row born inactive would be a
  pre-deactivated person and one insert with two meanings. Staging people ahead of a launch
  is `setMemberActive` immediately afterwards, which says the same thing out loud.
- **`isAdmin`** — a **required argument**, no default in either direction. `schema.ts` makes
  the column required for exactly this reason: absent must not mean admin and must not mean
  "undecided", so the operator states it.
- **`emailVerificationTime`** — deliberately absent. An operator typing an address is a
  vouching, not proof the person controls the mailbox; the code round-trip is the only thing
  that proves that. The column exists because the library's `users` shape has it, and nothing
  in this backend reads it.
- **`name`** — optional, trimmed, absent stays absent. An empty string is not a name.

**Registration is not idempotent, on purpose.** Re-registering an existing address throws
`email_taken` rather than quietly returning the existing id: a mistyped re-run that
"succeeds" while `isAdmin` and `name` silently fail to land is the failure an operator would
never notice.

---

## Deactivation — the half that shipped, and the half that is owed

`setMemberActive` is the only writer of `users.isActive`, in both directions, with the value
explicit (there is no `deactivate` with an implied value). It is idempotent: a patch to the
value the row already holds writes nothing.

**The flip is what actually revokes.** Every gate in `gates.ts` re-reads the caller's `users`
row on every call and requires `isActive === true`, so this patch denies from the person's
next gated call onward — not up to an hour later when their access token expires.

**Step 2 is not in this file, and could not be.** `gates.ts` re-exports `invalidateSessions`
with the ordering contract in its docstring — **flip first, then invalidate**. Step 2 takes
an **action** ctx, so it cannot be called from a mutation, and wiring it needs two things
this phase cannot have:

- a function reference — `ctx.scheduler.runAfter(0, internal.<module>.<fn>, …)` — and
  `convex codegen` cannot run in this repo (Phase 0's finding), so `_generated/api.d.ts` is
  stale and any `internal.*` reference fails to typecheck today; the brief forbids one
  outright;
- a system *action* builder, which `gates.ts` does not export. Phase 5a's own notes list a
  system action as one of the five audiences with no builder yet, and this phase does not own
  `gates.ts`.

**Why flip-first makes the gap safe, stated exactly.** The gates are already closed, so a
deactivated person can do nothing. What survives is their client believing it is signed in —
`auth:isAuthenticated` still answers yes and the session goes on refreshing — against a shell
where every gated call throws `not_active`. That is the ordering contract's own stated worst
case, and it is the one that fails safe. The reverse order fails the other way: sessions die,
the flag never lands, and the person signs in again against a row that still says they are
allowed.

Phase 5a already assigned the deactivation-and-erase pair to Phase 5b and predicted this
exact cost. The docstring on `setMemberActive` carries the whole of the above, so whoever
builds the action does not have to re-derive it.

**No last-admin guard, deliberately.** Deactivating the only admin leaves the app with no
operator surface and no lockout — the same admin key that ran it can run it again with
`true`, or register somebody new. A guard here would be a weaker second copy of an authority
the CLI already holds unconditionally, and the first thing it would do is block the recovery
it was meant to protect.

---

## Decisions taken inside the phase

**`systemMutation` only — no admin-callable path shipped.** The Plan and the brief both say
backend only, `gates.ts` has no `adminMutation` builder, and the alternatives were both bad:
an audience check inside a `memberMutation` handler is the pattern `gates.ts` exists to
abolish, and adding a builder means editing a file this phase does not own. The recipe for the
copier is in the header instead, and it is a few lines in two files. Shipping it now would
also mean the first thing a copied project gets is a public write endpoint into `users`.

**`setMemberActive` ships; `setMemberAdmin` does not.** Deactivation was invited by the brief
and `isActive` otherwise has no writer at all, which would make `gates.ts`'s entire revocation
story unreachable. A setter for `isAdmin` was not asked for, so registration stays its only
writer — see the question below.

**`findMemberByEmail` lives here** rather than waiting for `signInGate.ts`, because
registration needs it now and this phase owns only this file. `offansk` puts the equivalent
in `signInGate.ts` and has registration import it; the direction is reversed here, the
function is identical, and either way there is one of them.

**`RegistrationErrorCode` is its own union**, not folded into `gates.GateErrorCode` — that one
answers "may this caller be here at all", these answer "what was wrong with the write". Every
throw site is `'…' satisfies RegistrationErrorCode`, so a typo is a compile error. The audience
is an operator reading a `convex run` result, not a browser branching on a code. If a copied
project grows a client error registry, these three move into it rather than becoming a second
vocabulary.

---

## Cross-phase notes

1. **Phase 2 and Phase 4 must import `findMemberByEmail` from `registration.ts`** rather than
   writing their own `users`-by-address lookup. Two lookups is how one of them ends up using
   `.first()`. If the task owner would rather it lived in `signInGate.ts`, moving it is a
   one-line import change here — but it has to be one function.
2. **Phase 5b's erase path starts from `users`** (the task's own decision: `users` is the only
   people table) and must also walk the normalised address over `signInAttempts` /
   `signInChallenges` / `authRateLimits`. Registration is the insert; erase is not in this
   module, and the header says so, so nobody looks for it here.
3. **Phase 6's structural test "no `insert(\"users\"` anywhere under `convex/` except the
   registration module"** now has a module to name: `convex/registration.ts`,
   `registerMemberRow`.
4. **`next-release-queue.md`** does not exist in this repo (the task's blocking constraints
   say a copied project creates it). When Phase 8 creates it from the template, registering
   the first person on production is a row: *run
   `pnpm exec convex run registration:registerMember '{"email":"…","isAdmin":true}' --prod`
   after deploy, or nobody can sign in.*

---

## Verification

Not run, per the brief. The file was parsed with `esbuild` (transpile only, no type
checking) to rule out a syntax error; that is not a typecheck and proves nothing about types.

Nothing in the file references `internal.*` or `api.*`. The only mentions are inside the
`setMemberActive` docstring, describing the reference that *cannot* be written yet.

Three things a typecheck of this file is actually testing, named so a failure is read
correctly rather than patched:

1. **`Doc<'users'>` carries `isActive` and `isAdmin`, and `email` is required.** The insert
   omits nothing and passes no `undefined`. If `isActive` errors as unknown, the spread order
   in `schema.ts` reverted to the library's `users` — the failure Phase 1's comment warns
   about — and the fix is in `schema.ts`, not here.
2. **`systemMutation` infers `args` and `returns` through the alias.** It is
   `MutationBuilder<DataModel, 'internal'>`, re-exported from `gates.ts`; the handlers are
   annotated with explicit return types (`Promise<Id<'users'>>`, `Promise<null>`) so a
   mismatch with the `returns` validator surfaces at the definition rather than at a call
   site.
3. **`MutationCtx` satisfies `QueryCtx` structurally** — `registerMemberRow` takes a
   `MutationCtx` and hands it to `assertAddressFree`, which takes a `QueryCtx`. `gates.ts`
   relies on the same property for `requireMember`.

`registration.ts` imports from `gates.ts`, `authGate.ts` and `_generated/*`, and is imported
by nothing yet — Phases 2, 4 and 5b are its callers. A dead-code scan run before those land
will report it as orphaned, correctly and uninterestingly, the same way it already reports
`authGate.ts`, `signInChallengeCore.ts` and `gates.ts`.

**Not verifiable by typecheck at all**, stated so it is not mistaken for checked: that the
OCC read-set property above actually holds for an indexed range read (nothing in this repo can
run against a deployment), and that `pnpm exec convex run registration:registerMember '{…}'`
reaches an `internalMutation` with the CLI's admin key. The command *form* was checked against
the installed CLI's own parser (`parseFunctionName` in `convex/dist/cli.bundle.cjs`: a plain
`module:export` path, no `internal:` prefix — `offansk`'s docstring spells it
`internal:registration:registerUserFromCli`, which that parser would read as the module
`internal` and the export `registration`).

---

## Questions

Each has a default, and each is reversible in a few lines.

1. **Should `setMemberAdmin` ship beside `setMemberActive`?** *Default (shipped): no —
   registration is the only writer of `isAdmin`.* The cost of that default is a real papercut:
   an operator who registers the first person with `isAdmin: false` cannot fix it through any
   function — re-registering is refused as `email_taken` — and has to use the Convex
   dashboard, or add the setter. It is four lines beside `setMemberActive` if you want it.
2. **Is `registration.ts` the right home for `findMemberByEmail`, or should Phase 2 own it in
   `signInGate.ts`?** *Default (shipped): here*, because registration needed it and this phase
   owns only this file. Either home is fine; two copies is not.
3. **Should the first-person registration be queued as a release row now, or left to Phase 8?**
   *Default (shipped): left to Phase 8*, which creates `next-release-queue.md` — the file does
   not exist yet and this phase does not own `docs/guides/`. Item 4 of *Cross-phase notes*
   carries the row's text so it is not re-derived.
