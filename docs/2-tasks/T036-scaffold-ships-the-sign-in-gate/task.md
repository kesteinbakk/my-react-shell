# T036 — the scaffold ships the sign-in gate

Status: in-progress
Worktree: (primary — this repo works on `main`)

## Main goal

A project copied from this scaffold starts with a backend sign-in contract that satisfies
[`docs/specifications/sign-in-identity.md`](../../specifications/sign-in-identity.md),
rather than wiring one from scratch. The scaffold stops shipping a client seam over an
empty `convex/` and starts shipping the half that decides whether a stranger can write a
row into `users`.

## User's goals

*Maintained throughout the task — every clarification the user voices is folded in here.*

- Do T036 as scoped in this document.
- **"Ship it"** — a live, working `convex/auth.ts` on the pure-credentials shape, closed
  membership by default. Not a template.
- **Communicate to offansk to test and use it** — raised with the offansk session before
  building, including the one divergence from their shape.

## Why

The scaffold ships `@convex-dev/auth` and `@auth/core` as dependencies and the client
seam, but `convex/` holds only `_generated`, `release.ts` and `schema.ts` — no `auth.ts`,
no provider, no gate, no sweep. `docs/concept.md` frames auth purely as a swappable seam.

Five projects copied from here then wired it five ways, in three different places, and two
of them left the default behaviour in place. The default behaviour is the defect:
`@convex-dev/auth`'s `createVerificationCode` inserts into `users` and `authAccounts` and
fires `afterUserCreatedOrUpdated` **before** `provider.sendVerificationRequest` runs, so the
place an experienced developer puts the eligibility gate is the place that does not gate the
data.

Current state of the five:

| Project | State |
|---|---|
| `offansk` | **The working implementation of this contract** — gates *inside* `createOrUpdateUser` on both the request and the redeem step, with ticket, attempt record, budgets and structural tests. Corrected from the original filing, which said "gates before `signIn`" |
| `kons-ev` | Gates before `signIn`, in `convex/otp.ts`; still on `afterUserCreatedOrUpdated`. No `crons.ts`, no sweep |
| `ikomm-aksjer` | Accepts unverified rows knowingly; sweeps hourly; documented and tested |
| `keels-react` | Defect live, no gate module, no sweep, no `crons.ts` (its B001) |
| `mini-competitions` | Six junk `users` rows on prod; the origin of the *contract* but **not an implementation of it** — its `auth.ts` is still on `afterUserCreatedOrUpdated`, and its own spec file hands the model off to offansk explicitly |

**Correction, from the baseline:** the reference implementation is `offansk`, not
`mini-competitions`. `mini-competitions/docs/specifications/sign-in-identity.md:1-21` says
so in its own words — *"The model lives in offansk … This app is not on that model, and
will not be."* Plan against
`~/Developer/offansk/convex/{auth,signIn,signInGate,otpRedeem,authGate}.ts`.

## Scope

[`docs/specifications/sign-in-identity.md`](../../specifications/sign-in-identity.md)
(approved-pending) is the contract this implements — read it first; it is stricter than the
shapes above. Its statement: `users` holds registered people only, and **sign-in never
inserts**. The recommended shape is a lookup-only `callbacks.createOrUpdateUser` (which
replaces the library's user handling entirely) behind a gated request action issuing a
one-shot ticket the callback consumes, so the direct `auth:signIn` path fails identically
for every address.

What a scaffolded `convex/` should carry:

- The provider + `convexAuth` wiring with the gate in a placement the spec sanctions.
- A sweep for unverified identities, if the chosen shape can produce any. Its discriminator
  is **"never verified"**, never "not in the registry" — `~/Developer/ikomm-aksjer/convex/authSweep.ts`
  is the reference implementation (hourly, paged, cursor-continued, tested), so revoking
  somebody's access never deletes their identity.
- Rate limiting on the unauthenticated send endpoint: per-address **and** per-IP, a cooldown
  between sends, and a capped decaying failed-verification counter.
- A retention rule for whatever the challenge row stores.
- The login form validating the address before calling `signIn`. All five surveyed forms
  carry `noValidate`, which makes their `type="email"` inert; production rows exist for a
  pasted `mailto:` link and a pasted URL.

Note `createOrUpdateUser` and `afterUserCreatedOrUpdated` are mutually exclusive — the
latter is only called when the former is absent — so a project needing the after-hook for
its own stamping cannot use the pre-write hook. Say so in whatever the scaffold documents.

The table name is fixed: `createOrUpdateUser` must return `Id<"users">` and the library
hardcodes `insert("users", …)`. A project wanting a separate people registry keeps its own
(`appUsers` and friends) — worth stating, so nobody plans a rename that cannot happen.

## Decisions — settled

1–3 are settled by the user's "ship it"; the reasoning is in *Decisions log* below the
Plan. Live scaffold source, closed membership by default, mailed one-time code with the
send behind a seam, no library e-mail provider registered.

**Still open:** whether `kons-ev`, `ikomm-aksjer`, `keels-react` and `mini-competitions`
migrate onto the shipped shape. `offansk` is answered — the user asked that it test and
adopt it, and that has been raised with the offansk session. Migrating any of them is
another repo's work and needs that repo's own approval; this task produces the shape and
a migration note, not the migrations.

## Substrate T037 is blocked on — name it, don't widen for it

T037 is filed `blocked` and sequenced after this task; whatever shape lands here decides
its shape. Five pieces it needs, each of which the contract above already implies, so
none of them widens this task's scope — they only need to be **named and exported**
rather than left implicit:

- **A `users` table it can key on**, and a stated answer to whether that is the library's
  `users` or a separate registry beside it.
- **Gate builders, named and exported, as the single thing every function routes through**
  — a write gate for a signed-in person, a read gate for an admin, and a system gate for
  crons/prunes. T037 wants `memberMutation` / `adminQuery` / `systemMutation`; a different
  vocabulary is fine as long as it is one vocabulary.
- **A `crons.ts`.** The contract's prunes need one regardless (attempts, tickets,
  `authRateLimits`, expired challenges); T037 adds a retention line to the same file.
- **An erase-member path.** Already required by the contract — *"erasure is one path:
  delete the `users` row and every library row keyed on it"* — and the easiest to
  foreclose, because a user-keyed table is only reachable through its index once the
  `users` row is gone.
- **A `gates.test.ts`** pinning "no unauthenticated write endpoint", alongside the
  contract's own structural tests.

Reference for the gate-builder shapes: `~/Developer/rsornaments` at `f05991f` —
`convex/gates.ts`, `convex/clientErrors.ts`, and its `clientErrors` schema entry.

**The erase path must name the table it walks.** If this task lands a separate app-side
registry beside `users`, then the app's notion of a person and the auth identity are two
rows, and erasure walks one of them while anything user-keyed is keyed on the other. That
join has to be exact: once the row is gone, the index is the only thing that can still
reach the dependent rows, so a near-enough join silently orphans personal data. Whichever
shape lands, the erase path states which table it starts from.

**Precision on `ConvexCredentials`, verified against the installed 0.0.94** — the loose
form of this claim must not travel, because a reader who takes it at face value designs
around a problem that does not exist:

- `ConvexCredentials`' `authorize` returns `{ userId: Id<"users">; sessionId?: … } | null`
  (`node_modules/@convex-dev/auth/dist/providers/ConvexCredentials.d.ts:44-55`), and a
  session is typed `userId: Id<"users">` alongside `sessionId`
  (`dist/server/implementation/index.d.ts:196-197`). **A session references a `users` row
  by construction.**
- So the true claim is the narrower one: **`ConvexCredentials` writes nothing during the
  challenge phase.** The *library* touches none of `users` / `authAccounts` /
  `authVerificationCodes` on this path — the **app** supplies the `userId` from inside
  `authorize`. That is exactly the *sign-in never inserts* invariant, and it is what
  removes the sentinel row and the sweep. A `users` row still appears at successful
  sign-in.
- Consequence for T037: at the moment a person can call a mutation they have a `users`
  row, on **both** sides of the membership fork — so keying on `users` is safe.
- Worth carrying into the Plan: `authorize` can **decline by returning `null`**, which is
  the polite refusal the e-mail-provider path structurally cannot give — the spec records
  that `createOrUpdateUser` must return `Id<"users">` with no null and no sentinel union,
  so its only refusal is a throw that aborts the whole `auth:store` mutation.

**…and the trap inside that finding, which must be written down next to it.** A refusal
that is a return value is *not* automatically a silent refusal. `null`-vs-`throw` is a
difference in the **server's** control flow; enumeration resistance is a property of what
the **browser** can distinguish, and the two come apart easily — the credentials shape
makes them come apart *more* easily, because it hands you a convenient place to branch.

- The requirement is unchanged from the spec's *Constant shape, and what it protects* and
  from `code-craft.md` → *A login field writes a challenge, never an identity*: respond
  identically for a known, unknown, ineligible **or mistyped** address.
- So **every refusal class returns `null` by the same path, doing the same work.** Not
  `null` for ineligible-but-known and a throw for unknown. And not `null` for both where
  one is reached after a registry lookup the other short-circuits past — that is the same
  oracle, measured with a stopwatch instead of read off the response, and an
  unauthenticated endpoint is exactly where someone is willing to use a stopwatch.
- State the property in its true, narrower form. Not *"we refuse by returning `null`, so
  we are not an oracle"* — a sentence a later reader believes and stops checking. The
  property that holds is: **refusal is indistinguishable when every class reaches the same
  return by the same work**, which is a constraint on our implementation, not a gift from
  the library. The credentials shape moves the enumeration guarantee from *structurally
  impossible to get right* to *possible to get right and easy to get wrong*.
- **The membership fork decides how much of this applies — and the two halves must not be
  dropped together.** Per the spec's *Constant shape* section: under **closed** membership
  both halves hold, because the endpoint is protecting the fact *this address is a
  member*. Under **open** sign-up that fact does not exist — anyone can make any address a
  member by typing it — so the constant-**latency** half can legitimately be dropped, and
  dropping it stops charging every real user the worst-case latency. Constant **shape**
  stays either way, for a different reason that has to be stated or it goes out with the
  latency: a differentiated response is a **budget probe** (*am I throttled yet?*,
  answered for free) and a **suppression-list oracle** (a distinct "this address is
  blocked" reply is how a decision made about a person leaks to that person, and to
  anyone who types their address).

## Baseline

See [`baseline-review.md`](baseline-review.md) — current state of `convex/`, `src/auth/`,
the installed `@convex-dev/auth`, and the reference implementations in the copied projects.

## Defects found in the contract itself

The spec is `approved-pending` and about to be implemented into a scaffold every project
copies — the worst place for a correct conclusion resting on a reason that does not hold.
Three items, none of which changes the spec's recommended shape:

1. **`Constant shape` gives the wrong reason for the open-model latency relaxation.** It
   says *"Open sign-up removes the fact. There is no 'is this address a member' to
   protect."* The fact shifts rather than disappearing: **"this address already has an
   account here"** is still a fact, and it is the ordinary account-enumeration leak that
   mature open-signup products also answer uniformly for. What actually makes the
   relaxation safe is narrower and true: **the open request path never consults
   registration state** — registration happens at redemption, which is why the spec's own
   attempt record lists `not-registered` and `inactive` as closed-only outcomes. No
   lookup, no branch, nothing to time. The stated reason is the dangerous one to leave in
   a copied document: an implementer who later adds a registration read to the open path —
   to send *welcome back* instead of *confirm your address*, which somebody will want —
   reintroduces the oracle while holding a document that says timing does not matter.
2. **The latency relaxation is conditional, and the spec states it unconditionally.** The
   spec keeps constant *shape* partly to close the **budget probe** (*am I throttled
   yet?*) — but dropping constant *latency* reopens that same probe with a stopwatch:
   `throttled → short-circuit, return` against `not throttled → write the challenge row,
   hand off to the scheduler, return` are the same response and measurably different work.
   The suppression-list oracle has the identical structure. So the defensible claim is:
   **constant latency may be dropped for branches the open path does not have, and must be
   kept across the branches it does** — throttled vs not, suppressed vs not. `throttled` is
   *not* marked closed-only in the attempt-record outcome list, so that branch exists in
   the open model.
3. **`callbacks.beforeSessionCreation` is unmentioned.** It exists at 0.0.94
   (`dist/server/types.d.ts:201-206`, called at `dist/server/implementation/sessions.js:41`),
   runs on every sign-in immediately before the session row is persisted, rejects by
   throwing, and is **not** mutually exclusive with `createOrUpdateUser` — its own docstring
   gives a banned-user check as the example. The spec's shape does not need it, but a
   contract that enumerates the library's seams should say it considered this one.

## Blocking constraints — this task cannot finish without decisions

From the baseline, §5:

- **No test runner exists here.** No `vitest`, no `convex-test`, no `test` script, zero
  `*.test.*` files. The spec's structural tests are the mechanism that makes this contract
  *enforced* rather than merely documented — they are what offansk has and the three
  drifted projects do not. Adding a runner is a dependency change → user approval.
- **No mail transport is installed.** A one-time-code path needs a send; an OAuth-only
  path needs none.
- **The harness never mounts Convex.** `AppProviders` is not in the route tree
  (`src/main.tsx:19,44-48`, `src/routes/__root.tsx:12-18`), there is no `.env*` of any
  kind, no `convex.json`, and `projects.toml:556-576` gives my-shell no port and no Convex
  sidecar. Nothing shipped here can be run-verified in this repo as it stands.
- **No `next-release-queue.md` and no release runbook exist** — `docs/guides/new-projects.md:30-31`
  lists both as things the *copy* creates. Anything production would need by hand has
  nowhere to be queued.

## Decisions log

- **Ship live scaffold source, not a template.** The user's instruction is "ship it". The
  spec and the `react-framework` skill already document this contract and five projects
  drifted anyway; another document is the thing that demonstrably did not work.
- **Closed membership is the shipped default**, because it fails closed: a copied project
  that never made the membership decision cannot have strangers signing themselves up.
  Open is a documented swap of one named function (`resolveIdentity`), not a second
  architecture.
- **Mechanism: mailed one-time code. No OAuth wiring ships.** The OAuth rule
  (`allowDangerousEmailAccountLinking: false` **and** a `(provider, providerAccountId)`
  callback) is documented in the guide, not implemented — registering countermeasures for
  providers nobody configured is dead code. An OAuth-only copier needs no mail seam.
- **The send is a seam, not a dependency.** A typed `sendCode` contract with a dev default
  that logs the code to the Convex log; the copier fills it with Resend or equivalent.
  This is the flavour `concept.md` already describes for auth, and it keeps `resend` out of
  the scaffold's dependency list.
- **No library e-mail provider is registered — so no ticket and no sweep.** The app owns
  the challenge row and `ConvexCredentials.authorize` checks it. With no e-mail/phone
  provider registered there is no `createVerificationCode` path inside the library to
  reach, so the second front door the ticket exists to guard is never built
  (spec → *Request without a library write*: "guarding a door is worse than not building
  it"). **Divergence from offansk, which registers `ResendOTP` and therefore needs the
  ticket** — raised with the offansk session before building; if they name a reason they
  kept it, this decision reverses to their shape.
- **`authRateLimits` still gets a prune**, in every design: `auth:signIn` routes any call
  carrying `params.code` and no provider into `verifyCodeAndSignIn` with a caller-chosen
  identifier, so a stranger grows that table regardless of which providers are registered
  (verified, `dist/server/implementation/signIn.js:13-24` → `rateLimit.js:19`).
- **`users` is the only people table.** No separate registry beside it, so the erase path
  walks `users` and T037 keys on `users` — answers the question the T037 session raised.

## Plan

Phases are ordered so each is independently typecheckable. Every phase commits on `main`
(this repo's branch model — no worktrees unless asked).

**Phase 1 — schema, normaliser, challenge core.**
Scope: `convex/schema.ts` gains `...authTables`, a `users` extension (normalised `email`,
`name`, `isActive`, `isAdmin`), `signInChallenges` (normalised address, hashed code,
expiry, attempt counter) and `signInAttempts` (per the spec's *attempt record* — keyed on
identifier+outcome+window with a `count`, length-capped identifier). `convex/authGate.ts`:
the one normaliser + shape validator, shared by the registration write and the callback
read. Challenge helpers: crypto-random code ≥8 digits, hash, constant-time compare.
Verifiability: typecheck; no behaviour yet. Risks: index shape must serve both the budget
count and the prune range.

**Phase 2 — the gate and the request action.**
Scope: `convex/signInGate.ts` (verdict, attempt recording, per-address budget, cooldown,
deployment-wide ceiling); `convex/signIn.ts` (`requestSignInCode` public action, the
internal mutations behind it, the `sendCode` seam + dev logger default). **Every refusal
class returns the same value by the same path doing the same work** — the constant-shape
discipline recorded above, with the closed-model constant-latency half in force.
Verifiability: typecheck. Risks: this is the file where the enumeration guarantee is won
or lost.

**Phase 3 — redemption and `auth.ts`.**
Scope: `convex/otpRedeem.ts` — `ConvexCredentials` whose `authorize` consumes the
challenge, counts failures per address, and returns `{ userId }` or `null`;

> **Re-derive the address-match check, and comment it.** Confirmed with the offansk
> session: their `OtpRedeem` does not replace the library's verification, it *delegates*
> to `verifyCodeAndSignIn`, which does six things in one transaction — the per-identifier
> failure cap, SHA-256 hash + lookup + **in-transaction delete** of the
> `authVerificationCodes` row (single use), the expiry check, a check that the code was
> issued by *that* provider and not another, and then `ResendOTP`'s own `Email.authorize`,
> **which throws unless the redemption names an address matching the account**. That last
> one is what closes the bare `?code=` path — a code redeemed without naming the address
> it was issued to. Dropping the library provider drops all six, so this one must be
> re-derived here explicitly: `authorize` compares the submitted address against the
> challenge row's address, and **the line carries a comment saying what it closes**, or
> the next reader simplifies it away. The other five map onto Phase 1's challenge core and
> this phase's failure counting; provider-pinning becomes moot with one provider.
`convex/auth.ts` — `convexAuth({ providers: [OtpRedeem], callbacks: { createOrUpdateUser } })`
with the callback lookup-only and `resolveIdentity` as the single named membership seam.
No `afterUserCreatedOrUpdated` anywhere. Verifiability: typecheck.

**Phase 4 — gates, crons, erase path.**
Scope: `convex/gates.ts` — `memberMutation` / `adminQuery` / `systemMutation`, exported as
the single vocabulary everything routes through (T037 consumes these). `convex/crons.ts` —
prunes for `signInChallenges`, `signInAttempts` and `authRateLimits`, each with its
retention stated beside the table. The erase-member path, walking `users` and every
library row keyed on it. Verifiability: typecheck.

**Phase 5 — structural tests.** *Gated on the test-runner dependency approval.*
Scope: the spec's own structural tests plus `gates.test.ts`, modelled on
`offansk/src/sign-in-invariants.test.ts`. The inputs are the ones that would succeed if the
gate were missing: a **registered** address posted straight at the library's `store`
mutation leaves `users`/`authAccounts`/`authVerificationCodes` at prior counts; a valid
code with no app challenge mints no session; `auth.ts` contains no
`afterUserCreatedOrUpdated` and no `ctx.db.insert("users"`. Risks: this phase is what makes
the contract enforced rather than documented — the three drifted projects are exactly the
ones with no such test.

**Phase 6 — the harness login route.**
Scope: mount `AppProviders` in the harness tree (`src/main.tsx` / `src/routes/__root.tsx`),
add `/login` with a form that **does not** carry `noValidate` and validates before calling
the request action. Constraint from the baseline: with no `.env*`, no `convex.json` and no
Convex sidecar for my-shell in `projects.toml`, **this cannot be run-verified in this
repo** — it typechecks and is read for correctness only. Named as a limitation in the
final report rather than papered over.

**Phase 7 — docs.**
Scope: the eight superseded prose passages from the kill-list (led by
`docs/guides/auth.md:98-100`, plus `docs/concept.md:57,97-98,216-219`, `README.md:15`,
`docs/guides/new-projects.md:33-46`); the three contract defects recorded above amended
into `docs/specifications/sign-in-identity.md`; and a guide section stating the two things
a copier must not plan around — `createOrUpdateUser`/`afterUserCreatedOrUpdated` mutual
exclusivity, and that the `users` table name is fixed by the library.

## Implementation Status

| Phase | Status | Agent | Summary | Detail |
|-------|--------|-------|---------|--------|
| 1b Baseline | done | code-investigator | Spec's 0.0.94 citations all verified; offansk is the reference, not mini-competitions; 4 blocking constraints | [`baseline-review.md`](baseline-review.md) |
| 1 Schema + challenge core | not started | — | — | `implementation/phase-1-schema.md` |
| 2 Gate + request action | not started | — | — | `implementation/phase-2-gate.md` |
| 3 Redemption + auth.ts | not started | — | — | `implementation/phase-3-auth.md` |
| 4 Gates, crons, erase | not started | — | — | `implementation/phase-4-gates.md` |
| 5 Structural tests | blocked — dependency approval | — | — | `implementation/phase-5-tests.md` |
| 6 Harness login route | not started | — | — | `implementation/phase-6-harness.md` |
| 7 Docs | not started | — | — | `implementation/phase-7-docs.md` |

## Follow-ups

*Populated as the task runs; every item ends `done` or `deferred → <destination>`.*

- T037 (`scaffold-records-what-the-error-boundary-caught`) is **blocked on this task** — it
  needs the `users` table, the gate builders, and `crons.ts` that T036 decides the shape of.
  Sequence T037 after this.

## References

- `docs/specifications/sign-in-identity.md` — the contract
- `docs/guides/read-by-all/code-craft.md` → *A login field writes a challenge, never an identity*
- The `react-framework` skill's non-negotiables, which already point here
