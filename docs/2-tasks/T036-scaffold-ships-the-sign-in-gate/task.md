# T036 — the scaffold ships the sign-in gate

Status: finished — awaiting the archive decision
Worktree: (primary — this repo works on `main`)

## Main goal

A project copied from this scaffold starts with a backend sign-in contract that satisfies
[`docs/specifications/sign-in-identity.md`](../../specifications/sign-in-identity.md),
rather than wiring one from scratch. The scaffold stops shipping a client seam over an
empty `convex/` and starts shipping the half that decides whether a stranger can write a
row into `users`.

## User's goals

*Maintained throughout the task — every clarification the user voices is folded in here.*

- Do T036 as scoped in this document. — **delivered**, with two scoped items recorded as
  deliberate choices rather than silently dropped: no ticket and no never-verified sweep
  (the door they guard is never built), and no per-IP limit (see *Assumptions taken*).
- **"Ship it"** — a live, working `convex/auth.ts` on the pure-credentials shape, closed
  membership by default. Not a template. — **delivered**: twelve backend modules, the form
  and `/login`, the docs.
- **Communicate to offansk to test and use it** — raised with the offansk session before
  building (it confirmed the divergence is sound and supplied the address-match
  criterion); it can test only after its production cutover. — **delivered** once the
  final commit is announced to it.
- **"Continue and try to finish this"** — everything not gated on a decision is built,
  reviewed and committed. Two decisions remain the user's (see *Open decisions*).
- **Test-runner dependency approved** (2026-09-23): `vitest`, `convex-test` and
  `@edge-runtime/vm` as devDependencies, for Phase 6.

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
> callback is **never invoked** on a pure-credentials path (`server/types.d.ts:143-144`: for
> credentials providers it runs only when `createAccount` is called). The membership decision
> moves into `authorize`; the callback ships as an unconditional throw so the library's
> account-takeover default stays unreachable. `per-IP` limiting is an open decision below.

## Decisions — settled

1–3 are settled by the user's "ship it"; the reasoning is in *Decisions log* below the
Plan. Live scaffold source, closed membership by default, mailed one-time code with the
send behind a seam, no library e-mail provider registered.

**The copied projects:** `offansk` is asked to test and adopt the shipped shape, per the
user. `kons-ev`, `ikomm-aksjer`, `keels-react` and `mini-competitions` are not migrated —
that is each repo's own work and approval. What this task ships for them is the shape and
a generic migration section in `docs/guides/auth.md` (*Moving an existing project onto
this shape*).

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

## Constraints from the baseline

From the baseline, §5, and how each resolved:

- **No test runner exists here.** Still true — adding one is a dependency change awaiting
  the user. It gates Phase 6 only.
- **No mail transport is installed.** Resolved by design: the send is a seam
  (`convex/signIn.ts` → `sendCode`), and no mail package ships.
- **The harness never mounts Convex.** Resolved: the Convex client is created under
  `/login` only, so `/` still boots with no `VITE_CONVEX_URL`. Running the sign-in flow in a
  browser still needs a deployment, which this repo has none of — see *Verification*.
- **No `next-release-queue.md` exists here, and none is needed** — this repo is never
  deployed. What a *copied* project must do by hand before sign-in works in production is
  the first-deploy checklist in `docs/guides/auth.md`, and `docs/guides/new-projects.md`
  makes those the copy's first queue rows.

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
- `auth:signIn({ params: { code } })` with no provider returns `{ tokens: null }` and inserts no `users` row.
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

- **Superseded by T039:** the request path no longer pads; it enqueues and returns, constant-time by construction (see T039). What follows records the choice as first made.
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

## Verification — what is and is not proven

- **Typecheck: green over the whole solution, forced from scratch** (`tsc -b --force`,
  0 errors). `convex codegen` cannot run here (it needs a deployment), so
  `convex/_generated/api.d.ts` was brought in line with `convex/` by hand to codegen's own
  template — for an app with no components that file is one import and one `fullApi` key
  per top-level module, ASCII-sorted, excluding `schema.ts`, `auth.config.ts` and tests
  (rules read off offansk's file at the same Convex version). The security code review
  confirmed it lists exactly the modules codegen would. A copy's first `convex dev` rewrites
  it identically.
- **Build: `vite build` clean**, and the `/login` chunk verified to carry no server code.
- **Reviews:** design + security before building; code + security after. The final
  security review found no Critical and no High; every design-review finding landed with
  file:line proof.
- **Not proven: the flow in a browser.** Request → code → session needs a Convex
  deployment with a registered person, and this repo has none (no `.env*`, no sidecar in
  `projects.toml`, no `.claude/launch.json`). Nothing here has run against a live backend.
- **Tests: `pnpm test` green — 58 tests in 7 files**, structural pins plus `convex-test`
  behaviour suites. Mutation-checked: removing the single-use delete, the expiry check or
  the attempt cap, or registering a library e-mail provider, each fails the suite by a test
  named for what broke. Test-only support modules use two-dot names
  (`convex/test.*.ts`), which Convex's bundler skips (verified in
  `convex/dist/cjs/bundler/index.js` → `entryPoints`: any base name with more than one
  dot), so they never deploy.
- **Not proven by test: a successful `auth:signIn`.** Minting a session needs
  `JWT_PRIVATE_KEY`; every `auth:signIn` test is a refusal, and the success path is proven
  at the consume mutation where every decision is made.

## Open decisions — the user's

1. **The test-runner dependency** (`vitest`, `convex-test`, `@edge-runtime/vm`) for
   Phase 6. Every review has named it as the one thing that turns the contract from
   documented into enforced — the highest-value test pins the provider list to
   credentials-only, because four security properties depend on it and a copier adding
   `ResendOTP` flips all four silently.
2. **Answered 2026-09-25: redesign, as its own task → T039** (proceeds if its security design review endorses it). ~~Ratify the fixed latency floor with its cost in view — or switch mechanism.~~ The
   final security review found a cost the earlier choice was made without: the 1 s floor
   holds a concurrent-action permit per unauthenticated request (64 on Convex
   Free/Starter), so a few dozen concurrent requests starve sign-in *and* session refresh
   deployment-wide, 10–20× more cheaply than without the floor. Options: keep the floor
   and accept it (now documented beside the constant and in `auth.md`); or move to the
   branch-free shape where the request action writes the attempt row, schedules the
   decision by row id, and returns — no permit held, and no raw address in
   `_scheduled_functions`. The second is a Phase 2 redesign, so it is the user's call.
   **Independent of that choice**, scheduling the deliver by the `sent` attempt row's id
   instead of the address would remove the one location the erase path cannot reach
   (`_scheduled_functions`) — `convex/memberRemoval.ts` states it as viable and not
   shipped. It is a small change to the request path's hand-off, and it is held for the
   same decision because it touches the path both final reviews signed off on.

## Implementation Status

Every phase below is committed on `main`. "Verified" means the forced full typecheck and
`vite build` both pass over the tree containing it.

| Phase | Status | Agent | Summary | Detail |
|-------|--------|-------|---------|--------|
| 1b Baseline | done | code-investigator | Spec's 0.0.94 citations all verified; offansk is the reference, not mini-competitions | [`baseline-review.md`](baseline-review.md) |
| 2 Design review | done — Needs Changes | code-investigator | Divergence holds; 8 major, all folded into the Plan | [design review](../../4-reports/reviews/2026-09-15-T036-scaffold-ships-the-sign-in-gate-design-review.md) |
| 2 Security review | done — 5 High | review-security | Shape right, mechanisms unnamed; all five folded into the Plan | [security review](../../4-reports/security/2026-09-15-T036-scaffold-ships-the-sign-in-gate-security-design-review.md) |
| 0 Typecheck wiring | done — verified | TM | `convex/tsconfig.json` + root reference; `convex/` was in no TS project before | commit `9dfa540` |
| 1 Schema + challenge core | done — verified | code | `...authTables` first, required `isActive`/`isAdmin`, no code-hash index, rejection-sampled codes | [`phase-1-schema.md`](implementation/phase-1-schema.md) |
| 2 Gate + request + send seam | done — verified | code | Constant shape, 1 s floor, env-gated send seam, ceiling counts sends, code minted behind the scheduler | [`phase-2-gate.md`](implementation/phase-2-gate.md) |
| 3 Registration | done — verified | code + TM | The one `users` insert, `.take(2)` uniqueness, `setMemberActive` / `setMemberAdmin` | [`phase-3-registration.md`](implementation/phase-3-registration.md) |
| 4 Redemption + auth.ts | done — verified | code | One atomic consume mutation; `createOrUpdateUser` an unconditional throw; `auth.config.ts` + `http.ts` | [`phase-4-redemption.md`](implementation/phase-4-redemption.md) |
| 5a Gate builders | done — verified | code | Each gated builder re-reads `users` per call; `publicQuery` / `publicAction` / `systemAction` added after | [`phase-5a-gates.md`](implementation/phase-5a-gates.md) |
| 5b Crons + erase | done — verified | code | Three prunes plus the enumeration of what is not pruned; two-key erase; `revokeMemberAccess` | [`phase-5b-crons-erase.md`](implementation/phase-5b-crons-erase.md) |
| 6 Structural tests | done — verified | code + TM | 58 tests in 7 files: nine structural pins (provider list, one `users` insert, builder vocabulary, unauthenticated set, one normaliser, no code-hash index, `api.d.ts` = codegen, no `noValidate`, no server code in `src/`) and behaviour suites for redemption, the request path (fake clock over the 1 s floor), gates, erasure and prunes. Mutation-checked: breaking single use, expiry, the cap, or the provider list each fails the suite | [`phase-6-tests.md`](implementation/phase-6-tests.md) |
| 7 Harness login route | done — verified | code + TM | `SignInForm` + `/login`; provider id moved to a function-free module so the browser value-imports it | [`phase-7-harness.md`](implementation/phase-7-harness.md) |
| 8a Spec amendments | done | code-investigator + TM | Four defects, three additions; later corrected to name two latency mechanisms | [`phase-8a-spec-amendments.md`](implementation/phase-8a-spec-amendments.md) |
| 8b Docs | done | code | `auth.md` rewritten as the copier's guide; concept, README, new-projects updated | [`phase-8b-docs.md`](implementation/phase-8b-docs.md) |
| Post-impl code review | done — Pass with Notes | code-investigator | No logic defects; 17 files of comment/doc corrections applied | [code review](../../4-reports/reviews/2026-09-23-T036-scaffold-ships-the-sign-in-gate-code-review.md) |
| Post-impl security review | done — no Critical/High | review-security | 1 Medium (floor holds action permits), 5 Low | [security code review](../../4-reports/security/2026-09-23-T036-scaffold-ships-the-sign-in-gate-security-code-review.md) |
| Review follow-ups | done — verified | code + TM | The Medium documented; the five Lows (incl. a jam-proof `authRateLimits` prune page of 15); the form validates with the server's own function and gains Back; role doc, hook comment and spec history corrected | [`review-followups.md`](implementation/review-followups.md) |

## Follow-ups

*Every item ends `done` or `deferred → <destination>`.*

- **T037 is unblocked.** Both of its blockers are clear: the installed kit (2.0.0) exposes
  all four `core` exports it needs, and the substrate it asked for is committed — `users`
  as the only people table, `memberMutation` / `adminQuery` / `systemMutation` in
  `convex/gates.ts`, `convex/crons.ts`, and the erase path in `convex/memberRemoval.ts`
  (T037 adds `clientErrors` to its `users._id` walk). Only its `gates.test.ts` entries wait,
  on the same dependency as Phase 6. `done` — index row updated.
- **Builder vocabulary.** Every function under `convex/` takes its builder from `gates.ts`,
  including the pre-existing `release.ts` (via `publicQuery` / `systemMutation`). `done`
- **`memberQuery` and `adminMutation` have no name yet** — nothing shipped needs them;
  `requireMember` / `requireAdmin` make each a one-line addition. `deferred → T037`, the
  first work likely to need a member-side read.
- **The spec still presents "library e-mail provider + ticket" as *the* recommended
  shape**, though it now makes the credentials shape correct and findable. Promoting it is
  a rewrite of four sections plus *Key code*. `deferred → T038`.
- **The synced `react-framework` skill** still tells a copier to wire sign-in from scratch
  through a lookup-only `createOrUpdateUser`, which never runs on the shape a copy now
  inherits. `deferred → ~/Developer/dev-docs/proposals/2026-09-23-sign-in-ships-in-the-scaffold.md`
  (written and committed there).
- **The kit's `Input` never forwards native `required`**, so the form uses native inputs
  on the kit's `inputVariants`. `deferred → ~/Developer/my-kit/docs/_archive/1-proposals/2026-09-23-input-cannot-opt-into-native-constraint-validation.md`
  (written and committed there).
- **The kit range lags the registry:** `package.json` pins `^2.0.0`, published is 3.5.0.
  A dependency change, so `deferred → the user`; not part of this task.
- **Stale docs outside this task's files** — `docs/guides/providers.md` and
  `docs/maintainers/module-authoring.md` (pre-existing, from the package→scaffold
  conversion). `deferred → T035`, whose scope names both.
- **Production-by-hand items:** none for this repo, which is never deployed. A copy's are
  the first-deploy checklist in `docs/guides/auth.md`, which `new-projects.md` makes the
  copy's first `next-release-queue.md` rows. `done`

## References

- `docs/specifications/sign-in-identity.md` — the contract
- `docs/guides/read-by-all/code-craft.md` → *A login field writes a challenge, never an identity*
- The `react-framework` skill's non-negotiables, which already point here
