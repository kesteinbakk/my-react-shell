# Phase 5a — the gate builders

**Status:** done — not verified in this repo (`pnpm typecheck` is the task owner's to run).

**Files:** `convex/gates.ts` (new). Nothing else was touched — not `schema.ts`, not
`authGate.ts`, not `signInChallengeCore.ts`, not `task.md` beyond its status table.

**Not in this phase:** `convex/crons.ts` and the erase path (Phase 5b). Both reference
modules that do not exist yet.

---

## What shipped

| Export | Kind | What it is |
|---|---|---|
| `memberMutation` | builder | a signed-in, **active** person, writing — the write gate |
| `adminQuery` | builder | the operator, reading — the read gate |
| `systemMutation` | builder | no caller at all: crons, prunes, internal-only |
| `requireMember` | `(ctx: QueryCtx) => Promise<Doc<'users'>>` | the check both gated builders are built from |
| `requireAdmin` | `(ctx: QueryCtx) => Promise<Doc<'users'>>` | `requireMember` + `isAdmin === true` |
| `Principal` | type | `Doc<'users'>` — the caller's own row |
| `MemberMutationCtx` / `AdminQueryCtx` | types | the raw ctx plus `user: Principal` |
| `GateErrorCode` | type | `'not_signed_in' \| 'not_active' \| 'not_admin'` |
| `invalidateSessions` | re-export | the library's session kill, for the deactivation path |

T037's three names are exactly the three builders, unchanged.

---

## The mechanism — security review finding 5

The finding is that `getAuthUserId(ctx) !== null` is not a gate, and the reason is not
obvious from reading it: it never reads `users`, and **nothing downstream re-reads it
either**. At 0.0.94 the access token lives one hour (`tokens.js:4`) and the session thirty
days (`sessions.js:4`), and `refreshSessionImpl` (`mutations/refreshSession.js:8-60`) mints
fresh tokens from the **session row alone** — it never consults `users`. So a gate keyed
only on the id makes deactivation a no-op: the session refreshes itself indefinitely and
every gate keeps passing.

So `requireMember` does three things, in this order:

1. `getAuthUserId(ctx)` — `null` throws `not_signed_in`.
2. **`ctx.db.get(userId)` on every call** — `null` throws `not_signed_in` too. One code for
   both, deliberately: an identity naming a row that no longer exists is what an erased
   person's still-valid token produces for the rest of its hour, and the client's correct
   response is the same in both cases (sign out, show the login form).
3. `user.isActive !== true` throws `not_active`. **A present, positive allow-signal** —
   never `!== false`, never `!== undefined`, both of which grant on the *absence* of a deny
   signal. `users.isActive` is a required `v.boolean()` in Phase 1's schema precisely so
   this can be `=== true`.

`requireAdmin` adds `user.isAdmin !== true` → `not_admin`, on the same positive test, and it
runs **after** `isActive`, so a deactivated admin is refused as `not_active` rather than
finding a second door with its own answer.

**The comment beside the row load states the why, not the rule** — the brief's instruction,
and the right one: the natural implementation is the fail-open one, so a copier needs the
reason the read is there before they can recognise what removing it would cost. The comment
names the three library facts above, says this line is the whole of revocation's latency
(next call, not up to an hour), and says explicitly that caching the principal, memoising
the lookup, or moving the check to sign-in all break revocation with nothing failing to say
so.

It also records why the sign-in-time check is not the answer, so nobody adds it back:
`callbacks.beforeSessionCreation` runs once, before the session row is written, and the
refresh path reuses the existing session and re-enters no callback at all. A token issued to
somebody who was active an hour ago is indistinguishable from one issued to somebody active
now, because the token is stateless and verified against the JWKS rather than against a row.

---

## `convex-helpers` is not a dependency — the builders are hand-rolled

`convex-helpers` is **not** in `package.json` and is not installed. Adding it needs the
user's approval, which this phase did not have, so the two gated builders restate Convex's
own `MutationBuilder` / `QueryBuilder` shape and differ from it in exactly one place: the
`ctx` the handler is given.

The restatement is built **from Convex's own exported helper types** —
`ReturnValueForOptionalValidator`, `ArgsArrayForOptionalValidator`,
`DefaultArgsForOptionalValidator`, `ArgsArrayToObject`, `RegisteredMutation`,
`RegisteredQuery`, all exported from `convex/server` — rather than from a hand-written
approximation, so the aliases cannot drift from the real builder signature without a compile
error.

**If `convex-helpers` is ever approved, the swap is mechanical:** delete the two type
aliases, and replace the two `const`s with
`customMutation(mutation, customCtx(async (ctx) => ({ user: await requireMember(ctx) })))`
and the `customQuery` equivalent. Exported names, contexts and behaviour are identical;
nothing outside this file changes. That is worth doing if the dependency lands for other
reasons — it is not worth taking the dependency for.

### Two deliberate simplifications against the raw builder

- **Only the `{ args?, returns?, handler }` object form is accepted.** The raw builders also
  take a bare function; a gated function should be declaring its argument validator anyway.
- **`args` stays optional**, mirroring the raw builder rather than being stricter than it. An
  args validator belongs on every one of these, but the builder's job is the audience gate,
  and a builder that also refuses to compile over an unrelated thing is one people route
  around — and routing around it is the failure that matters.

### The `any` in the implementations, and what it does not weaken

Each builder is `export const x: GatedXBuilder<Ctx> = (definition: any): any => …`. The
**exported type is the contract and is exact**; the body forwards a definition object whose
generics were bound at the call site and cannot be named again inside the implementation.
This is the same trade `convex-helpers` makes internally.

Nothing is weakened for a caller. Every `memberMutation({ args, returns, handler })` is
checked against the type alias — args validator, returns validator, and `ctx.user` included.
A handler that reads `ctx.user` under a builder that does not supply it is a type error, so
downgrading a function from `memberMutation` to `mutation` stops compiling rather than
passing review silently.

The definition is forwarded by **spread**, not field-by-field, so an option the raw builder
gains later is carried through without this file being edited.

### `systemMutation` is a plain alias of `internalMutation`

A wrapper there would add a call frame and check nothing — there is no principal to inject,
because the caller is the deployment. What the name buys over importing `internalMutation`
directly is that `systemMutation` at a definition site says *this audience was chosen*, where
`internalMutation` says only *this is not public*; and keeping every builder import pointed
at `gates.ts` is what lets a structural test read the import sites and assert that no module
under `convex/` reaches for a raw builder.

The file says in the same place that a `systemMutation` must never be where an authorization
decision is made — it is the hands, and one of the gated builders is the gate.

---

## Revocation — what shipped and where the rest belongs

`invalidateSessions` is re-exported from `gates.ts` so revocation has one import site and
this file can carry the contract around it. The contract, in the docstring:

**What it does and does not do.** It deletes the person's `authSessions` and
`authRefreshTokens` rows, so no further token can be minted for them. It does **not** revoke
an access token already issued — that token is stateless and is verified against the JWKS,
not against a row, so it keeps producing a valid identity for the rest of its hour. Closing
that hour is `requireMember`'s row read. **Both halves are needed and neither replaces the
other:** the row read denies every gated call from the next call onward; `invalidateSessions`
stops the refresh loop (so the client is actually signed out rather than holding a live
session against a shell where nothing works) and closes the surfaces a gate does not cover,
such as the library's own `auth:isAuthenticated`.

**It takes an *action* ctx** — `GenericActionCtx`, at
`@convex-dev/auth/dist/server/implementation/index.d.ts:345-348` — so it cannot be called
from the mutation that flips the flag. Deactivation is therefore two steps and **the order
is load-bearing**:

1. a mutation patches `isActive: false` — this is what actually revokes, because every gate
   re-reads the row;
2. an action calls `invalidateSessions` — from `ctx.scheduler.runAfter(0, …)` on that
   mutation, or from an action that runs the mutation first.

Flip first: if step 2 fails, the gates are already closed and the worst case is a session
that survives until it is next used. The reverse order fails the other way — sessions die,
the flag never lands, and the person simply signs in again against a row that still says
they are allowed.

**Erasure needs it too**, with one addition recorded in the same docstring: deleting the
`users` row makes `requireMember` throw `not_signed_in`, but it does not delete the session
rows, which are keyed on `users._id` and — once the row is gone — reachable only through
their index. Phase 5b's erase path walks them deliberately or they are orphaned.

**Neither path is built.** The deactivation mutation and the erase path are Phase 5b's, and
they import `invalidateSessions` from here. The file says so.

---

## Decisions taken inside the phase

**Three builders, not nine.** The brief and the Plan both name exactly `memberMutation` /
`adminQuery` / `systemMutation`, and T037 consumes those three. Five audiences that exist in
this design have **no builder yet**: a member *read*, an admin *write*, an unauthenticated
public function (Phase 2's request action is one), a system *query*, and a system *action*.
Each is one `const` next to its siblings, built from the same `requireMember` / `requireAdmin`
— which is why those two are exported rather than kept private. This is question 1 below; the
risk of not shipping them is that Phase 2 imports a raw `action` and the "one vocabulary"
claim is false on the day it ships.

**Errors are `ConvexError({ code })` with a `GateErrorCode` union**, not bare `Error`. The
client has to branch — `not_active` means sign out, `not_admin` means the surface is not
theirs — and each literal is written `'not_active' satisfies GateErrorCode` so a typo is a
compile error rather than a code the client silently never matches. There is no
`clientErrors` table here (that is T037's); this is the smallest thing a client can branch
on.

**`adminQuery` is public visibility**, built on `query`. An admin calls it from a browser
like anybody else; the audience is enforced by `requireAdmin`, not by hiding the function.

**`requireMember` takes a `QueryCtx`**, which a `MutationCtx` satisfies structurally (its
writer database extends the reader, its storage writer extends the storage reader), so one
implementation serves reads and writes and the two cannot drift.

**Two policy statements are written into `adminQuery`'s docstring** rather than left for
Phase 5b to rediscover, because they are the review's §5 items and this is where a reader
looks for them: anything exposing one person's data to another goes through this builder —
`signInAttempts` in particular, since an address a stranger typed into a public login box is
personal data about somebody who may have no relationship with the app; and **no query built
with any builder may return a `signInChallenges` row**, because the stored hash is equivalent
to the code.

---

## Verification

Not run, per the brief. Three things a typecheck of this file is actually testing, worth
naming so a failure is read correctly rather than patched:

1. **The hand-rolled builder types.** `GatedMutationBuilder` / `GatedQueryBuilder` mirror
   `MutationBuilder` / `QueryBuilder` from `convex/dist/esm-types/server/registration.d.ts`
   using the six helper types re-exported at `convex/server` index line 62. Every name was
   checked as exported before use. If one of these fails, the fix is to re-read that
   signature and match it — **not** to loosen the alias, which would silently un-type every
   gated function's `args`, `returns` and `ctx.user` at its call site.
2. **`Doc<'users'>` carries `isActive` and `isAdmin`.** `convex/_generated/dataModel.d.ts`
   imports `../schema.js` directly, so the data model follows Phase 1's schema edit with no
   codegen. If `user.isActive` errors as unknown, the spread order in `schema.ts` reverted
   to the library's `users` — which is the exact failure Phase 1's comment warns about, and
   the fix is in `schema.ts`, not here.
3. **Assignability of the implementations to the declared builder types.** Each is
   `(definition: any): any`, which is assignable to any function type, so this should be the
   safe part. It is annotated deliberately: an inferred return type would have to prove
   `Promise<Awaited<ReturnValue>>` satisfies `ReturnValueForOptionalValidator<…>` for an
   unresolved generic, which TypeScript cannot do.

**Nothing in the file references `internal.*` or `api.*`**, per the brief — the committed
`_generated/api.d.ts` (`fullApi = { release }`) is stale and codegen cannot run in this repo
(Phase 0's finding). That constraint cost this phase nothing, because the gate builders are
pure definition-site machinery. It will cost Phase 5b: a deactivation mutation that schedules
its own `invalidateSessions` action needs `internal.<module>.<fn>`, and so does every cron
entry.

`gates.ts` exports names nothing imports yet — Phases 2–5b are the callers. A dead-code scan
run before those land will report the module as orphaned, correctly and uninterestingly, the
same way it already reports `authGate.ts` and `signInChallengeCore.ts`.

**Not verifiable by typecheck at all**, and stated so it is not mistaken for checked: that
`{ ...ctx, user }` produces a working Convex context. It is what `convex-helpers`' `customCtx`
does, and `~/Developer/rsornaments/convex/gates.ts` ships on it, so it holds by precedent
rather than by anything in this repo. Phase 6's `gates.test.ts` is where it becomes an
assertion.

---

## Questions

Each has a default, and each is reversible in a few lines.

1. **Ship the other five audiences as builders now, or as each phase needs one?**
   *Default (shipped): only the three the brief named.* The argument for shipping them now
   is that Phase 2's public request action otherwise imports a raw `action`, and "every
   function routes through `gates.ts`" is false on day one. The argument against is that they
   are five exports nothing calls. If the answer is "now", the names to add are `memberQuery`,
   `adminMutation`, `publicQuery` / `publicAction`, `systemQuery`, `systemAction` — and
   `publicAction` in particular should carry a docstring saying it is a real audience, not an
   escape hatch, since it is the unauthenticated sign-in request path.
2. **`GateErrorCode` as a bare union, or a `clientErrors`-style registry?**
   *Default (shipped): a bare union of three literals.* T037 brings an error-recording table;
   if it also brings a code registry, these three should move into it rather than becoming a
   second vocabulary.
3. **Is the re-export of `invalidateSessions` the right home, or should it stay an import
   from `@convex-dev/auth/server` at the deactivation site?** *Default (shipped): re-export
   from `gates.ts`*, so revocation has one import site and the ordering contract has
   somewhere to live. It is one line to drop if the deactivation module would rather own it.
