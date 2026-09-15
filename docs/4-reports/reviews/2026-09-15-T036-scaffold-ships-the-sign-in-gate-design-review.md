# T036 — design review (pre-implementation)

**Status:** Needs Changes

**Scope reviewed:** the *Plan* in `docs/2-tasks/T036-scaffold-ships-the-sign-in-gate/task.md`
(7 phases + the Decisions log + *Defects found in the contract itself*), against
`baseline-review.md`, `docs/specifications/sign-in-identity.md`, the installed
`@convex-dev/auth` 0.0.94 in `node_modules`, and `~/Developer/offansk/convex/{auth,signIn,signInGate,otpRedeem,authGate}.ts`.
Not reviewed: whether the goal is right — that is settled.

All library citations below are line-verified in
`/Users/kesteinbakk/Developer/my-shell/node_modules/@convex-dev/auth/dist/` at 0.0.94.

---

## 1. The divergence from offansk — it holds

**Verdict: the divergence is sound, and the reachability argument behind it is
stronger than the Plan states it.** Adopt it. Two of the Plan's supporting claims
need correcting, and neither reverses the decision.

### 1a. Can anything reach `createVerificationCode` / `upsertUserAndAccount` / a `users` insert with no e-mail or phone provider registered?

`ctx.db.insert("users", …)` exists at **exactly one site** in the package:
`server/implementation/users.js:74`, inside `defaultCreateOrUpdateUser`, reachable
only through `upsertUserAndAccount` (`users.js:2-5`). `upsertUserAndAccount` has
**exactly four call sites**:

| Call site | Entry point | Reachable with only a `ConvexCredentials` provider? |
|---|---|---|
| `mutations/createVerificationCode.js:26` | `signIn.js:62` inside `handleEmailAndPhoneProvider`, gated at `signIn.js:28` on `provider.type === "email" \|\| "phone"` | **No.** The public action resolves the provider through `getProviderOrThrow(args.provider)` with `allowExtraProviders: false` (`implementation/index.js:265-270`), which throws for an id that is not in `config.providers` (`index.js:43-48`). |
| `mutations/verifyCodeAndSignIn.js:112` | `signIn.js:13` — `provider === null && params.code !== undefined`, **publicly reachable** | **Code path yes, `users` write no.** `:112` sits behind the `authVerificationCodes` hash lookup at `:65-74`; that table is written only at `createVerificationCode.js:50` and `userOAuth.js:36`, both unreachable. So `verifyCodeOnly` returns `null` at `:73` before `:112`. |
| `mutations/createAccountFromCredentials.js:41` | the exported `createAccount()` helper (`index.js:359-362`) | **No** — unless the app calls `createAccount`. The Plan does not. |
| `mutations/userOAuth.js:26` | the `/api/auth/callback/*` HTTP route, registered only `if (hasOAuth)` (`index.js:144`) | **No.** |

Two further vectors checked and closed:

- **`auth:store` is not a public front door at 0.0.94.** `store` is
  `internalMutationGeneric` (`index.js:300-305`). Its `storeArgs` union
  (`mutations/index.js:27-63`) accepts `createVerificationCode` and
  `createAccountFromCredentials` with `profile: v.any()` — i.e. a caller who could
  reach it *would* reach `upsertUserAndAccount` directly. They cannot: it is internal.
  This is the one place the spec's own OAuth-section lesson ("reason from the arguments
  an attacker may pass") would have bitten, and it does not.
- **`config.extraProviders`** is built in `provider_utils.js:25-29` from the
  `extraProviders` field of *credentials* providers. offansk's `OtpRedeem` declares
  `ResendOTP` there — that is how it delegates. The Plan's `OtpRedeem` declares none,
  and the public `signIn` action passes `allowExtraProviders: false` anyway.

**Conclusion:** with no e-mail, phone or OAuth provider registered and no
`createAccount()` call in app code, no path — public or internal-from-a-public-caller
— reaches `createVerificationCode`, `upsertUserAndAccount`, or the `users` insert.
The ticket and the never-verified sweep guard a door that is not built. offansk's
agreement is corroborated, not merely deferred to.

### 1b. Does `authorize` returning `{ userId }` need a pre-existing `users` row?

Traced: `signIn.js:102-115` (`handleCredentials`) → `callSignIn` → `mutations/signIn.js:9-15`
→ `createNewAndDeleteExistingSession` → `sessions.js:40-47`, which does
`ctx.db.insert("authSessions", { expirationTime, userId })` and **never dereferences
the `users` row**. `signInArgs` types it `v.id("users")` (`mutations/signIn.js:5`), so
Convex validates that the string decodes to an id in the `users` table — not that the
document exists.

So the library does **not** require the row. The *app* does: `getAuthUserId` returns
that id verbatim (`index.js:342-349`) and every gate will `ctx.db.get(userId)`, which
fails closed on `null`. Under closed membership the row is created by **registration**,
and **the Plan assigns registration to no phase** — see Major 1.

The corollary matters for Phase 5: because the app supplies the id from inside
`authorize`, *"sign-in never inserts"* holds only because the app's own redemption code
does not insert. There is no library-side enforcement of it in this shape at all.

### 1c. "A throw leaves no row of any kind" — the Plan does **not** retain it, and does not need to on the request path

offansk gets that property from `callbacks.createOrUpdateUser` running inside the single
`auth:store` mutation, before the account and code writes. In the Plan's shape there is
nothing to roll back on the request path — the rows are never written — which is
strictly stronger.

On the **redeem** path the property is genuinely lost, and the Plan is silent about it.
`ConvexCredentials.authorize` receives `GenericActionCtxWithAuthConfig<DataModel>`
(`dist/providers/ConvexCredentials.d.ts:52`) — an **action** ctx, no `ctx.db`. Every step
is therefore a separate transaction: consume-challenge mutation, then `callSignIn`
mutation. Consequences the Plan must state:

- **Consume before mint** is load-bearing, and must be written down as such. A crash
  between the two burns a code with no session (a usability loss); the reverse order is
  a replay window.
- **There is exactly one library seam left that runs inside the transaction that inserts
  the session**, and the Plan does not use it: `callbacks.beforeSessionCreation(ctx, { userId })`,
  `server/types.d.ts:201-206`, invoked at `sessions.js:41` immediately before the
  `authSessions` insert, on **every** flow including credentials. See Major 3.

---

## 2. The other three things asked about

### 2a. `authRateLimits` prune — the claim is right

Verified end to end: `auth:signIn` is `actionGeneric` and public (`index.js:253-286`);
`signIn.js:13` routes any call with `params.code` and no `provider` into
`verifyCodeAndSignIn`; `identifier = args.params.email ?? args.params.phone`
(`verifyCodeAndSignIn.js:22`) is caller-chosen; the empty-table lookup returns `null`
(`:73`), and `:33-35` calls `recordFailedSignIn` → `rateLimit.js:19` insert. One row per
identifier string a stranger invents, in every design. **Keep the prune.**

One precision worth carrying into the code comment: the insert happens only when the
caller *names* an identifier (`:23`, `:33` are both `if (identifier !== undefined)`), so
it is opt-in for the attacker, not incidental. Also note the recovery arithmetic the
prune must reproduce if it deletes rather than ignores: `rateLimit.js:45-48`, linear
decay at `maxFailedAttempsPerHour / 3_600_000` per ms —
`~/Developer/ikomm-aksjer/convex/authSweep.ts:198-245` is the worked reference.

### 2b. Phase 2's constant-latency discipline — **not achievable as described**

Phase 2 says *"Every refusal class returns the same value by the same path doing the same
work … with the closed-model constant-latency half in force."* The branches the request
path has make "the same work" impossible, and the reference implementation does not
achieve it either — `offansk/convex/signIn.ts:90-133` (`openSignInAttempt`) short-circuits
on malformed input with no lookup, returns after one lookup for not-registered, and does
lookup + gate + budget + mint + write on the hit. Four branch depths, four latencies.
Constant *shape* it has; constant *latency* it does not.

Forcing equal work is worse than it sounds: it would require running the registry lookup
and the organisation/gate reads against a garbage string, and writing a challenge row on
every branch — which grows the challenge and attempt tables for every probe and puts a
stranger's address into retention on refusal.

**The achievable form is structural, not arithmetic:** make the public action's own
critical path branch-free — validate nothing, decide nothing, `ctx.scheduler.runAfter(0,
internal.signIn.processRequest, { email, trap, locale })` and `return null`. Response
latency is then independent of every branch by construction, the honeypot and the whole
decision move behind the scheduler, and the property is one a later reader cannot erode
by adding a branch. This is *better* than offansk here, which awaits its decision
mutation — say so, so the divergence is deliberate rather than accidental.

Whichever is chosen, task.md's own instruction applies to the Plan itself: **state the
property in its true, narrower form.** "Constant-latency half in force" as currently
written is the sentence a later reader believes and stops checking.

### 2c. Is any phase untypecheckable? — **Phases 1-5 are not typechecked at all**

`package.json:19` — `"typecheck": "tsc -b"`. The root `tsconfig.json` references only
`./tsconfig.app.json` (`include: ["src"]`) and `./tsconfig.node.json`
(`include: ["vite.config.ts"]`). **`convex/` is in no TypeScript project.** Every
phase's stated "Verifiability: typecheck" is vacuous for Phases 1-5, which are entirely
`convex/`. `~/Developer/keels-react` has the missing piece — a `convex/tsconfig.json`
with `composite: true` plus a third `references` entry in the root `tsconfig.json`. The
baseline already recorded `convex/tsconfig.json` as absent; the Plan did not pick it up.

And once `convex/` *is* typechecked, the ordering breaks at Phase 2:
`convex/_generated/api.d.ts:19-21` is committed with `fullApi = { release }`. Phase 2's
`requestSignInCode` names `internal.signIn.openSignInAttempt`, Phase 3's `otpRedeem.ts`
names `internal.signIn.*`, Phase 4's `crons.ts` names `internal.signIn.pruneSignInTables`,
Phase 6 names `api.signIn.requestSignInCode` — none of which exist in the committed
codegen. So **codegen has to run between Phase 1 and Phase 2 and after every subsequent
module addition**, and the baseline records no `convex.json`, no `.env*` and no Convex
sidecar for this repo in `projects.toml:556-576`. Whether `pnpm exec convex codegen` can
run here at all is unresolved and is the first thing Phase 1 should establish — if it
cannot, "each phase is independently typecheckable" is false for a second, independent
reason.

Phase 1 alone is genuinely safe: `convex/_generated/dataModel.d.ts:18` imports
`../schema.js`, so `Doc<"users">` follows a schema edit with no codegen.

### 2d. The `resolveIdentity` single-seam claim — **it does not survive**

The Decisions log says *"Open is a documented swap of one named function
(`resolveIdentity`), not a second architecture."* Against the actual shape, an open
swap is at least four edits in three phases:

1. **`resolveIdentity` itself** becomes find-or-create — and must handle the
   address-already-taken race, since it now writes.
2. **Phase 2's gate must lose its registration read.** task.md's own contract-defect #1
   establishes that what makes the open latency relaxation safe is *"the open request
   path never consults registration state"*. Under closed, `signInGate` looks the address
   up and returns `not-registered` / `inactive`. Leaving that lookup in place under open
   is precisely the oracle defect #1 warns about, reintroduced by the person following
   the "one-function swap" sentence.
3. **The attempt-outcome union narrows** — `not-registered` and `inactive` are
   closed-only (spec → *The attempt record*), so the Phase 1 validator changes too.
4. **Two things must be *added* that closed does not ship**: a server-verified,
   fail-closed bot gate at the request step (spec → *What bounds the tables*: "the only
   measure that raises the attacker's cost per distinct address"), and a stated dormancy
   retention on `users` with its warning and cascade.

The claim is not merely imprecise — it is the kind of sentence that gets copied into a
guide and then into five projects. Rewrite it as: *open membership is a bounded,
enumerated change list, centred on `resolveIdentity`* — and put the list in Phase 7's
guide section.

---

## 3. What the library was doing for offansk, and where the Plan puts it

Seven behaviours, not six. Traced through `verifyCodeAndSignInImpl`
(`mutations/verifyCodeAndSignIn.js:13-44`) and `verifyCodeOnly` (`:53-126`), which
offansk reaches via `internal.auth.store` from `otpRedeem.ts`.

| # | What the library did for offansk | Citation | Where the Plan puts it |
|---|---|---|---|
| 1 | Generate the code + set its expiry from `provider.maxAge` | `signIn.js:56-61` | Phase 1 ("crypto-random code ≥8 digits"); expiry in the Phase 1 schema. **Assigned.** |
| 2 | SHA-256 the code and store only the hash; delete any prior code for the account | `createVerificationCode.js:42-57` | Phase 1 ("hash"). Prior-code replacement not named — see Minor 4. |
| 3 | Look the hash up and **delete the row in the same transaction** — single use | `verifyCodeAndSignIn.js:64-75` | Phase 3 ("consumes the challenge"). **Assigned**, but the transaction is gone — see 1c. |
| 4 | Check the expiry at redemption | `:82-86` | **Assigned to no phase.** Phase 1 *stores* an expiry; no phase says to *check* it. |
| 5 | Pin the code to the provider that issued it | `:94-100` | Phase 3 calls it moot. **Correct, but for the wrong reason** — see Minor 3. |
| 6 | `Email.authorize` — throw unless the redemption names an address matching the account | `:103-108` → `dist/providers/Email.js:37-45` | Phase 3's added block. **Assigned** — but the mitigation chosen is weaker than it needs to be, see Major 5. |
| 7 | Per-identifier failed-attempt cap, with linear decay and reset-on-success | `:23-40`, `rateLimit.js:1-53` | Phase 3, half a sentence. **Under-assigned** — see Major 4. |

The `verifier` match (`:76-81`) is the eighth and is genuinely N/A: on an OTP redemption
both sides are `undefined`.

---

## 4. Major findings

**M1 — The registration write is in no phase, so the shipped scaffold admits nobody.**
Closed membership means the `users` row is created by registration (spec → *Registration
is where `users` is written*), and 1b establishes the library will not create it on this
path. Phase 1 mentions "the one normaliser + shape validator, shared by **the registration
write** and the callback read" — the only appearance registration makes in the whole
Plan. Nothing ships it. A copier gets a working gate, a working redemption, and no way to
create the first person. offansk's equivalent is `convex/registration.ts:304,351,509`.
Give it a phase, with the contract's uniqueness rule ("registration refuses an identifier
another row holds") and a statement of who may call it (admin gate, or deploy-key-only
`internalMutation` for the first row — the bootstrap case needs an answer).

**M2 — `convex/auth.config.ts` and `convex/http.ts` are in no phase, and without them
nothing authenticates.** `auth.config.ts` is what makes Convex validate the library's JWT
— absent, `ctx.auth.getUserIdentity()` returns `null` forever and every gate fails closed,
silently, on a deployment where sign-in *appears* to succeed. `http.ts` with
`auth.addHttpRoutes(http)` serves `/.well-known/openid-configuration` and
`/.well-known/jwks.json` (`index.js:113-143`), which that validation reads. offansk has
both (`convex/auth.config.ts`, `convex/http.ts:27`). Neither is optional on a
credentials-only deployment. Same gap for the deployment env the library requires —
`JWT_PRIVATE_KEY` (`tokens.js:7`), `JWKS` (`index.js:135`), `CONVEX_SITE_URL`
(`tokens.js:28`) — which is an env change and therefore needs the user's yes before any
phase touches it (work-contract → *Mandatory User Approval*).

**M3 — `callbacks.createOrUpdateUser` is never invoked in this shape, so Phase 3 puts the
membership seam somewhere that never runs.** `server/types.d.ts:144-145`, verbatim:
*"For 'credentials' providers, the callback is only called when `createAccount` is
called."* The Plan calls `createAccount` nowhere. offansk states the same thing from the
other side, in `convex/signInGate.ts` above `resolveSignInUser`: *"A credentials provider
never reaches here (the library calls this only from `upsertUserAndAccount`), which is why
`convex/devLogin.ts` carries the same lookup-only rule inline."*

So Phase 3's `convex/auth.ts — convexAuth({ providers: [OtpRedeem], callbacks: { createOrUpdateUser } })
with the callback lookup-only and resolveIdentity as the single named membership seam` is
wrong in its load-bearing half. Correct shape:

- **Keep** `createOrUpdateUser` defined — it is what keeps `users.js:14-20` from ever
  falling through to the account-takeover default should a provider be added later, and
  Phase 5 pins it. Its body is the closed set that **throws on every type**, and its
  docstring says it is unreachable today and why.
- **Move the membership decision into the redemption path**, where it actually runs:
  `resolveIdentity` called from the internal mutation `authorize` invokes.
- **Add `callbacks.beforeSessionCreation`** (`types.d.ts:201-206` → `sessions.js:41`) as
  the last, atomic liveness check — it is the only seam left that runs *inside* the
  transaction that inserts the session, and it is what replaces the re-run of the gate
  that offansk gets from `type: "verification"`. Without it, a person deactivated between
  `authorize` and `callSignIn` still gets a session. task.md's contract-defect #3 already
  notes the seam exists and says "the spec's shape does not need it" — in *this* shape it
  does, and defect #3 should be amended to say so.

**M4 — The brute-force bound moves from the library to the app and is left unspecified.**
For offansk the app's `redeem-failed` counter sits *beneath* the library's per-identifier
cap. Drop the library provider and the library's cap (`verifyCodeAndSignIn.js:23-40`) is
never in the redemption path at all — the app's counter becomes the **only** bound on code
guessing. Phase 3 gives it eight words ("counts failures per address") and Phase 1 puts an
"attempt counter" on the challenge row, which is a different thing: a per-challenge
counter resets every time a new code is requested, a per-identifier counter does not. The
Plan must say which, plus the cap, the window, the decay, and that tripping it refuses
identically to every other class.

Related and worth writing beside both: in this design the guessing bound is the **product**
of the per-challenge attempt cap and the per-address send budget — two constants that live
in two different phases (3 and 2). Say so in both places, or somebody relaxes
`MAX_SENDS_PER_ADDRESS` later and silently removes the brute-force bound.

Also worth one line in `auth.ts`: `signIn: { maxFailedAttempsPerHour }` becomes
**decorative** in this shape. Do not let a comment imply it bounds anything.

**M5 — The address-match mitigation should be structural, not a comment.** Phase 3's added
block correctly identifies `Email.authorize` (behaviour 6) as what closes the bare
`?code=` path, and then defends it with *"the line carries a comment saying what it closes,
or the next reader simplifies it away."* The Plan is right to distrust the comment. A
comment is not needed: **key the challenge row on the normalised address and index it
only on the address.** Then redemption looks the row up *by address*, and the hash
comparison is a check inside a row you could only find by naming the address. A bare code
has nothing to look up, structurally — and the spec's own words are already this ("the
pre-proof record is a challenge keyed on the address string"). Do not add an index on the
code hash; that index is the hole.

**M6 — The `sendCode` dev default is a dev-shaped fail-open.** A seam whose default logs
the code to the Convex log means a copier who never fills it in gets a **working** sign-in
in production where the credential is readable by anyone with dashboard access. Nothing
fails, nothing warns — exactly the trap `code-craft.md` → *No silent defaults for absent
values* names ("a literal shaped like the dev value passes every local check and fails
only in production"), and the fail-open shape `code-craft.md` → *Auth and access checks
fail closed* forbids. Ship the default behind a positive, present signal that cannot exist
in production — the pattern offansk already uses for its dev provider:
`SIGN_IN_CODE_DEV_LOGGER === "true"`, absent → the seam **throws**, and the throw lands in
the refusal branch like any other delivery failure. Belongs in Phase 2.

**M7 — Phase 6 makes the harness unbootable, not merely unverifiable.** Phase 6 mounts
`AppProviders` in `src/main.tsx` / `src/routes/__root.tsx`. `AppProviders` creates the
Convex client, and `src/providers/convexClient.ts:13-18` **throws** on an absent or empty
`VITE_CONVEX_URL` — correctly, by design. The baseline records no `.env*` of any kind in
this repo. So mounting it at the root takes the existing `/` theme smoke-test down with it
for every developer who runs `pnpm dev` here. The Plan names only the weaker consequence
("cannot be run-verified"). Either mount the Convex provider at the `/login` route rather
than the root, or ship a `.env.example` and say the harness needs it — and either way state
the choice, because it is the difference between a scaffold that boots on copy and one
that does not.

**M8 — Two Scope items are in no phase.** (a) *Per-IP* limiting: Scope says "per-address
**and** per-IP"; the Plan's Phase 2 lists per-address budget, cooldown and
deployment-wide ceiling, and drops per-IP silently. The spec marks it optional and notes
it needs an `httpAction` — that is a fine answer, but it has to be the *stated* answer,
not an omission (`code-craft.md` → *Don't silently reduce scope*). (b) The
**deployment-ceiling alert**: the spec is explicit that "tripping it has to alert a human
rather than quietly refusing everybody until somebody notices." The Plan ships the lever
with no alarm.

---

## 5. Minor findings

**m1 — The "nothing to sweep" claim must be enumerated, not implied.** Phase 4 prunes
`signInChallenges`, `signInAttempts`, `authRateLimits` and is silent on the rest. The spec
requires every table the login surface can grow to be named. In this shape:
`authVerifiers` cannot grow (its only writer is `signIn.js:138` inside
`handleOAuthProvider`, unreachable with no OAuth provider); `authVerificationCodes` and
`authAccounts` cannot grow (1a); `authSessions` and `authRefreshTokens` **do** grow, one
row per successful sign-in, and the library deletes only the caller's own prior session
(`sessions.js:19-28`) — so they are member-growable and never self-prune. Name all six
with their reason, in `crons.ts` beside the three that are pruned.

**m2 — The erase path does not name the app's own address-keyed tables.** Phase 4 says the
erase path walks "`users` and every library row keyed on it." `signInChallenges` and
`signInAttempts` are keyed on the **address**, not on `users._id` — so erasing a person
leaves their typed address in `signInAttempts` for the full retention window. Retention is
probably the right answer, but task.md's own *"the erase path must name the table it walks"*
paragraph demands it be the stated answer. Note also that the address key is a mutable
value (`code-craft.md` → *References are IDs*) — legitimate here, because the challenge
must be keyed before any identity exists, but name it as the deliberate exception rather
than letting it read as an oversight.

**m3 — "Provider-pinning becomes moot with one provider" is right for the wrong reason.**
The library's check exists because one `authVerificationCodes` table serves every
provider. The app's `signInChallenges` table is moot because it has exactly **one writer**
— not because there is one provider. A copier who adds a dev-login provider writing the
same table reintroduces the need. State the reason as "one writer", and the invariant
becomes a thing Phase 5 can pin.

**m4 — Re-issue behaviour is unassigned.** `createVerificationCode.js:42-49` deletes any
existing code for the account before inserting the new one. The Plan does not say what a
second `requestSignInCode` for the same address does to the first challenge (replace,
or coexist). Replace — otherwise two live codes per address multiply the guessing surface
by the send budget. One line in Phase 1 or 2.

**m5 — Watch the spread order in the schema.** `{ ...authTables, users: defineTable(…) }`
overrides; `{ users: defineTable(…), ...authTables }` silently reverts to the library's
definition, with `email: v.optional(v.string())` and no `isActive`, and typechecks
cleanly. Worth the one-line comment, since the Plan makes `users` the only people table.
Related: keep the library's index name `email` (`implementation/types.js:37`) — the
callback contract's "indexed lookup on the normalised identifier" reads it.

**m6 — The `ConvexCredentials` self-reference cycle will bite Phase 3.** `otpRedeem.ts`
names `internal.*`, and the generated `internal` API includes `otpRedeem` itself, so
inferring the provider's type from the `ConvexCredentials(…)` call is circular. offansk
hit it and documented the fix in `convex/otpRedeem.ts`: an explicit
`ConvexCredentialsConfig` annotation on the export plus annotated `runMutation` results.
Free to pre-empt; expensive to rediscover.

**m7 — Phase 5's structural tests pin the wrong file for this shape.** The listed
assertions are inherited from the ticket design: they check `auth.ts` for
`afterUserCreatedOrUpdated` and `ctx.db.insert("users"`. In this shape the regression they
exist to catch would land in `otpRedeem.ts` or `signIn.ts` — the app-owned redemption
path, which is the only thing standing between a redemption and a `users` insert (1b).
Restate them for the shape that is shipping: no `insert("users"` anywhere under `convex/`
except the registration module; `auth:signIn({ params: { email } })` with no provider
throws; `auth:signIn({ provider: "otp-redeem", params: { email, code } })` with no
challenge row mints no session and inserts no `users` row; `providers` contains no
`type: "email" | "phone" | "oauth"` entry — that last one being the load-bearing
invariant of the whole divergence, and currently pinned by nothing.

**m8 — Nothing creates `next-release-queue.md`.** The baseline records it absent. The
prune crons, the env provisioning and the erase path are textbook *"what production needs
by hand"* (`code-craft.md`). Phase 4 or 7 should create it from the template and file the
rows.

**m9 — The migration note has no phase.** *Still open* promises "the shape and a migration
note"; Phase 7's docs list does not include it. One line, or drop the promise.

**m10 — Say what happens if Phase 5's dependency approval is refused.** Phases 6 and 7
proceed either way, but the scaffold then ships the contract with none of its enforcement
— which is exactly the difference between offansk and the three drifted projects. If the
runner is refused, the guide section in Phase 7 carries the "add a runner and these tests"
instruction, and the final report names the gap.

---

## 6. Assigned to no phase — the checklist

| Item | Why it cannot be left out | Suggested phase |
|---|---|---|
| Registration write (`users` insert + uniqueness refusal + who may call it) | M1 — closed membership admits nobody without it | new phase, before 3 |
| `convex/auth.config.ts` | M2 — `getUserIdentity()` is `null` without it | 3 |
| `convex/http.ts` + `auth.addHttpRoutes` | M2 — serves the JWKS the validation reads | 3 |
| `convex/tsconfig.json` + root `references` entry | 2c — otherwise no phase is typechecked | 1 |
| `convex codegen` step (and whether it can run in this repo) | 2c — Phases 2-6 reference modules absent from the committed `api.d.ts` | 1 |
| Deployment env (`JWT_PRIVATE_KEY`, `JWKS`, `CONVEX_SITE_URL`) + `.env.example` | M2/M7 — and an env change needs the user's yes first | 1, gated on approval |
| Expiry **check** at redemption | §3 behaviour 4 | 3 |
| Failure-counter cap / window / decay / scope | M4 | 3 |
| `beforeSessionCreation` liveness check | M3 | 3 |
| Per-IP limiting — implement or state the refusal | M8a | 2 |
| Deployment-ceiling alert | M8b | 2 |
| Re-issue replaces the prior challenge | m4 | 2 |
| Enumeration of the six library tables that cannot grow | m1 | 4 |
| `next-release-queue.md` | m8 | 4 or 7 |
| Migration note for the four other projects | m9 | 7 |

---

## 7. Doc/skill gaps surfaced

- **`docs/specifications/sign-in-identity.md` → *Request without a library write*.** It
  says `ConvexCredentials` "reaches a session without touching any of those tables" and
  stops there. It never says what it says at `server/types.d.ts:144-145` — that
  `createOrUpdateUser` is **not called at all** on a credentials path unless `createAccount`
  is. That omission is the direct cause of M3, and a copier reading the spec will place
  the membership gate in the callback exactly as the Plan did. Suggested addition, in the
  `ConvexCredentials` bullet: *"and the app's `createOrUpdateUser` is not called on this
  path — `server/types.d.ts` states the callback runs for a credentials provider only when
  `createAccount` is. The membership decision therefore lives inside `authorize`, and
  `createOrUpdateUser` stays defined only to keep the library's default user handling
  unreachable."*
- **Same spec, *Constant shape, and what it protects*.** It asserts the two halves without
  saying how constant latency is obtained, which is what let Phase 2 claim a property no
  implementation of this contract has ever had (2b). Suggested addition: name the
  branch-free-action-plus-scheduler shape as *the* mechanism, and say plainly that
  equalising work across branches is not achievable.
- **Same spec, *Anti-patterns this replaces*.** Add: *an index on the challenge's code
  hash.* It is the thing that makes a bare `?code=` redeemable, and every implementation
  that has one ends up defending it with a comment (M5).
- **task.md → *Defects found in the contract itself* #3.** Amend: `beforeSessionCreation`
  is not merely "considered and unused" in the credentials shape — it is the only
  in-transaction seam left, and the shape needs it.
- **Missing guide:** nothing in `docs/guides/` tells a copier that `convex/` needs its own
  `tsconfig.json` in the root solution, or that `_generated/api.d.ts` is committed and
  goes stale. Both bit this Plan. Phase 7's guide section is the natural home.

---

## 8. Questions for the user

1. **Does the registration write ship in this task?** Without it the scaffold's closed
   membership admits nobody (M1), but it is arguably T038 surface rather than T036's.
   *Default: yes, ship a minimal one in this task — a `systemMutation`-gated insert plus
   the uniqueness refusal, no admin UI.*
2. **May the task add `convex/tsconfig.json` and a third `references` entry to the root
   `tsconfig.json`?** It is the only way any phase's "Verifiability: typecheck" means
   anything (2c). *Default: yes — it is config, not a dependency.*
3. **The deployment env vars (`JWT_PRIVATE_KEY`, `JWKS`) and a `.env.example`** are an env
   change, which the work contract gates on your approval. *Default: do not touch env;
   Phase 7 documents what a copier must run (`pnpm exec convex run` / the library's own
   setup CLI) and the task reports the gap.*
4. **Phase 6: root-mount `AppProviders`, or mount Convex only under `/login`?** Root-mount
   takes the existing theme smoke-test down in a repo with no `.env*` (M7). *Default:
   mount under `/login` only, so the scaffold still boots on copy.*
5. **Per-IP limiting — implement (needs an `httpAction`) or record the refusal?** Scope
   asks for it; the spec calls it optional (M8a). *Default: record the refusal in the
   guide with the spec's reasoning; do not add an `httpAction` in this task.*
