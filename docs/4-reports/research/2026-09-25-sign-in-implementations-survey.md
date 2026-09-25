# Sign-in implementations on `@convex-dev/auth` — which need a redesign

**Type:** research
**Date:** 2026-09-25
**Agent:** code-investigator
**Scope:** every sign-in built on `@convex-dev/auth` in `evaluation`, `ikomm-aksjer`, `keels-react`, `konk-offansk`, `kons-ev`, `mini-competitions`, `offansk`, `private-projects/husplan` and `rsornaments`, measured against `docs/specifications/sign-in-identity.md` and this repo's `convex/`.

---

## Summary

**Redesign: `keels-react`, `kons-ev`, `ikomm-aksjer`, `mini-competitions`.** All four use the library's own e-mail provider with the eligibility gate in the library's callbacks. That shape writes identity rows and a live code before the gate runs, and it makes the request slower for members than for strangers. `ikomm-aksjer` chose and documented this design, sweeps the rows it leaves and is on 0.0.95, so it is the least urgent of the four. `mini-competitions` is a paused rollback deployment: retire it rather than redesign it.

**Targeted fixes: `offansk` and `husplan`.** `konk-offansk` and `evaluation` take `offansk`'s verdict, because neither has a backend of its own. `offansk` has the ticketed shape the spec describes, but three things are still open:
- a lockout of any member at the redemption step
- the 0.0.94 bare-code oracle
- a request path that is faster for strangers than for members

`husplan` accepts a code on its own, with no address: its Auth.js `Resend` provider has no `authorize`.

**Sound: `rsornaments`.** Its OAuth setup is exactly what the spec asks for. Its mailed-code sign-in is the credentials shape with an app-owned challenge. It departs from the spec in three places, and each departure is documented.

**The one fact that affects the most projects.** On `@convex-dev/auth` 0.0.94 and 0.0.92, calling `auth:signIn({ params: { code } })` without an e-mail reveals whether a guess matches any live code. Nothing counts these guesses and nothing consumes the code (L1 below). Several projects also let a stranger create a live code that is never mailed to anyone (L3). Together these make a 6-digit code guessable, limited only by how fast Convex answers calls. `ikomm-aksjer` found this itself (its B003) and fixed it by upgrading to 0.0.95. Every other project that verifies codes through the library is still on 0.0.94 or older.

## Context

Everything here comes from reading source on each project's primary checkout, on `main`. No build, test, typecheck, dev-server or Convex command was run, and no deployment's env values were read. So the actual prod state (which flags are armed, what is deployed) is inferred from the repos' own docs, never observed. Library claims are grounded in each project's installed `node_modules/@convex-dev/auth`: 0.0.94 everywhere, except `kons-ev` (0.0.92) and `ikomm-aksjer` (0.0.95).

**`offansk.worktrees/t211-sign-in-door` does not change the verdict.** Branch `wt/t211-sign-in-door` has no commits beyond its merge base and a clean tree; `main` is 50 commits ahead. What exists is a plan (`offansk/docs/2-tasks/T211-sign-in-door-hardening/task.md`), still at the baseline phase. It aims at the redemption lockout (L2). It weighs three options, (A) (B) (C), and asks the owner to choose. It does not touch request timing or the bare-code path, and it leaves open whether a correct code posted directly to the library is an accepted residual (its question 3). If it lands, it narrows reason 1 of `offansk`'s verdict, nothing more.

**None of the surveyed projects pads its request path.** No sign-in module in any of them calls `setTimeout` or sleeps. So none of them has the concurrency cost described in C: a waiting action holds one of the deployment's action permits. This scaffold's own reference does pad (`convex/signIn.ts:420` — a 1 s floor), and T039 is replacing that. See *Adopt or port* below.

---

## Library behaviour the verdicts depend on

**L1 — The bare-code path is an oracle on 0.0.92 / 0.0.94.** `auth:signIn` with `params.code` and no provider goes straight to `verifyCodeAndSignIn` (`dist/server/implementation/signIn.js:13`).
- With no `params.email`, `identifier` is `undefined` (`mutations/verifyCodeAndSignIn.js:22`). The rate-limit check (`:24`) and the failure count (`:34`) are then both skipped.
- The code is looked up by hash across all live codes. On a hit the row is deleted (`:75`), and then the provider's `authorize` runs (`:106-107`).
- The `Email()` default `authorize` throws when `params.email` is missing (`dist/providers/Email.js:37-45`). That rolls back the whole `auth:store` mutation, so the code survives and the action throws.
- On a miss, the call returns `{ tokens: null }`.

So **throw on a hit, `null` on a miss**, with no counting and no consumption. Two things make this worse:
- Every other rejection that follows `authorize` (for example a missing ticket in `offansk`'s callback) is also a throw, so it is distinguishable in the same way.
- A provider with **no** `authorize` turns a hit straight into a session. That is Auth.js's `Resend`: `husplan/node_modules/@auth/core/providers/resend.js` defines none.

**0.0.95 closes it.** Its `verifyCodeOnly` catches the `authorize` throw and returns `null` (`ikomm-aksjer/node_modules/@convex-dev/auth/dist/server/implementation/mutations/verifyCodeAndSignIn.js:113`), and it deletes the code only once every check has passed (`:123`). A hit and a miss now look the same, and neither consumes the code.

**L2 — The library's limiter can be used to lock a member out.** The bucket is keyed on the address the caller names (`verifyCodeAndSignIn.js:22`). When the bucket is empty, the function returns `null` **before** it verifies anything (`:24-30`), so the member's correct code is refused as well. `offansk` T211 works out the numbers: one wrong code every ~12 minutes keeps the bucket at zero. This applies to every project whose redemption goes through `verifyCodeAndSignIn`: `offansk`, `mini-competitions`, `kons-ev`, `ikomm-aksjer`, `keels-react` and `husplan`. It does not apply to `rsornaments`, whose credentials redemption never enters that function.

**L3 — A gate in the send callback leaves a live code that nobody was mailed.** `signIn.js:62` commits `users`, `authAccounts` and the hashed code (`createVerificationCode.js:26,31`) before `sendVerificationRequest` runs (`signIn.js:79`). So whenever the callback decides not to send — the address is ineligible or throttled — the code row still stands until it expires. Where the declined address is a registered member, a stranger has created a live code that the member never sees. With L1 that code can be found; with the member's address it can then be redeemed.

**L4 — `authRateLimits` grows at a stranger's pace.** A failed verify that names an identifier inserts a row (`rateLimit.js:19`). Only a success deletes it. A stranger can therefore create one row per invented string.

---

## Per project

### offansk — targeted fixes

Closed membership. `users` is the registry, and the sign-in gate checks: approved, active, organisation active, and domain still owned. Providers (`convex/auth.ts:76`):
- `ResendOTP`, the library's `Email()`: 8 digits, 10 minutes
- `OtpRedeem`: credentials, wrapping the library's verify
- `Handoff`: credentials, a one-shot ticket from the hub
- `dev-login`: registered only when the env flag is set, and lookup-only

| Item | Finding | Evidence |
|---|---|---|
| A | **No early `users` write.** `createOrUpdateUser` only looks rows up, consumes a request ticket first and runs the gate. The `authAccounts` row and code are created only for a gated, budgeted member, which the spec allows as the challenge. No sweep, and none needed. | `convex/signInGate.ts:533-583` (ticket at `:544`, lookup `:550`, gate `:554`, no insert) |
| B | **Closed.** Both request and redeem need a ticket for the matching step, and the check is positive: no ticket means a throw. Only `signIn.ts` mints tickets. `otp-redeem` mints a redeem ticket for any address a caller names, but that ticket only admits the redeem step. | `signInGate.ts:443-472`; `signIn.ts:179`, `:203-210`; `otpRedeem.ts:145` |
| C | **Timing oracle; no padding.** `requestSignInCode` waits for `openSignInAttempt`, which looks up `users` (`signIn.ts:151`) and runs the multi-row gate — including a full read of `organisations` (`signInGate.ts:159`) — plus the budget reads. Only on a hit does it also clear the failed-verify bucket, mint a ticket and schedule the send (`signIn.ts:178-180`, `:330`). It then returns at whatever latency that took (`:308-352`). Its own spec copy claims the answer is identical "in value, **in latency**" (`docs/specifications/sign-in-identity.md:221`). The code does not deliver that. | as cited |
| D | The scheduled send carries the member's normalised address and the locale, and **no code**. The library mints the code inside `api.auth.signIn`. Addresses land in `_scheduled_functions` only for members who got a send. | `signIn.ts:330-333`, `:251-264` |
| E | **Guessing is not capped by the app.** With the address named, the library limiter bounds guessing, and the send path clears it (`signIn.ts:112-121`, `:178`). But the limiter is still the L2 lockout lever through the public `otp-redeem`: T211 records this as High and open against a production procurement. The `redeem-failed` row the app writes (`otpRedeem.ts:185-188`) is never read by any decision. On 0.0.94 the bare path (L1) tests guesses against every live 8-digit code with nothing counting them. The provider-header claim that the default `authorize` "closes the bare `?code=` redemption path" (`ResendOTP.ts:23-29`) is true for *minting a session* and false for *learning the code*. Consumption is atomic and single-use, and expiry is checked, all by the library. | as cited; L1, L2 |
| F | `noValidate` on the request form, with no client-side check. The server checks the shape (`isSignInAddress`, `signInGate.ts:182-186`), so this is UX, not a hole. | `src/auth/SignIn.tsx:179` |
| G | Everything a stranger can grow is pruned by one nightly pass: `signInAttempts`, `signInTickets`, `authRateLimits`, `authVerifiers`, `sessionHandoffs`. But each run deletes at most **512 rows per table** and never continues itself, so a stranger inventing addresses (`signInAttempts`, L4 `authRateLimits`) can grow them faster than the prune removes them. The reference re-schedules itself (`my-shell/convex/crons.ts:211,261,383`). | `signIn.ts:68`, `:391-476`; `crons.ts:38-43` |
| H | Closed. Mailed code plus two credentials doors. No OAuth. | `auth.ts:76` |

**Verdict: targeted fixes.** The model is right: no identity before proof, the second front door closed by a step-scoped ticket, a closed set of callback branches, and a bounded attempt record. The reasons, most severe first:
1. **Redemption is bounded only by the library.** That limiter is a live lockout lever (L2), and on 0.0.94 the bare path is an uncounted code oracle (L1).
2. **The request is faster for strangers than for members**, contradicting the project's own spec.
3. **The prunes can be outrun.**

Upgrading to 0.0.95 closes L1; it is a dependency change, so it needs the owner's approval. The lockout fix may not stay small. T211's own baseline shows that no guard placed in front of the library's verify closes it. An app-side cap next to the library's verify runs in a different transaction, so parallel guesses slip past it. The reference's app-owned challenge closes the lockout, guessing and the bare path in one move, but it means retiring `ResendOTP` and the ticket.

**Adopt or port: port.** The gate spans organisation, approval and domain ownership, and one backend serves three apps with locale and handoff. Take the reference's credentials-only redemption and its request mechanism. Keep `offansk`'s gate.

### konk-offansk and evaluation — `offansk`'s verdict, via `offansk`

Neither deploys functions. `konk-offansk/docs/concept.md:44-70` says so: `convex/` there is a read-only mirror, and the deployment is `offansk`'s. `evaluation/docs/concept.md` ("a CONSUMER of OffAnsk's shared Convex deployment") says the same. Both call `signIn.requestSignInCode` and then `signIn('otp-redeem', …)`:
- `konk-offansk/src/auth/SignIn.tsx:45,122`
- `konk-offansk/src/routes/portal/login.tsx:46,119`
- `evaluation/src/components/auth/SignInContainer.tsx`

Every backend reason above applies unchanged, and the fixes land in `offansk`. The only surface each app owns is **F**: `noValidate` with no client-side check (`konk-offansk/src/auth/SignIn.tsx:190`, `src/routes/portal/login.tsx:160`; `evaluation/src/components/auth/SignIn.tsx:200`). konk's mirror differs from `offansk`'s current `signIn.ts`, `signInGate.ts` and `otpRedeem.ts` because it lags. It is not what runs. **Adopt or port: not applicable — these apps consume `offansk`'s backend.**

### mini-competitions — redesign (a paused rollback: retire it)

Closed membership: a staff domain, an `appUsers` registry and vendor bid handlers. Providers (`convex/auth.ts:19`):
- `ResendOTP`: `Email()`, **6 digits**, 10 minutes
- `ResendVendorOTP`: `Email()`, 8 digits, 15 minutes
- `DevLogin`: registered only when the env flag is set

| Item | Finding | Evidence |
|---|---|---|
| A | **`users` + `authAccounts` + code for every address typed, before proof.** No `createOrUpdateUser` is defined, so the library's default inserts (`users.js:74`). `afterUserCreatedOrUpdated` only patches flags and never throws. Eligibility is checked in `sendVerificationRequest`, after the writes. **No sweep.** | `auth.ts:29-75`; `ResendOTP.ts:80-89`; `crons.ts` (no users sweep) |
| B | No app front door: the UI calls `signIn('resend-otp' \| 'resend-vendor-otp')` directly. No ticket. | `src/auth/SignIn.tsx:57,74` |
| C | For an eligible address the library action waits on the Resend call; an ineligible one returns straight away. That is a timing oracle on membership. No padding. | `ResendOTP.ts:80-100` |
| D | Nothing is scheduled. | — |
| E | Library limiter only (5/h, `auth.ts:20`). On 0.0.94, L1 applies with **6-digit** buyer codes. L3 lets a stranger create silent live codes for members: a throttled buyer, or a buyer's address on the vendor door, which drops staff and non-bid-handlers after the code exists (`ResendVendorOTP.ts:58-66`). | L1, L3 |
| F | `noValidate`. | `src/auth/SignIn.tsx:131` |
| G | `otpSends` is pruned. **`users`, `authAccounts` and `authRateLimits` are not.** | `crons.ts:42-92` |
| H | Closed; mailed codes only. | — |

**Verdict: redesign.** The reasons, most severe first:
1. 6-digit codes, the L1 oracle and stranger-created silent codes add up to brute-force-then-redeem.
2. Identity rows are written for every typed address, and nothing sweeps them.
3. The request is slower for members than for strangers.

`docs/concept.md` records the cutover of 2026-09-15: `mini.offansk.no` now redirects to `konk.offansk.no`, and deployment `acrobatic-echidna-273` is paused as the rollback. **Nobody uses this sign-in today. The right action is to retire it, and never to un-pause it as it stands.** **Adopt or port: not applicable. If it were ever revived, port** — two audiences with a domain-granted staff tier.

### kons-ev — redesign

Closed membership: `@ikomm.no` plus the `invitedUsers` allowlist. On library **0.0.92**. Providers (`convex/auth.ts:20`):
- `ResendMagicLink`: Auth.js `Resend`. Admin-minted links, mail off by default.
- `ResendOTP`: `Email()`, 8 digits, 15 minutes
- `DevLogin`: registered only when the env flag is set

| Item | Finding | Evidence |
|---|---|---|
| A | **The gate is a throw in `afterUserCreatedOrUpdated`** — the spec's named anti-pattern. For an uninvited address the throw rolls the rows back. For an **invited** one, the library's default inserts a `users` row at the request step, before proof (`users.js:74`). There is no sweep: an invited person's row simply exists from their first request. | `auth.ts:23-41` |
| B | **The second door is open and answers differently.** The UI goes through `otp.requestLoginCode`, which answers `{ ok: true }` on every branch. But `auth:signIn({ provider: "resend-otp", params: { email } })` called directly throws for an uninvited or off-domain address (`auth.ts:32,40`; `ResendOTP.ts:76,86`) and returns `started` for an invited one. That is an enumeration oracle. | as cited; `otp.ts:76-131` |
| C | `requestLoginCode` checks invitation and returns at once for an uninvited address (`otp.ts:105-106`). For an invited one it waits on a nested `auth:signIn`, which includes the Resend call (`otp.ts:119`, `ResendOTP.ts:99`). That is a large timing oracle. No padding. | as cited |
| D | Nothing is scheduled. But **a live magic-link URL** is stored in `pendingLoginLinks` (`ResendMagicLink.ts:64`) by any direct `auth:signIn({ provider: "resend", … })` for an invited address. It is a 24 h bearer credential, cleared only by the next `generateLink`, with no prune. | `userAdmin.ts:39-71`, `:231-234` |
| E | Library limiter only (5/h). L1 applies on 0.0.92 (same shape: `verifyCodeAndSignIn.js:22,71,97-98`). **L3:** `checkAndRecordOtpRequest` throws its rate limit *after* `createVerificationCode` has committed the code, so a throttled invitee has a live code that was never mailed. | `ResendOTP.ts:91`; `otp.ts:29-56` |
| F | `noValidate`. The server's only shape check is the domain suffix plus an exact allowlist match — sufficient. | `src/SignIn.tsx:109` |
| G | **No `crons.ts` at all.** `authRateLimits` (L4) and `pendingLoginLinks` are never pruned. `otpRequests` is pruned only for the address being requested. | `convex/` listing |
| H | Closed. OTP, admin-minted magic link, and dev-login. No OAuth. | — |

**Verdict: redesign.** The reasons, most severe first:
1. The L1 code oracle on 0.0.92, plus silent live codes for throttled invitees.
2. The direct `auth:signIn` is an enumeration oracle that sidesteps the constant-shape UI action, and the UI action itself is a timing oracle.
3. The gate is the after-hook anti-pattern, so identity rows exist before proof.

The admin-minted magic link — a credential minted for somebody else — is the shape `offansk` retired (`offansk/convex/auth.ts:67-75`). Keeping it is a separate decision for the owner.

**Adopt or port: port, and a close one.** It is closed membership with one flag-like registry, which is what the scaffold is. The difference: the registry is `invitedUsers`, kept beside `users` and keyed on address. The spec asks for it to be keyed on `users._id`, or folded into `users`.

### ikomm-aksjer — redesign (a deliberate design; the least urgent)

Closed membership: an `appUsers` registry plus `@ikomm.no`. On library **0.0.95**. Providers (`convex/auth.ts:39`):
- `ResendOTP`: `Email()`, **6 digits**, 10 minutes
- `DevLogin`: registered only when `DEV_AUTH_BYPASS === "1"`

| Item | Finding | Evidence |
|---|---|---|
| A | **Rows for every typed address, on purpose, and swept.** The after-hook returns silently on `type === "email"` (`auth.ts:84-88`). It stopped throwing there because the throw was the B002 enumeration oracle. So `users`, `authAccounts` and a hashed code are written for every address, which the code says itself (`ResendOTP.ts:23-27`). `authSweep.sweep` runs hourly. It deletes identities **never verified** and older than 24 h, and spares any row with a verification mark, a live session or a live code. It is keyset-paginated and continues itself. The spec rejects this design ("A cron that deletes never-verified `users` rows"). **The weight on the other side:** here `users` is not the registry. Authority comes from `appUsers`, checked by `requireAccess` on every call and by the after-hook on verification. So a swept row never carried authority, and the discriminator cannot delete a real person. | `authSweep.ts:11-67`, `:257`; `crons.ts:24` |
| B | No app front door: the UI calls `signIn('resend-otp')` directly (`src/auth/SignIn.tsx:64,84`). No ticket. The response is now uniform. | as cited |
| C | **A timing oracle this shape cannot close cheaply.** `claimOtpSend` reads the registry, and only for a member does the library action then wait on Resend (`ResendOTP.ts:81-92`). The file header says "an attacker therefore learns nothing about who has access". That is true of the answer and false of the clock. With the library's `Email()` provider, the code exists only inside `sendVerificationRequest`. Making the request constant-time therefore means either scheduling the send with the code as an argument (D) or padding (C). No padding today. | as cited |
| D | Nothing scheduled carries an address or a code. The sweep continues with a `_creationTime` cursor only. | `authSweep.ts:294` |
| E | 0.0.95 closes L1: the owner approved the upgrade and released it 2026-09-14 (bug index B003, resolved). Guessing with an address named is bounded by the library limiter (`VERIFY_ATTEMPTS_PER_WINDOW = 5`, `auth.ts:53`, `model/access.ts:104`), which is still the L2 lockout lever. L3 silent codes still exist, but with no oracle they cannot be found. Consumption is atomic and single-use, and expiry is checked, by the library. | as cited |
| F | `noValidate`. | `src/auth/SignIn.tsx:132` |
| G | The sweep prunes `authRateLimits` and `otpSends` (`authSweep.ts:80`, 200 per run), and the users sweep continues itself. But the two table prunes run only on the first page of each hourly run, never on continuations, so under a pure L4 flood `authRateLimits` drains at about 4,800 rows a day. | `authSweep.ts:273-275`, `:294` |
| H | Closed; mailed codes only. No OAuth. | — |

**Verdict: redesign, least urgent.** The reasons, most severe first:
1. **The request path leaks membership through timing**, and this shape cannot fix that without trading into D or C.
2. **Identity rows before proof**, swept afterwards — reasoned and currently safe, but the spec's named anti-pattern.
3. **The L2 lockout lever** on the only thing that bounds guessing.

If the owner keeps this design, (1) and (3) should be recorded as accepted risks rather than left as the unstated gap behind "learns nothing". **Adopt or port: port, and a close one** — closed membership, one registry, one mechanism. The same `appUsers` versus `users` registry question as `kons-ev`.

### keels-react — redesign

Closed membership: an `appUsers` registry. On 0.0.94, with a prod deployment (`projects.toml`: `convex_prod = "write"`). Providers (`convex/auth.ts:22`):
- `ResendOTP`: `Email()`, **6 digits**, 10 minutes
- `DevLogin`: registered only when the env flag is set

This is `ikomm-aksjer`'s shape **without its sweep, its prunes or its library upgrade.**

| Item | Finding | Evidence |
|---|---|---|
| A | Rows for every typed address: the after-hook is silent on `type === "email"`. **No sweep.** | `auth.ts:25-31`; no `crons.ts` |
| B | No app door (`src/auth/SignIn.tsx:37,53`). No ticket. | as cited |
| C | Only for a member does the action wait on Resend (`ResendOTP.ts:57-66`): a timing oracle. No padding. | as cited |
| D | Nothing is scheduled. | — |
| E | **L1 on 0.0.94 with 6-digit codes, plus L3.** A stranger can request past a member's 5-per-hour budget (`model/access.ts:56,84`). After that each request writes a fresh, unmailed live code for that member. It can be found through the bare path and redeemed with the member's address. The only bound is Convex's action throughput. As an estimate, not a measurement: at ~1,000–2,000 calls a second, the 10⁶ space is covered in roughly one 10-minute code lifetime. The L2 lockout lever also applies. | L1, L3 |
| F | `noValidate`. | `src/auth/SignIn.tsx:102` |
| G | **Nothing is pruned**: `users`, `authAccounts`, `authVerificationCodes`, `authRateLimits`, and `otpSends` beyond the address being requested. | no `crons.ts` |
| H | Closed; mailed codes only. | — |

**Verdict: redesign.** The reasons, most severe first:
1. A practical route to brute-force a member's code and then redeem it: 6 digits, the L1 oracle, and silent codes a stranger can create.
2. Identity rows for every typed address, never swept, and no retention on anything the login surface grows.
3. The request is slower for members than for strangers.

The fastest partial mitigation is 0.0.95, which removes (1)'s oracle; it needs the owner's approval. The design still needs (2) and (3). **Adopt or port: port, very close to a copy** — closed membership, one registry, one mechanism. It differs only in the `appUsers` registry.

### husplan — targeted fixes

Membership is set by env: `SIGNUP_MODE` is `allowlist` (the address list in `ALLOWED_EMAILS`) or `open`, fails closed when unset, and is enforced in one place (`convex/lib/signup.js`). The release queue puts prod on `allowlist` with two addresses (`docs/next-release-queue.md:36`, still *pending*). Surveyed on `main`. `.claude/worktrees/my-kit-shell-app` has an identical backend (`auth.js`, `signup.js`) and a new React form.

Providers (`convex/auth.js:81`):
- `resend-otp`: Auth.js `Resend`, 8 digits, 15 minutes
- `dev-bypass`: credentials, **always registered**, gated on a secret
- `dev-login`: registered only when the env flag is set, and lookup-only

| Item | Finding | Evidence |
|---|---|---|
| A | `createOrUpdateUser` gates, then **inserts `users` at the request step** for an admitted address (`auth.js:86-95`). A refusal throws and rolls back, so under `allowlist` no stranger's row is written. But an allowlisted person's row predates their proof. Under `open`, every typed address becomes a `users` row with no sweep: that mode would need a redesign. | as cited |
| B | No app door. The client calls `api.auth.signIn` directly (`src/auth.js:96`). No ticket. The response for a refused address is different, and the UI says so on purpose ("har ikke tilgang", `src/auth.js:98-99`). For a two-person private app this is a UX choice, not an oversight. | as cited |
| C | The gate is env-only, so no database read decides the answer. The answer already differs by shape (B). No padding. | — |
| D | Nothing is scheduled. | — |
| E | **A code alone signs you in.** Auth.js `Resend` has no `authorize` (`node_modules/@auth/core/providers/resend.js`). So `auth:signIn({ params: { code } })` hitting any live code runs the callback with the code owner's address (`verifyCodeAndSignIn.js:112`), which passes the allowlist, and returns a session. There is no limiter (L1, worst form). **No per-address send budget:** `sendVerificationRequest` checks the allowlist and sends (`auth.js:31-47`). Anyone who knows an allowed address can re-issue that person's code at will, and mail-bomb them while doing it. Minor: `b % 10` over bytes (`auth.js:22`) skews the digits very slightly. | as cited |
| F | The field is `kind: 'text'`, with no shape check. Under `allowlist`, an exact allowlist match is the check. The worktree form uses `type="email"`. | `src/auth.js:90` |
| G | No `crons.js`. `authRateLimits` (L4) is not pruned. | `convex/` listing |
| H | Allowlist (intended) or open. Mailed code only. `dev-bypass` is present in every deployment and guarded only by `DEV_BYPASS_SECRET` being absent (`auth.js:55-77`). `code-craft.md` prefers a provider that is *absent* unless armed. The release queue reads back that the secret is unset on prod. | as cited |

**Verdict: targeted fixes** — for the `allowlist` mode it is built for. The reasons, most severe first:
1. **A code alone redeems, uncounted.** Fix: build the provider with `@convex-dev/auth/providers/Email` (default `authorize`) or supply an address-matching `authorize`, and move to 0.0.95.
2. **No send budget.** Fix: a per-address cooldown and cap.
3. **`dev-bypass` always registered.** Fix: register it only when an env flag is set, or delete it now that `dev-login` exists. A prune for `authRateLimits` is also missing.

Running in `open` mode would turn this into a redesign, because of the `users` write at the request step. **Adopt or port: port** — plain JS, a vanilla client that stores its own tokens, and an env allowlist instead of a registry table.

### rsornaments — sound

Open membership. Providers (`convex/auth.ts:676-697`):
- Google OAuth
- `email-otp`: credentials, constructed only when `EMAIL_OTP_ENABLED === 'true'`. `docs/concept.md:389` says it is lit on both deployments.
- `dev-login`: registered only when the env flag is set

| Item | Finding | Evidence |
|---|---|---|
| A | **None.** Requesting a code writes an `otpChallenges` row only. `users` and `authAccounts` appear through `createAccount` after redemption (`emailOtp.ts:1239`), which runs `createOrUpdateUser` (`auth.ts:642-673`). | as cited |
| B | No library e-mail or phone provider is registered, so there is no second door. No ticket — correctly, per the spec. | `auth.ts:676-697` |
| C | Registration is never read on the request path, so there is no membership oracle. The gate is waited on, so the **cooldown bit** is timeable. This is documented as accepted, with the reason (calibrating it means mailing the victim a real code) and the one-line alternative (`emailOtp.ts:59-69`, `:119-150`). The spec asks for constant latency across `throttled` even under open sign-up; this is a reasoned, low-value residual. No padding. | as cited |
| D | **The scheduled send carries the address and the plaintext code** (`emailOtp.ts:562-566`; `sendChallengeCode` args `:856-861`) for every granted send. Documented as a trade (`emailOtp.ts:91-117`): the challenge and the scheduled mail commit together. The reference avoids it by minting inside the scheduled action (`my-shell/convex/signIn.ts:300-332`). The exposure is to people who can read `_scheduled_functions`, which here means the deploy-key holder, for a code that is single-use and lives 10 minutes. | as cited |
| E | **App-bounded and atomic.** `redeemChallenge` does read, expiry, constant-time compare, decrement (5 attempts) and burn in one mutation, and returns rather than throws, so the decrement commits (`emailOtp.ts:654-730`). The library limiter is not on this path, so L2 does not apply. Budgets: per address 4 an hour and 10 a day; per deployment 40 an hour and 150 a day, with an operator alert at half (`otpConfig.ts:35-131`). | as cited |
| F | `noValidate`, but the client runs the **server's own** normaliser and shape check before calling (`src/auth/SignInDialog.tsx:375-379`). That meets the intent. | as cited |
| G | Nightly `pruneAuthTables` covers `authVerifiers`, `authVerificationCodes`, `authRateLimits` (L4), `otpChallenges` and `otpAttempts`. `otpAttempts` and `otpChallenges` are bounded on the way in. **`authRateLimits` and `authVerifiers` can be grown by a stranger at request rate, and each run deletes at most 512 rows with no continuation**, so a flood can outrun the prune. | `authPrune.ts:177,224-305`; `crons.ts:41-45` |
| H | Google: `allowDangerousEmailAccountLinking: false` (`auth.ts:692`) and a `profile()` that passes `email_verified` through (`:197-205`, `:695`). `createOrUpdateUser` keys on `(provider, providerAccountId)` via `existingUserId`. Adoption needs proof on both sides (`findAdoptableUser`, `:362-390`). The profile is re-stamped on every sign-in (`:591-596`), and an admin-row adoption alerts the owner (`:453-461`). This matches the spec's OAuth section point for point. | as cited |

**Verdict: sound.** Three deviations remain, all documented and all low:
1. **D:** a live code sits in `_scheduled_functions`.
2. **G:** library-table prunes that can be outrun.
3. **C:** the one-bit cooldown timing.

Only (2) is undocumented as a trade; it needs a self-continuing prune. **Adopt or port: not applicable.** It already runs the credentials shape, open-membership variant, which the scaffold does not ship.

---

## Verdicts

| Project | Verdict | Top reasons (most severe first) | Adopt or port |
|---|---|---|---|
| offansk | **Targeted fixes** | Redemption bounded only by the library: L2 lockout, open per T211 High; L1 bare-code oracle on 0.0.94 · request reads the registry and gate, unpadded, faster for strangers than members (own spec claims otherwise) · prunes capped at 512 a night, no continuation | Port — keep the multi-condition gate; take the reference's app-owned redemption and request mechanism |
| konk-offansk | `offansk`'s verdict (fixes land in `offansk`) | No backend of its own · F: `noValidate`, no client check | Not applicable — consumer |
| evaluation | `offansk`'s verdict (fixes land in `offansk`) | No backend of its own · F: `noValidate`, no client check | Not applicable — consumer |
| mini-competitions | **Redesign** — paused rollback; retire it | 6-digit codes + L1 + stranger-created silent codes · `users` and `authAccounts` for every typed address, never swept · slower for members than strangers | Not applicable; port if ever revived |
| kons-ev | **Redesign** | L1 on 0.0.92 + silent codes for throttled invitees · direct `auth:signIn` is an enumeration oracle; the UI action is a timing oracle · gate is a throw in the after-hook, so identity rows exist before proof; no crons at all | Port, close — registry is `invitedUsers` beside `users` |
| ikomm-aksjer | **Redesign** — deliberate, least urgent | Timing oracle on membership, not fixable in this shape without D or padding · identity rows before proof, swept (reasoned) · L2 lockout on the only guessing bound (L1 closed by 0.0.95) | Port, close — registry is `appUsers` beside `users` |
| keels-react | **Redesign** | Brute-force then redeem: 6 digits + L1 on 0.0.94 + silent codes · rows for every typed address, nothing pruned at all · slower for members than strangers | Port, very close to a copy — `appUsers` registry |
| husplan | **Targeted fixes** (in `allowlist` mode) | Auth.js `Resend` without `authorize`: a code alone redeems, uncounted · no per-address send budget · `dev-bypass` always registered | Port — JS, vanilla client, env allowlist |
| rsornaments | **Sound** | Documented deviations only: code in `_scheduled_functions`; `authRateLimits`/`authVerifiers` prunes can be outrun; one-bit cooldown timing | Not applicable — already the credentials shape (open variant) |

## Recommendations

1. **Upgrading the library to 0.0.95 is the one change that helps the most projects at once.** It closes L1 in `offansk` (and so `konk-offansk` and `evaluation`), `keels-react` and `kons-ev`. **Not `husplan`:** its provider has no `authorize`, and 0.0.95 still runs the address check only when one is defined (`verifyCodeAndSignIn.js:108-109` at 0.0.95) and still counts no guess that names no address — so there a matching code with no address signs in on either version. It needs the address-matching `authorize` first (its own section, fix 1). `ikomm-aksjer` shows the upgrade is small. It is a dependency change, so each project needs its owner's approval. It does nothing for L2 or L3's timing and row problems.
2. **Do not copy the scaffold into any project until T039 lands.** Its current request path pads to 1 s (`convex/signIn.ts:420`). That holds an action permit per call — the denial-of-service cost C describes — and none of the surveyed projects has that cost today. Once T039 lands, the scaffold's credentials-only closed shape is the port target for `keels-react`, `ikomm-aksjer` and `kons-ev`, and for `offansk`'s redemption half.
3. **Order of work, by severity:**
   - `keels-react` (live, 6 digits, nothing pruned)
   - `offansk`'s T211 (live procurement, known High)
   - `kons-ev`
   - `husplan`
   - `ikomm-aksjer`
   - `mini-competitions` needs no work while it stays paused.

### Suggested updates to docs and skills

- **`docs/specifications/sign-in-identity.md`** — *Summary* ¶ "its failed-attempt limiter does not bound code guessing…" and *Request without a library write* are pinned to 0.0.94. Suggest adding: *"`@convex-dev/auth` 0.0.95 catches a failing provider `authorize` and returns `null`, and consumes the code only after every check. A guess with no e-mail is then neither informative nor redeeming. The limiter is still keyed on the caller-named identifier and returns before verifying when empty, so it remains a lockout lever. The app's own per-challenge cap stays the requirement."*
- **Same file, *Anti-patterns*** — "An eligibility check inside `sendVerificationRequest` — runs after the writes." Suggest adding: *"— and one of those writes is a live code. Every declined send, for an ineligible or throttled member, leaves a redeemable code nobody was mailed."* That is the fact that turns L1 into a takeover in `keels-react`, `kons-ev` and `mini-competitions`.
- **`offansk/docs/specifications/sign-in-identity.md:221`** claims the request answers identically "in latency". The code does not pad or defer the decision, so the claim is a doc defect in `offansk`. The owner of that repo should correct the doc or the code.

## References

- Yardstick: `docs/specifications/sign-in-identity.md`; `convex/auth.ts`, `signIn.ts`, `signInGate.ts`, `otpRedeem.ts`, `gates.ts`, `crons.ts`, `memberRemoval.ts`; in-flight T038, T039 (`docs/2-tasks/_index/2026-09.md`)
- Library (0.0.94, `offansk/node_modules/@convex-dev/auth/dist/server/implementation/`): `signIn.js:13,62,79`; `mutations/verifyCodeAndSignIn.js:22-34,75,106-112`; `mutations/createVerificationCode.js:26,31`; `rateLimit.js`; `users.js:14,26,74,79`; `dist/providers/Email.js:37-45`. 0.0.95: `ikomm-aksjer/node_modules/@convex-dev/auth/dist/server/implementation/mutations/verifyCodeAndSignIn.js:113,123`. 0.0.92: `kons-ev/node_modules/…/verifyCodeAndSignIn.js:22,71,97-98`
- offansk: `docs/2-tasks/T211-sign-in-door-hardening/{task,baseline-review}.md`; `docs/2-tasks/_index/2026-09.md` rows T210, T211
- ikomm-aksjer: `docs/3-bugs/_index/2026-09.md` rows B002, B003
- rsornaments: `docs/2-tasks/_survey-otp-siblings.md` (a prior survey of four of these projects, written for its T023)
