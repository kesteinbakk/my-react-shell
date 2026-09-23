# Phase 8b — the scaffold's docs describe the backend that ships

**Status:** done, uncommitted. These are prose changes, so there was nothing to typecheck
and nothing was run.

**Files:** `docs/guides/auth.md` (rewritten), `docs/concept.md`, `README.md`,
`docs/guides/new-projects.md`. Nothing under `src/`, `convex/` or
`docs/specifications/` was touched, and no `.env*` file.

**Source of truth:** every statement was checked against `convex/*.ts` as it stands at
`ca3bac9`, plus the installed `@convex-dev/auth` 0.0.94 wherever the guide makes a claim
about the library. Where the Plan, a review and the code disagree, the guide follows the
code, and the disagreement is listed under *Findings*.

---

## 1. The kill-list: all eight passages, plus the stale import paths

| Passage (baseline §4) | Now |
|---|---|
| `auth.md` "ships the client seam only … written per project" | gone. *What ships* is one table covering both halves |
| `auth.md` "needs the Convex side configured … the seam covers only the React client wiring" | gone. The backend is described module by module |
| `auth.md` "ships **no UI**" | gone. The form under `src/auth/` and the `/login` harness route are named, and nothing more is claimed about them |
| `auth.md` `my-shell/auth/convex` / `my-shell/providers` paths, "optional peer" | gone. Snippets import `./providers` and `./auth/convex-auth` relative to `src/`. The optional-peer claim is dropped, and *Bring your own* now says replacing auth replaces both halves, naming the four `convex/` modules that import the library |
| `new-projects.md` *Sign-in* ("wire it from the spec") | rewritten: the copy inherits a working backend; both decisions are stated as already made and reversible; first-deploy rows; dev sign-in |
| `concept.md` module table row | "the client seam + Convex-auth default, and the sign-in backend in `convex/`" |
| `concept.md` *modules* list, auth bullet | two halves, the backend summarised, `sendCode` named as the one piece to fill in, links to the spec and the guide |
| `concept.md` *Stack* | "ships Convex Auth end to end — the client default behind the seam, and a closed-membership, one-time-code sign-in backend", and BYO replaces the backend too |
| `README.md` module list | seam plus backend, with a link to the guide |

Two small additions in the same files, both needed to keep them accurate. `concept.md`'s
opening sentence now says "auth seam and sign-in backend", and its harness paragraph names
the `/login` route. `README.md` gains a three-line pointer under *What's wired already*.

## 2. `auth.md`: what it covers, and where each item came from

| Required item | Section | Verified against |
|---|---|---|
| What ships, module by module; `users` is the only people table | *What ships* | every `convex/` file; `schema.ts` `users` docstring |
| Provider list is load-bearing: four properties, what flips, ticket | *The provider list is load-bearing* | `auth.ts` header; `crons.ts` unpruned enumeration; `signInGate.ts` header; library `signIn.js:13-24`, `types.d.ts:143-144` |
| Closed by default; open is an enumerated list; open never reads registration state, and why | *Closed membership, and switching to open* | see §3 |
| `createOrUpdateUser` ⟂ `afterUserCreatedOrUpdated`; unconditional throw | *`createOrUpdateUser`* | `auth.ts:67-106`; library `users.js:14-20` |
| `users` name fixed; a registry is keyed on `users._id` and holds no address `users` lacks | *`users`, and a registry beside it* | spec → *Registration is where `users` is written* |
| OAuth rule: both halves, and why each alone fails | *Adding an OAuth provider* | spec → *The account-takeover default*; library `users.js:21-27`. **`allowDangerousEmailAccountLinking` is read at exactly one site in 0.0.94 (`users.js:24`, inside the default handler)** — so the "callback alone" half is argued as the provider definition being safe on its own, not as a runtime gap. See Question 4 |
| Per-IP deliberately absent, and why | *Limits* | `signIn.ts:71-78`, `http.ts:30-47`, spec → *What bounds the tables* |
| Env contract, including the log flag and `SITE_URL` not required | *Environment* | `auth.config.ts:18-51`; `signIn.ts:168,220-226`; library `redirects.js:38` is reached only from `signIn.js:71` (e-mail/phone) and `index.js:188` (OAuth callback). `handleCredentials` never calls it |
| Guessing bound = product of two constants | *Limits* | `otpRedeem.ts:133` (`MAX_REDEEM_ATTEMPTS_PER_CHALLENGE = 5`), `signInGate.ts:102` (`MAX_SENDS_PER_ADDRESS_PER_WINDOW = 5`) |
| `convex/tsconfig.json`; committed `api.d.ts` | *TypeScript and codegen* | root `tsconfig.json` references; `convex/tsconfig.json` |
| First-deploy checklist | *First deploy* | §4 |
| Migration section, naming no project | *Moving an existing project onto this shape* | generic by construction |

Two sections go beyond the enumerated list. Both carry material the earlier phases handed
to this one:

- **Defining functions: `convex/gates.ts`** — the builder vocabulary, "`getAuthUserId` is
  not a gate", and the two tables never handed to a client. A copier's first new function
  needs this.
- **Operating it** — the operator commands (register, revoke, re-admit, admin flag, erase
  a member, erase an address), the two keys, the `_scheduled_functions` residual a privacy
  policy has to name, and the retention table. This is exactly what the Phase 5b report
  asked 8b to document.

## 3. The open-membership change list, re-derived from the shipped code

The design review's §2d list was written against a planned `resolveIdentity`, which does
not exist. Each item was checked against the shipped code:

| §2d item | Shipped reality | In the guide as |
|---|---|---|
| 1. `resolveIdentity` becomes find-or-create | no such function. The membership block is inside `otpRedeem.consumeSignInChallenge`, and the one insert site is `registration.registerMemberRow` | step 3: find-or-create in `consumeSignInChallenge`, with the insert as a new `registration.ts` function so the one-insert-module invariant holds, kept in the same mutation for the OCC read-set |
| 2. the gate loses its registration read | `signInGate.decideSignInRequest` steps 2–3 (`findMemberByEmail`, `signInGateVerdict`) | step 1, with the *why* from the amended spec: the relaxation's one condition, and the *welcome back* trap |
| 3. the outcome union narrows | `schema.ts` `signInOutcome`, whose own docstring says so | step 2 |
| 4a. add a bot gate | **the amended spec now says *not yet*.** The half-ceiling alert is the trigger (`ad32672`) | folded into step 4 as the alert that triggers it, **not** as an up-front addition |
| 4b. `users` dormancy rule | `crons.ts` says `users` is never pruned on a timer | step 6, plus a code-derived fact: `users` has no activity timestamp to measure dormancy on |

Two items are new, both derived from the shipped code rather than the review:

- **Step 4: the ceiling comes within a stranger's reach.** `withinDeploymentSendCeiling`
  logs on *every* refusal. Its docstring (`signInGate.ts:319-326`) says that is safe
  *only because* the registry step keeps strangers out. Open removes that step, so the
  log line becomes a flood a stranger can cause.
- **Step 5: mail deliverability.** The spec's section applies only under open sign-up.
  The shipped code has no suppression path, so the webhook (an `httpAction` with a shared
  secret, per `gates.ts:364-366`), the suppression table's retention, and its place in
  `memberRemoval.eraseAddressKeyedRows` all belong on the list.

The *what stays* line keeps the one-second pad. The spec allows open sign-up to drop
constant latency only for branches it lacks, and the open path still has `throttled` (and
the suppression check).

## 4. First deploy, and the release queue

There are four rows, each marked *before deploy* or *after deploy* so they drop straight
into the template's `When` column:

1. **Keys, before deploy.** `pnpm exec auth --prod`. `node_modules/.bin/auth` is the
   `@convex-dev/auth` 0.0.94 CLI (`dist/bin.cjs`), and it accepts `--prod`. I read its
   flow: it prompts for `SITE_URL` first, then generates the key pair. For the existing
   `auth.config.ts`, `auth.ts` and `http.ts` it prints its template and asks to continue.
   It never writes over them, because its matcher expects double-quoted imports and these
   files use single quotes. It leaves `convex/tsconfig.json` alone, since that file
   already has `Bundler` and `skipLibCheck`. The guide says to continue without pasting
   the template.
2. **`sendCode`, before deploy.** The contract comes from `signIn.ts:129-143`, the mail
   rules from `signIn.ts:206-211` and the spec.
3. **First admin, after deploy.** `registration:registerMember` with the args read from
   `registration.ts:326-336` (`email`, `isAdmin` required; `name` optional). The check
   step uses `useConvexAuth().isAuthenticated`. I verified in
   `convex/dist/esm/react/ConvexAuthState.js:84-91` that it turns true only when the
   backend reports it accepted the token, so it really does prove the JWKS route and the
   trust config.
4. **Alerts, after deploy.** Exact strings: `[sign-in] DEPLOYMENT SEND CEILING TRIPPED`
   (`signInGate.ts:333`) and `[sign-in] the code could not be sent` (`signIn.ts:347`).
   Also, as worth matching: `[sign-in] request refused behind the constant boundary`
   (`signIn.ts:465`) and `[sign-in] the code did not redeem` (`otpRedeem.ts:396`). The
   step also tells the copier to update the `signInGate.ts` paragraph the code asks to be
   updated when the rule is wired.

`new-projects.md` says these are the copy's first `next-release-queue.md` rows, and that
the copy creates that file. It points at `auth.md` rather than restating the rows, so
there is one source to keep correct. No `next-release-queue.md` was created here, per
the brief.

## 5. One fix outside the auth prose

`README.md`'s section *The kit is `link:`-wired here — permanently* and its *Repo setup*
paragraph said this repo commits `"@kesteinbakk/my-kit": "link:../my-kit"` and that the
pre-commit hook allows it by name. Both are false: `package.json` carries the registry
range `^2.0.0`, `.githooks/pre-commit` has no exception, and `concept.md` → *Distribution*
and `docs/guides/distribution-model.md` both say the opposite. It was a single-answer
factual fix in a file I own, so I rewrote the section to *The kit comes from the
registry* and removed the non-existent allowance. I stated no version number, so the
README cannot go stale on the next kit bump.

---

## Findings — outside this phase's files, not edited

1. **The spec now contradicts the shipped constant-latency mechanism.** After Phase 8a,
   `sign-in-identity.md` → *Constant shape* names the branch-free action plus scheduler
   hand-off as *the* mechanism, and says *"An action that awaits its decision mutation
   does not have the property whatever its comment says."* The shipped
   `requestSignInCode` awaits `openSignInAttempt` and pads to a one-second floor — the
   option (a) the task ratified under *Assumptions taken*. The guide documents what the
   code does: padding, the floor, and the overrun residual. Reconciling the spec is not
   this phase's (the brief forbids editing it).
2. **Task-process text remains in four shipped files**, despite `ca3bac9`:
   `auth.config.ts:15` ("ships in the same phase"), `http.ts:32` ("The task's scope
   asked…"), `memberRemoval.ts:38` ("the task's own … paragraph"), `signIn.ts:317`
   ("named as a residual in the phase report").
3. **`registration.ts` `setMemberActive` docstring is stale.** Its block *"THE SECOND
   HALF IS OWED, AND IS NOT IN THIS FILE"* (`:356-380`) says `invalidateSessions` cannot
   be wired because `gates.ts` has no system-action builder and codegen is stale. Both
   are now false: `memberRemoval.revokeMemberAccess` ships the second half. The module
   header also still cites `types.d.ts:144-145`, which Phase 8a corrected to `143-144`.
4. **`src/auth/convex-auth.tsx:8-10` and `src/providers/index.ts:8-10` say the client
   module is the only place the app imports `@convex-dev/auth`**, and that swapping auth
   "touches nothing else". Four `convex/` modules now import it. `src/` was off-limits
   this phase.
5. **`.claude/skills/react-framework/SKILL.md` (synced from dev-docs) is superseded for
   copies of this scaffold.** Its Convex Auth non-negotiable tells a new project to wire
   sign-in from the spec with a "lookup-only `callbacks.createOrUpdateUser`" and "two
   gated app actions". A copy now inherits a backend where the callback is a throw and
   the decision lives in `authorize`. Skills are never edited locally, so this needs a
   `~/Developer/dev-docs/proposals/` entry. The `my-shell-master` agent description
   ("providers, auth seam, …") is incomplete in the same way.
6. **`docs/guides/distribution-model.md` says the committed kit spec is `^0.5.1`**, but it
   is `^2.0.0`. Not my file.
7. **The `sendCode` example in `signIn.ts:202-204` calls `requireEnv`**, and no such
   helper exists under `convex/`. A copier who pastes it gets a compile error, which is
   harmless but untidy.
8. **The task's *Follow-ups* item "`signIn.ts` has not been migrated onto `publicAction`
   / `systemAction` — deferred → Phase 8b" is already done.** `signIn.ts:90` imports
   both from `gates.ts`, and its header says every function declares its audience
   there. The row can be closed; the brief scoped me to the 8b status row only, so I left
   it.

## Questions — each has the default I took

1. **Keep the `README.md` link-section fix (§5)?** *Default: yes.* It is a single-answer
   correction in an owned file, and reverting it restores a false statement.
2. **Key provisioning via `pnpm exec auth --prod` (the library's pinned CLI) rather than a
   project script?** *Default: the CLI.* It is already installed at the pinned version,
   generates the pair together, and writes nothing over the shipped files. Its only cost
   is a `SITE_URL` prompt, which the guide explains.
3. **Bot gate in the open-membership list: "not yet", per the amended spec, rather than
   "add", per the design review?** *Default: follow the spec.* The half-ceiling alert is
   the trigger, and the list says so.
4. **The OAuth "callback alone is insufficient" argument.** In 0.0.94 the linking flag is
   read only by the default handler, which a defined callback bypasses entirely. So the
   guide argues the flag's necessity as keeping the provider definition safe if the
   callback is ever removed, falls through, or is copied without it — not as a live
   runtime gap. *Default: that framing,* because it is the true one. If the spec's
   "necessary and not sufficient" was meant to claim more, the spec needs the reason
   added.
5. **Two sections beyond the brief's list** (*Defining functions*, *Operating it*).
   *Default: keep.* The first is what a copier's first new function needs; the second is
   the Phase 5b hand-off.
