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

> **Three items above are superseded by the Plan, which is the current shape.** (a) The
> *ticket* and (b) the *unverified-identity sweep* both drop out: they guard the library's
> second code-request front door, and the Plan registers no library e-mail provider, so that
> door is never built. (c) The spec's recommended *lookup-only `callbacks.createOrUpdateUser`*
> does not work here at all — the design and security reviews both established that the
> callback is **never invoked** on a pure-credentials path (`server/types.d.ts:144-145`: for
> credentials providers it runs only when `createAccount` is called). The membership decision
> moves into `authorize`; the callback ships as an unconditional throw so the library's
> account-takeover default stays unreachable. `per-IP` limiting is an open decision below.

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

Revised after the pre-implementation design + security reviews
([design](../../4-reports/reviews/2026-09-15-T036-scaffold-ships-the-sign-in-gate-design-review.md),
[security](../../4-reports/security/2026-09-15-T036-scaffold-ships-the-sign-in-gate-security-design-review.md)).
Both confirmed the pure-credentials divergence **holds** — `ctx.db.insert("users")` exists at
exactly one site with four call sites, all closed here, and `auth:store` is
`internalMutationGeneric` so no caller can reach it. Everything else below changed.

**The reviews' shared diagnosis, which governs every phase: the Plan named controls without
naming their mechanisms, and in four of five cases the mechanism an implementer reaches for
by default is the wrong one.** Each phase below therefore states its mechanism, not just its
control — the phase docs are the scaffold's real deliverable.

**Phase 0 — make `convex/` typecheckable at all.**
`typecheck` is `tsc -b`; the root `tsconfig.json` references only `tsconfig.app.json`
(`include: ["src"]`) and `tsconfig.node.json`. **`convex/` is in no TypeScript project**, so
every phase's "verifiability: typecheck" was vacuous. Add `convex/tsconfig.json`
(`composite: true`, `"types": ["node"]`) plus a third `references` entry —
`~/Developer/keels-react` has the working shape. Also establish here whether
`pnpm exec convex codegen` can run in this repo at all: `_generated/api.d.ts` is committed
with `fullApi = { release }`, and Phases 2-6 reference modules absent from it, so codegen
must run between phases. If it cannot run here, that is a finding for the report, not a
workaround.

**Phase 1 — schema, normaliser, challenge core.**
`convex/schema.ts`: `{ ...authTables, users: … }` — **spread first**; the reverse order
silently reverts to the library's `users` and typechecks cleanly. Keep the library's index
name `email`. `isActive` is a **required** `v.boolean()`, never `v.optional` — absent must
not mean allowed. `signInChallenges` is **keyed and indexed on the normalised address
only**; *no index on the code hash* — that index is what makes a bare `?code=` redeemable,
and its absence is the structural mitigation (below). `signInAttempts` per the spec's
attempt record. `convex/authGate.ts`: the one normaliser + shape validator, shared by the
registration write and the redemption read — Phase 5 asserts that sharing rather than
trusting it.
Challenge core: `crypto.getRandomValues` (never `Math.random()`), **rejection sampling**
rather than `byte % 10`, ≥8 digits. Hash the code — but comment that hashing buys **log and
backup hygiene only**: SHA-256 of an 8-digit code is offline-invertible in microseconds, so
expiry and single-use are what actually bound it, and no query may ever return a challenge
row.

**Phase 2 — the gate, the request action, the send seam.**
`convex/signInGate.ts` (verdict, attempt recording, per-address budget, cooldown,
deployment ceiling) and `convex/signIn.ts`.
- **Constant shape** by the offansk mechanism: one internal mutation returns
  `{ send: boolean }` with no reason attached; the action returns `null` on every path;
  everything thrown behind the boundary becomes a `send-failed` row. Two conditions the
  reviews pin: the **argument validator must not refuse where the handler would not** (a
  wrong-typed arg is a distinguishable response), and a throw escaping the boundary must be
  *impossible*, not merely unlikely.
- **Constant latency needs a chosen mechanism — user decision, see *Open decisions*.** The
  Plan's previous claim was false: each refusal branch does strictly less work than the
  next, and the success branch does strictly more than all of them, so an attacker
  calibrates on a known-registered address in cooldown and reads the membership roll off
  the clock. offansk does not achieve it either (four branch depths).
- **The `sendCode` seam is gated on a positive env allow-signal** — selected only when
  `<FLAG> === "true"`; **absent → the seam throws**, landing as `send-failed` behind the
  constant boundary. The seam is **required**, never optional-invoked-with `?.`: an absent
  function silently succeeding is the same defect in a different costume. The dev logger
  must never be reachable without that flag — a copier who forgets to wire real mail would
  otherwise ship production sign-in codes into the Convex log.
- **The deployment ceiling counts *sends*, not requests** — in the constant's name and its
  comment — or it is an unauthenticated global sign-in lockout any stranger can trip. And
  **tripping it alerts a human**; the spec is explicit that quietly refusing everybody until
  somebody complains is not acceptable.
- **A re-issued code replaces the prior challenge** (the library did this); otherwise two
  live codes per address multiply the guessing surface by the send budget.
- Note beside the budget constant: the `sent` attempt row is written *before* the send, so a
  throwing seam consumes the budget for mail that never went — it throttles rather than
  opens, but it locks a member out for the window.

**Phase 3 — registration.** *(new — the reviews found it in no phase)*
Closed membership means the `users` row is created by registration, and the library creates
it on no path in this shape — so without this the scaffold ships a working gate, a working
redemption, and **no way to create the first person**. A `systemMutation`-gated insert plus
the contract's uniqueness refusal (registration refuses an identifier another row holds),
using the Phase 1 normaliser. The bootstrap case — who creates the very first row — gets a
stated answer. No admin UI.

**Phase 4 — redemption and `auth.ts`.**
- **One `internalMutation` does read + expiry + compare + increment + delete, and
  `authorize` calls it exactly once**, branching only on its return. `authorize` receives an
  **action** ctx with no `ctx.db`, so the natural `runQuery`-then-`runMutation` shape spans
  transactions and loses **both** single-use and the failure cap — concurrent redemptions
  each mint a session, and N parallel guesses all read the counter at its pre-attempt value.
  The library was giving offansk this atomicity for free.
- **The failure counter lives on the challenge row itself** — not keyed separately. That
  makes single-use and the cap share one enforcement point, and structurally prevents the
  counter being keyed on raw `params.email` while the lookup uses the normalised one (which
  would hand an attacker a fresh counter per casing variant).
- Specify the cap, window and decay explicitly. In this shape the app's counter is the
  **only** bound on guessing — the library's own cap never enters the redemption path. The
  effective bound is the **product** of the per-challenge cap and the per-address send
  budget; say so in *both* phases, or somebody relaxes the budget later and silently removes
  the brute-force bound. `signIn: { maxFailedAttempsPerHour }` becomes decorative — no
  comment may imply it bounds anything.
- **Do *not* add an address-match comparison.** Reversing the previous revision: the
  challenge is fetched *by* the normalised address, so comparing the submitted address to
  the stored one compares a value to itself. The comment beside the lookup states the
  structural property instead, in its exact form: *the address is the lookup key, so a
  redemption that does not name it finds nothing; the library's own bare-`?code=` route is
  separately inert only while no e-mail, phone or OAuth provider is registered.*
- `convex/auth.ts`: `createOrUpdateUser` ships as an **unconditional throw** with a docstring
  saying it is unreachable today and why — it is what keeps the library's account-takeover
  default unreachable if a provider is ever added. **`beforeSessionCreation` is deliberately
  not wired**; record why (it adds nothing `authorize` has not checked, and does not run on
  refresh). Revocation is handled in Phase 5 instead.
- **`convex/auth.config.ts` and `convex/http.ts`** (`auth.addHttpRoutes`) ship here. Without
  them no token validates and nobody signs in — `getUserIdentity()` returns `null` forever
  on a deployment where sign-in *appears* to succeed.

**Phase 5 — gates, crons, erase path.**
- `convex/gates.ts` — `memberMutation` / `adminQuery` / `systemMutation`. **Each loads the
  `users` row on every call and requires it to exist and satisfy `isActive === true`** — a
  present positive signal, never `!== false`. `getAuthUserId(ctx) !== null` is not enough:
  the JWT lives an hour, the session 30 days, and `refreshSessionImpl` mints fresh tokens
  from the session row alone without ever consulting `users` — so deactivating a member
  would otherwise have no effect at all. Deactivation also calls the library's exported
  `invalidateSessions`.
- `convex/crons.ts` — prunes for `signInChallenges`, `signInAttempts`, `authRateLimits`,
  each with its retention beside it. **Enumerate the tables that are *not* pruned and why**:
  `authVerifiers` and `authVerificationCodes` cannot grow in this shape (contingent on the
  provider list, not on the library — say so); `authSessions` and `authRefreshTokens` grow
  one row per successful sign-in by a registered member and never self-prune. "Nothing to
  sweep" is an enumerated claim, not an assumption.
- **The erase path takes two keys.** `users._id` for the library tables, **and** a
  normalised-address walk over `signInAttempts` / `signInChallenges` / `authRateLimits`,
  which hold the person's typed address keyed on the string and which a `users._id` join
  cannot see at all. State in the header that a person has two keys and why the address key
  is a deliberate exception to *references are IDs* — a challenge must be keyed before any
  identity exists.

**Phase 6 — structural tests.** *Gated on the test-runner dependency.*
Restated for the shape that is actually shipping — the previous list was inherited from the
ticket design and pinned the wrong file.
- **Highest value, per the security review: pin the provider list to credentials-only.**
  Four separate properties depend on "no e-mail, phone or OAuth provider is registered", and
  a copier adding `ResendOTP` flips all four silently. One assertion converts that into a
  failing test naming what else must change.
- No `insert("users"` anywhere under `convex/` except the registration module.
- `auth:signIn({ provider: "otp-redeem", params: { email, code } })` with no challenge row
  mints no session and inserts no `users` row.
- `auth:signIn({ params: { code } })` with no provider throws.
- One normaliser serves both the registration write and the redemption read — asserted, not
  trusted.
- `gates.test.ts`: no unauthenticated write endpoint; a deactivated member's session fails
  every gate.

**Phase 7 — the harness login route.**
Mount the Convex provider **under `/login` only, not at the root.** `AppProviders` creates
the Convex client and `convexClient.ts:13-18` correctly throws on absent `VITE_CONVEX_URL`;
this repo has no `.env*`, so root-mounting takes the existing `/` theme smoke-test down for
every developer who runs `pnpm dev` here. The form does **not** carry `noValidate` and
validates before calling the request action. Cannot be run-verified in this repo (no
deployment, no sidecar) — stated as a limitation, not papered over.

**Phase 8 — docs.**
The eight superseded prose passages from the kill-list; the **four** contract defects
amended into `docs/specifications/sign-in-identity.md` (the three already logged, plus: the
spec's structural-test framing says "posted straight at the library's `store` mutation",
which a browser cannot do at 0.0.94 — `store` is internal; the public front doors are
exactly `auth:signIn`, `auth:signOut`, `auth:isAuthenticated` and the two `.well-known`
routes). Three spec additions the design review identified: that `createOrUpdateUser` is
*not called at all* on a credentials path, that the branch-free-action-plus-scheduler shape
is *the* mechanism for constant latency, and that an index on the challenge's code hash is
an anti-pattern. Plus: the **open-membership change list** (four edits across three phases,
*not* a one-function swap — the previous claim was wrong and is the kind of sentence that
gets copied into five projects); a guide note that `convex/` needs its own `tsconfig.json`
and that `_generated/api.d.ts` is committed and goes stale; the migration note for the four
other projects; and `next-release-queue.md` created from the template with the prune crons,
the env provisioning and the erase path filed as rows.

## Assumptions taken to keep moving — each reversible in one place

Two of the four open decisions had defaults the security review marked as needing no
ratification. Taken rather than waited on; both are flagged here so reversing either is a
known, single-site change rather than an excavation.

- **Constant latency: option (a), pad to a fixed deadline.** Measure at entry, sleep the
  remainder before returning. Chosen because it is the only option that adds **no new
  personal data** — the review said option (b) (always write the challenge, always
  schedule) makes `signInChallenges` stranger-growable, holding addresses nobody
  registered, and that "the trade should be ratified, not inherited". **Precondition the
  implementer must verify before committing: that a timer is actually available and
  reliable in the Convex action runtime.** If it is not, the fallback is (c) — document the
  residual leak — never (b) without the user's yes.
  **Verified in Phase 2, and it holds:** `setTimeout` is implemented in Convex's shared UDF
  runtime on top of an async `sleep` op that lives in the isolate's **action** environment
  (`AsyncOpRequest::Sleep`), and `offansk` runs it inside ordinary non-`"use node"` Convex
  actions in production. Queries and mutations have no such op — a second, independent reason
  the pad belongs in the action. So (a) shipped and neither fallback was needed.
- **Per-IP limiting: deliberately dropped, recorded.** Scope asked for "per-address **and**
  per-IP". The spec's own position is that IP is a coarse backstop and never the key a
  budget is kept on, because real users share virtual IPs; it also needs an `httpAction`,
  since an action ctx carries no client IP. Both reviews defaulted to recording the drop.
  What *code-craft* forbids is dropping scope **silently** — this is the deliberate,
  written version, and it belongs in the Phase 8b guide as well as here.

## Known limitation — Phases 2, 4, 5b and 7 cannot be typechecked in this repo

Established empirically in Phase 0: `convex codegen` refuses without `CONVEX_DEPLOYMENT`
and fails on project access with a placeholder — it contacts the deployment and has no
offline flag. `_generated/api.d.ts` is committed with `fullApi = { release }`, so any
`internal.*` / `api.*` reference will not resolve here. These phases are therefore written
and reviewed for correctness but **not** verified by `pnpm typecheck`, and the final report
says so plainly rather than implying a green check covers them. Resolving it needs a Convex
dev deployment for my-shell — an env change plus a `projects.toml` entry, and
`projects.toml` belongs to another repo — which is still the user's call.

## Open decisions — still genuinely blocking


0. **Can this repo verify its own backend at all?** *(new — Phase 0 established it
   empirically, and the answer is no past Phase 1.)* `convex/tsconfig.json` + the root
   `references` entry are in and `pnpm typecheck` passes with `convex/` in the solution. But
   **`pnpm exec convex codegen` cannot run here**: without `CONVEX_DEPLOYMENT` it refuses
   outright, and with a placeholder it fails on project access — it contacts the deployment,
   there is no offline flag, and `--init` would overwrite the considered `convex/tsconfig.json`.
   Since `_generated/api.d.ts` is committed with `fullApi = { release }`, every phase from 2
   on references modules absent from it and **will not typecheck in this repo**. Either wire a
   Convex dev deployment for my-shell (an env + `projects.toml` change, both needing approval,
   and `projects.toml` is another repo's file), or accept that Phases 2-8 ship read-for-
   correctness only and say so plainly in the report. The design review predicted this as the
   second, independent reason "each phase is independently typecheckable" was false.


1. **The test-runner dependency** (`vitest`, `convex-test`, `@edge-runtime/vm`). Escalated
   by the security review: Phase 6 is the only thing that makes any of this *enforced*, and
   it is the only phase that is blocked. Shipping Phases 0-5, 7, 8 without it produces "a
   documented contract with nothing pinning it" — the exact artefact this task's *Why*
   section says failed five times. Either approve it before Phase 1, or Phase 6 becomes a
   hard gate on committing the rest.
2. **Which constant-latency mechanism.** (a) **Pad to a fixed deadline** in the request
   action — no new storage, no new personal data; needs `setTimeout` confirmed available in
   the Convex action runtime. (b) **Always write the challenge and always schedule**, moving
   the send decision into the scheduled action — genuinely equal work, but it makes
   `signInChallenges` stranger-growable, holding addresses nobody registered: new personal
   data with its own retention. (c) **Drop the claim** and document the residual leak.
   Security review's default is (a); it says the trade in (b) should be ratified, not
   inherited.
3. **Per-IP limiting.** Scope asks for "per-address **and** per-IP"; the spec calls it
   optional and notes it needs an `httpAction`, since an action ctx carries no client IP.
   Both reviews default to recording the drop with the spec's own reasoning (real users
   share virtual IPs). Dropping it silently is what *code-craft* forbids; dropping it
   deliberately is fine.

**Taken as decided, without asking** (defaults the reviews supplied, all low-risk): the
registration write ships in this task (Phase 3) — without it the scaffold admits nobody;
`convex/tsconfig.json` plus the root `references` entry is config rather than a dependency
(Phase 0); **no env file is touched** — Phase 8 documents what a copier must provision
(`JWT_PRIVATE_KEY`, `JWKS`, `CONVEX_SITE_URL`, `SITE_URL`) and the task reports the gap;
Phase 7 mounts Convex under `/login` only.

## Implementation Status

| Phase | Status | Agent | Summary | Detail |
|-------|--------|-------|---------|--------|
| 1b Baseline | done | code-investigator | Spec's 0.0.94 citations all verified; offansk is the reference, not mini-competitions; 4 blocking constraints | [`baseline-review.md`](baseline-review.md) |
| 2 Design review | done — Needs Changes | code-investigator | Divergence holds; 8 major — `createOrUpdateUser` never runs, `convex/` is typechecked by nothing, registration/`auth.config.ts`/`http.ts` in no phase | [design review](../../4-reports/reviews/2026-09-15-T036-scaffold-ships-the-sign-in-gate-design-review.md) |
| 2 Security review | done — 5 High, blocking | review-security | Shape right, mechanisms unnamed: latency, redemption atomicity, `sendCode` gate, gate builders, dead callback | [security review](../../4-reports/security/2026-09-15-T036-scaffold-ships-the-sign-in-gate-security-design-review.md) |
| 0 Typecheck wiring | not started | — | — | `implementation/phase-0-tsconfig.md` |
| 1 Schema + challenge core | done — unverified | code | `...authTables` first + `users` override (`email`/`isActive`/`isAdmin` required), `signInChallenges` address-keyed with no code-hash index and the failure counter on the row, `signInAttempts`, the one normaliser, the challenge core | [`implementation/phase-1-schema.md`](implementation/phase-1-schema.md) |
| 2 Gate + request + send seam | done — unverified | code | Constant shape (`{ send }` only, `v.optional(v.any())` so the validator cannot refuse on the address, no throw reachable); **constant latency by padding to a 1 s floor — the timer precondition verified** (`AsyncOpRequest::Sleep` in the isolate's *action* environment + offansk's production use), so option (b) was not needed; `sendCode` required and gated on `SIGN_IN_CODE_LOG_ENABLED === 'true'`, absent → throws; ceiling counts **sends**, checked last so no stranger can reach it, and logs a greppable alert line; re-issue replaces the prior challenge; per-IP recorded as dropped. The code is minted in the **scheduled** action, never passed through `ctx.scheduler` (its args persist in `_scheduled_functions`) | [`implementation/phase-2-gate.md`](implementation/phase-2-gate.md) |
| 3 Registration | done — unverified | code | `registerMember` (`systemMutation`) is the one `users` insert — one normaliser, `.take(2)` uniqueness refusal that also refuses an ambiguous pair; bootstrap answered as *no bootstrap case* (every registration runs on the deploy key, first row included), with the three alternatives and their failure modes; `setMemberActive` ships the flip half of revocation, the `invalidateSessions` half owed to 5b | [`implementation/phase-3-registration.md`](implementation/phase-3-registration.md) |
| 4 Redemption + auth.ts | done — unverified | code | `consumeSignInChallenge` is **one `systemMutation`** doing read + expiry + compare + increment + delete + the membership re-check, called **exactly once** by `OtpRedeem.authorize` — which returns a verdict rather than throwing, so the `failedAttempts` increment commits; the cap (5) lives on the challenge row and **deletes** it when it trips, so single use and the cap share one enforcement point; window = the challenge's TTL, decay = the delete; the bound is the product with the send budget, stated in both files. No address-match comparison — the structural property is commented at the lookup in its exact form. `createOrUpdateUser` is an unconditional throw with the `users.js:21-27` account-takeover default named; `beforeSessionCreation` declined with both grounds and the millisecond residual recorded; `maxFailedAttempsPerHour` left unset rather than decorative. `auth.config.ts` + `http.ts` ship with the env contract in comments — and `SITE_URL` is verified **not** reached in this provider shape. No `.env*` touched | [`implementation/phase-4-redemption.md`](implementation/phase-4-redemption.md) |
| 5a Gate builders | done — unverified | code | `memberMutation` / `adminQuery` / `systemMutation` hand-rolled (no `convex-helpers` dep), each loading the `users` row on every call and requiring `isActive === true`; `invalidateSessions` re-exported with the flip-then-invalidate ordering | [`implementation/phase-5a-gates.md`](implementation/phase-5a-gates.md) |
| 5b Crons + erase | done — unverified | code | `crons.ts` prunes `signInChallenges` (expiry, 15-min), `signInAttempts` (`ATTEMPT_RETENTION_MS`, hourly) and `authRateLimits` (hourly), each bounded per transaction and self-continuing — an unauthenticated writer outruns a fixed page per *run*; the `authRateLimits` test is the **max-independent** form of the library's decay (`now − lastAttemptTime ≥ 1 h`), a deliberate departure from ikomm's recomputation because a local copy of `maxFailedAttempsPerHour` lower than the configured one deletes rows mid-lockout. **Eight unpruned tables enumerated** with their reason, three of them contingent on the *provider list*; `authSessions` / `authRefreshTokens` named-not-swept because `expirationTime` is unindexed. `memberRemoval.ts` ships the erase path on **both keys** (`users._id` + the normalised address, derived off the row it is about to delete), `eraseAddress` for somebody who was never registered, and `revokeMemberAccess` — the flip-then-invalidate ordering as code. The `_scheduled_functions` residual is stated, bounded by the platform's own retention, and carries no code. `gates.ts` gained `publicAction` + `systemAction` only | [`implementation/phase-5b-crons-erase.md`](implementation/phase-5b-crons-erase.md) |
| 6 Structural tests | blocked — dependency approval | — | — | `implementation/phase-6-tests.md` |
| 7 Harness login route | done — uncommitted, unverified | code | `src/auth/sign-in-form.tsx` (`SignInForm`) + `src/routes/login.tsx` (Convex client and `ConvexAuthDefaultProvider` under `/login` only, created lazily once per page; no URL → the route's error boundary). No `noValidate` anywhere in the tree; request moves to the code step unconditionally; every redemption failure renders one line. **Two deviations, both with defaults:** the fields are native `<input>`s on the kit's `inputVariants`, because the kit's `<Input>` never forwards native `required`; and the provider id is a literal **type-pinned** to `OTP_REDEEM_PROVIDER_ID` — a value import evaluates `otpRedeem.ts`'s Convex function definitions in the browser (Convex's `assertNotBrowser` error) — clean fix is moving the constant to a function-free `convex/` module. `tsconfig.app.json` takes keels-react's `include`/`exclude`/`types` shape; relative imports, no alias. Seven open questions; `docs/guides/auth.md:20` is now stale | [`implementation/phase-7-harness.md`](implementation/phase-7-harness.md) |
| 8a Spec amendments | done | code-investigator | The four contract defects corrected in `sign-in-identity.md` — the open-model latency *reason*, its conditional form, `store` is internal not public, `beforeSessionCreation` unmentioned — plus the three additions: `createOrUpdateUser` never runs on a credentials path, the branch-free-action-plus-scheduler shape as *the* constant-latency mechanism, and the code-hash index as an anti-pattern. `last_updated` → 2026-09-15; one review line citation corrected (`types.d.ts:143-144`, not `144-145`) | [`implementation/phase-8a-spec-amendments.md`](implementation/phase-8a-spec-amendments.md) |
| 8b Docs — superseded prose | done — uncommitted | code | All eight kill-list passages and `auth.md`'s stale `my-shell/*` paths gone. `auth.md` rewritten as the copier's guide, checked against `convex/` as shipped: what ships, the load-bearing provider list, closed-by-default with a **six-step open-membership list re-derived from the code** (no `resolveIdentity` exists; bot gate follows the amended spec's *not yet*; two new code-derived items — the ceiling's per-refusal log becomes a stranger-floodable line, and the suppression path), `createOrUpdateUser`, the OAuth rule, the guessing-bound product, per-IP drop, the env contract (`SITE_URL` not read — verified at `redirects.js` call sites), tsconfig/codegen, a four-row **First deploy** checklist (keys via the pinned `pnpm exec auth --prod`, `sendCode`, first admin, the exact alert strings), and a generic migration section. `new-projects.md` points its first `next-release-queue.md` rows at that checklist. `concept.md` and `README.md` state seam + backend. One owned-file factual fix: README's false "permanently `link:`-wired" section. Eight findings in files not owned (spec vs shipped latency mechanism, leftover task-process text in four `convex/` files, a stale `registration.ts` block, `react-framework` skill superseded) | [`implementation/phase-8b-docs.md`](implementation/phase-8b-docs.md) |

## Follow-ups

*Populated as the task runs; every item ends `done` or `deferred → <destination>`.*

- T037 (`scaffold-records-what-the-error-boundary-caught`) is **blocked on this task** — it
  needs the `users` table, the gate builders, and `crons.ts` that T036 decides the shape of.
  Sequence T037 after this.
  **Unblocked on all four substrate pieces T036 owed it.** `convex/gates.ts` shipped in
  Phase 5a with the `memberMutation` / `adminQuery` / `systemMutation` vocabulary T037 asked
  for (plus `publicAction` / `systemAction` in 5b), `users` is confirmed as the only people
  table so `clientErrors` keys on it, and Phase 5b shipped `convex/crons.ts` — T037 adds its
  retention line to that file — and the erase path (`convex/memberRemoval.ts`). A
  `clientErrors` row tied to a person is personal data, so T037's own work is to add that
  table to `memberRemoval.eraseMemberRows`'s `users._id` walk. Only `gates.test.ts`
  (Phase 6, dependency-blocked) remains. `done`
- **The spec still recommends the shape this task diverged from.** Phase 8a's amendments make
  the pure-`ConvexCredentials` shape correct and findable, but
  `docs/specifications/sign-in-identity.md` still presents "library e-mail provider + ticket"
  as *the* recommended shape. Promoting the credentials shape properly is a rewrite of four
  sections plus the *Key code* table. `deferred → its own task`, to be reserved at Finish.
- **`invalidateSessions` is wired only as a re-export.** Phase 3 shipped `setMemberActive`
  (the half that actually revokes, since every gate re-reads the row); the action-side
  invalidation needed a system-*action* builder `gates.ts` did not export, plus an
  `internal.*` reference that cannot typecheck until codegen runs. **Phase 5b wired it:**
  `memberRemoval.revokeMemberAccess` is a `systemAction` running `setMemberActive(false)`
  then `invalidateSessions`, so the flip-then-invalidate order is code rather than a
  docstring. The `internal.*` reference is still codegen-blocked, like the other 13. `done`
- **Two of five builder audiences have no vocabulary yet** — unauthenticated public (Phase 2's
  request action) and system action. `requireMember`/`requireAdmin` are exported so each is a
  one-line addition. **Phase 2 did import raw `action` / `internalAction`**, because it does not
  own `gates.ts` and a vocabulary defined in two files is two vocabularies; every *mutation* it
  ships goes through `systemMutation`, and the two exceptions are documented at the point of use
  with the exact shapes `gates.ts` should grow (`publicAction`, `systemAction`). **Phase 5b
  added both**, with `publicAction` carrying the "real audience, not an escape hatch" docstring.
  `done` — with one item handed on: **`signIn.ts` has not been migrated onto them** (that file
  was not Phase 5b's). It is a two-line rename plus deleting the header block that explains the
  deviation, and until it happens "every function routes through `gates.ts`" has exactly two
  exceptions, both in `signIn.ts`. `deferred → Phase 8b`, or whichever phase next opens that file.
- **Two builder audiences still have no name** — `memberQuery` (a signed-in person, reading)
  and `adminMutation` (the operator, writing). Neither is needed by anything shipped;
  `requireMember` / `requireAdmin` are exported, so each is a one-line addition at the point a
  function needs it. `gates.ts`'s header records it as a gap rather than a decision.
  `deferred → T037`, which is the first work likely to need a member-side read.

## References

- `docs/specifications/sign-in-identity.md` — the contract
- `docs/guides/read-by-all/code-craft.md` → *A login field writes a challenge, never an identity*
- The `react-framework` skill's non-negotiables, which already point here
