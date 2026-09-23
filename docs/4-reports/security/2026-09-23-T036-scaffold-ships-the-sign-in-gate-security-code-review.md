# T036 — the scaffold ships the sign-in gate: security code review

**Type:** review
**Date:** 2026-09-23
**Agent:** review-security
**Scope:** Post-implementation audit of `git diff 53c54a0..HEAD -- convex src tsconfig.json tsconfig.app.json` (22 files), checked against the 2026-09-15 design review. Library claims re-verified in the installed `@convex-dev/auth` 0.0.94; runtime claims checked against the Convex docs and `convex-backend` source. Read-only; nothing was run. **Line numbers refer to HEAD `520f4be`.** While this review was being written, another session left uncommitted edits in 14 `convex/`/`src/` files. Every changed line in them is a comment, and none of them addresses a finding below, but they will shift some line numbers.

---

## Summary

**Status: Needs Attention. None of it blocks the task: there is no Critical and no High finding, so nothing here stops T036 from closing.**

All five High and all three Medium findings from the design review landed. For one of them, the ceiling alert, the scaffold goes as far as it can without a dependency: it emits the signal, and wiring the alert is a documented first-deploy step. The request path returns the same response on every branch. Its timing is also the same on every branch under any load a stranger can generate. Redemption is atomic. Every gate fails closed. No public path reaches an insert into `users`.

One Medium finding. The 1 s floor makes each unauthenticated request hold one of the deployment's action permits for a full second. That makes it 10–20× cheaper to starve sign-in and token refresh. The decision to drop per-IP limiting was made without this cost in view. There are also five Low findings.

**The pinning tests are missing.** This is not a flaw in the shipped code, but it matters for closing the task. Phase 6 has not landed; it is waiting on dependency approval. It includes the design review's highest-value structural recommendation: the test that pins the provider list to credentials-only. Until it lands, every property verified below is held in place by comments, and no test fails if one breaks.

## Design-review findings: did they land?

| # | Design-review finding | Verdict | Proof |
|---|---|---|---|
| H1 | `createOrUpdateUser` is unreachable, so ship a throw rather than a dead lookup | **Landed** (option b) | `convex/auth.ts:104-106` is an unconditional throw, reasoned at `:68-103`. Membership is decided in code that actually runs: `convex/otpRedeem.ts:330-334` and `convex/signInGate.ts:462-475`. The test that pins the provider list is Phase 6 and has not landed. |
| H2 | Constant latency asserted with no mechanism | **Landed** with option (a), a fixed 1 s floor | `convex/signIn.ts:449` takes the entry time before any work. `:480` pads every path, including the catch. `:403-413` is the pad, which cannot throw. `:390` sets the floor. I also checked something Phase 2 did not: `Date.now()` advances inside an action. In `convex-backend` `crates/isolate/src/environment/action/phase.rs` the execution phase returns `rt.unix_timestamp()`, and the docs apply frozen time to queries and mutations only. So the remainder is computed from real elapsed time, not `1000 − 0`. |
| H3 | Redemption is not atomic | **Landed** | `convex/otpRedeem.ts:234-340` is one `systemMutation`. It reads the challenge, checks expiry (`:292`), compares (`:298`), increments or deletes on a failure (`:304-309`), deletes on a match for single use (`:317`) and re-checks membership (`:330-334`). `authorize` calls it exactly once (`:379`). The counter is on the challenge row (`convex/schema.ts:182`). Reaching the cap deletes the row (`otpRedeem.ts:305-306`). |
| H4 | The `sendCode` dev logger has no named gate | **Landed** | `convex/signIn.ts:222-228`: only `=== 'true'` selects the logger; any other value throws. The type is required (`:143`) and is called without `?.` (`:348`). The throw becomes a `send-failed` row behind the boundary (`:349-367`). |
| H5 | Gate builders' contract is unstated and fails open | **Landed** | `convex/gates.ts:119-156` reads `users` on every call and throws on `isActive !== true` (`:151`). `requireAdmin` throws on `isAdmin !== true` (`:166`). Both columns are required `v.boolean()` (`convex/schema.ts:106,114`). Flip-then-`invalidateSessions` is code, not a comment (`convex/memberRemoval.ts:443-454`). `beforeSessionCreation` is declined, with the reasons written down (`convex/auth.ts:108-144`). |
| M1 | The erase path misses the tables keyed on the address | **Landed** | `convex/memberRemoval.ts:203-235` walks `signInChallenges`, `signInAttempts` and `authRateLimits` by normalised address. `:278-335` walks both keys and reads the address off the `users` row. `:387-402` (`eraseAddress`) covers people who were never registered. The two leftovers are named: `authRateLimits` matches only the exact string (`:186-196`), and `_scheduled_functions` cannot be reached (`:64-96`). |
| M2 | The ceiling must count sends and alert a human | **Landed, as far as the scaffold can go without a dependency** | It counts `sent` only (`convex/signInGate.ts:282-291`), is checked last (`:482`) and writes a fixed line that can be grepped (`:333-338`). The alert itself is a log-stream rule the copier adds in first-deploy step 4 (`docs/guides/auth.md:398-409`). The code says plainly that the log line is not yet an alert (`signInGate.ts:307-313`). |
| M3 | No `auth.config.ts`, `http.ts` or env contract, and per-IP limiting dropped without a record | **Landed** | `convex/auth.config.ts:54-72`, with the env contract at `:19-50`. `convex/http.ts:58-66`. Per-IP limiting is recorded as deliberately absent (`convex/signIn.ts:71-78`, `convex/http.ts:30-48`, `docs/guides/auth.md:282-289`). |

The review's answers section asked for several more things; these are verified too:

- The argument validator cannot refuse based on the address (`signIn.ts:442-445`).
- The code comes from `crypto.getRandomValues` with rejection sampling at 250 (`convex/signInChallengeCore.ts:68,85-97`), minted in the action runtime (`signIn.ts:342`).
- There is no index on `codeHash` (`schema.ts:184-187`).
- `authorize` returns only `{ userId }`, never a `sessionId` supplied by the caller (`otpRedeem.ts:405`).

**Structural recommendations: not landed.** The provider-list pin, the test that one normaliser serves every path, and `gates.test.ts` all belong to Phase 6. Phase 6 is waiting on approval of the test-runner dependency (task.md → *Open decisions* 1). The design review asked for Phase 6 to be done before the earlier phases were committed; they were committed without it. Whether T036 closes without Phase 6 is the user's decision. It is not a vulnerability in the shipped code.

## Audit of what no plan covered

### 1. Enumeration: the request path and the form

- **Response.** Every branch returns the same thing.
  - The handler's only return is `null` (`signIn.ts:481`).
  - Every statement that can fail is inside the `try` (`:455-466`). The catch does only best-effort work, inside its own `try` (`:472-477`).
  - The validator refuses only an unknown extra key or a non-object argument. The caller chooses both, and neither depends on the address; this is documented at `:25-27`.
  - Platform errors (`TooManyConcurrentRequests`, argument size) do not depend on the address either.
- **Timing.** No branch plausibly runs past 1 s.
  - The slowest branch, `sent`, is one mutation plus one scheduler call. The mutation's widest read is the ceiling range, and `DEPLOYMENT_MAX_SENDS_PER_WINDOW` bounds how many rows that range can hold.
  - Waits for a permit or in a queue happen before the handler starts, so before `startedAt`, and they affect every branch equally.
  - The only slowdown tied to a branch is an optimistic-concurrency (OCC) conflict on the ceiling range read. Only concurrent sends to members cause those, and a stranger cannot produce sends: only addresses that pass the gate reach the scheduler (`signIn.ts:464-466`).
- **Form.**
  - The request step does not branch on the result: success and error both move to the code step (`src/auth/sign-in-form.tsx:69-81`).
  - Every redemption failure shows the same one line (`:83-104`).
  - The typed address is rendered as React text, and there is no HTML sink.
- **Logs.** Production deployments do not forward function logs to the calling client (Convex docs, *Debugging*). So the ceiling's log line is not a way to read the answer on production. It is the only log line on the request path that depends on the address, and only members can reach it.

### 2. Redemption

- **Atomic, called once, and it never throws on a refusal.** Every refusal branch in `consumeSignInChallenge` returns `null` after its writes: `otpRedeem.ts:244-247, 270-273, 280-284, 292-296, 298-312, 331-334`.
  - The only throw after a successful match is `stampVerifiedSend` (`:336`). It rolls back the spending of a *correct* code, which fails safe; this is documented at `:170-176`.
- **Concurrent redemption.** Convex mutations are serializable, so:
  - The first correct redemption deletes the row, and the rest find nothing.
  - Parallel guesses queue up on the challenge row, so each code gets at most 5 comparisons.
  - A mutation that gives up after repeated OCC conflicts returns nothing to the caller, so failed runs cannot be used to guess without being counted.
- **Identifier variation.**
  - Every writer and reader goes through `authGate.normalizeEmail` (`convex/authGate.ts:47-49`). Call sites: `signIn.ts:457`, `signInGate.ts:455`, `otpRedeem.ts:369`, `registration.ts:220`, `memberRemoval.ts:207,395`.
  - The counter lives on the row the lookup found. A variant of the address either normalises to the same key, and so shares the counter, or finds no challenge at all.

### 3. Fail-closed

Every path that grants something needs a positive value to be present:

- `requireMember` (`gates.ts:121,142,151`)
- `requireAdmin` (`:166`)
- `signInGateVerdict` (`signInGate.ts:168`)
- `findMemberByEmail`, which refuses 0 rows and 2 or more rows (`convex/registration.ts:178-184`)
- the sender (`signIn.ts:223`)
- the `createOrUpdateUser` callback (`auth.ts:104-106`)
- redemption (`otpRedeem.ts:401-403`)

If `CONVEX_SITE_URL`, `JWKS` or `JWT_PRIVATE_KEY` is absent, everything is denied. No path that grants access can be reached on an absent or unexpected value.

### 4. The provider list

I checked this in `node_modules/@convex-dev/auth` 0.0.94.

**Public entry points:**

- `auth:signIn`, `auth:signOut` and `auth:isAuthenticated` (`dist/server/implementation/index.js:253-316`).
- `store` is internal (`:300`).
- The OAuth HTTP routes are mounted only `if (hasOAuth)` (`:144`).

**What a caller can reach through `auth:signIn`**, whatever `provider`, `params`, `verifier` or `refreshToken` they send:

- **Any `provider` other than `otp-redeem`:** `getProviderOrThrow` throws (`index.js:41-50`). `allowExtraProviders` is `false` (`:270`), and `OtpRedeem` declares no `extraProviders`.
- **`otp-redeem`:** goes to `handleCredentials`, then to our `authorize`, then to `callSignIn` with the userId our mutation returned (`signIn.js:102-116`). The only write is the session insert.
- **No provider, with a `refreshToken`:** refreshes the session (`signIn.js:7-12`).
- **No provider, with `params.code`:** goes to `verifyCodeAndSignIn` (`signIn.js:13-24`).
  - That function reaches `upsertUserAndAccount` only after it finds a row in `authVerificationCodes` (`verifyCodeAndSignIn.js:65-74,112`).
  - That table's only writers are `createVerificationCode.js:50` and `userOAuth.js:36`, and neither is reachable here.
  - The net effect is one write to `authRateLimits` (`rateLimit.js:19`), which is pruned.

**What the library's insert paths need:**

- `createVerificationCode` is reached only from `handleEmailAndPhoneProvider` (`signIn.js:62`).
- The `users` insert (`users.js:74`) is reached only through `upsertUserAndAccount`. All four of its callers are closed in this shape, and nothing under `convex/` calls `createAccount`.

**No public path reaches an insert into `users`.**

### 5. Personal data

**Retention:**

- `signInChallenges`: pruned every 15 minutes (`convex/crons.ts:178-197,386-391`). This is on top of the 10-minute expiry that redemption checks itself.
- `signInAttempts`: 30 days (`crons.ts:227-246`).
- `authRateLimits`: pruned hourly once a row has fully recovered (`:329-370`; see the first Low finding).
- `authSessions` and `authRefreshTokens`: they grow per member. They are named in the code and already deferred (`:87-110`, and an existing `security-optimizations.md` entry).

**Erasure** walks both keys, as described under M1 above. `_scheduled_functions` holds `{ email }` for members only. It never holds a code, and never a stranger's address (see the comment-corrections Low finding).

**Challenge rows are never returned.** Every read of `signInChallenges` (`signInGate.ts:372,402`, `otpRedeem.ts:266`, `memberRemoval.ts:210`, `crons.ts:185`) is inside an internal function that returns a userId, a count or `null`.

### 6. The client boundary

`src/` value-imports exactly two `convex/` modules (`src/auth/sign-in-form.tsx:8-9`):

- `_generated/api`: this is `anyApi` from `convex/server` and contains no backend code.
- `signInChallengeCore.ts`: it has no imports at all and exports only constants and pure functions.

Everything else reaches `src/` only as types, through the `import type` lines in `_generated/api.d.ts`, which `verbatimModuleSyntax` erases. Adding `convex` to the `include` in `tsconfig.app.json:39` affects type-checking, not bundling.

### 7. `_generated/api.d.ts`

It lists exactly the 12 modules codegen would list: every top-level `convex/*.ts` except `schema.ts` and `auth.config.ts` (`convex/_generated/api.d.ts:11-22,30-43`). There are no test files and no subdirectories. The modules are in codegen's sort order and use the file's existing template. It is complete.

## Findings

| Severity | Location | Issue | Consequence if exploited | Suggested fix |
|---|---|---|---|---|
| **Medium** | `convex/signIn.ts:390`, `:480` | **The floor makes each unauthenticated call hold one of the deployment's action permits for at least 1 s.** Convex caps concurrent V8 actions per deployment: 64 on Free/Starter and 512 on Pro, with HTTP actions sharing the same pool (Convex limits page; `APPLICATION_MAX_CONCURRENT_V8_ACTIONS`). This per-application permit is held until the function returns, including while it sleeps: in `convex-backend` `crates/application/src/application_function_runner/mod.rs`, the run is awaited before `drop(permit)`. (The permit for the isolate thread is released during awaits; this one is not.) An action waiting for a permit is rejected with `TooManyConcurrentRequests` after 10 s. About 64 concurrent calls per second from one script keeps the Starter pool full. Without the floor, the same attack needs 10–20× that rate. | While the attack lasts, nobody can sign in and no session can refresh, because both go through `auth:signIn`, which is an action. Members drop out as their one-hour access tokens expire. The scheduled send and every app action stall or fail. No data is exposed. The per-IP limit that would slow this down is absent by decision, and that decision (`signIn.ts:71-78`, `auth.md:282-289`, task.md *Assumptions*) weighed shared-NAT lockouts, not this cost. | This does not reopen the per-IP decision. Write the cost next to `SIGN_IN_REQUEST_FLOOR_MS` and into auth.md's per-IP paragraph: *every unauthenticated request holds an action permit for the length of the floor, and N concurrent requests starve sign-in and refresh across the whole deployment.* That way the owner ratifies the drop knowing this, and a copier who expects hostile traffic knows the remedy is a per-IP front end (`http.ts` or Convex's rate-limiter component). Do not lower the floor to compensate. |
| Low | `convex/crons.ts:144,348-353` | `pruneAuthRateLimits` reads 256 whole rows per transaction. In that table, `identifier` is a string the attacker chooses, with no bound short of the 1 MiB document limit (`auth:signIn({ params: { code, email: <big string> } })` leads to `rateLimit.js:19`). 256 rows of 64 KiB each already exceed the 16 MiB per-transaction read limit. | Once enough oversized rows sit in the first page, the prune fails on every run from cursor 0 and never advances. Retention for `authRateLimits` stops permanently, and the cron errors every hour. The table holds strings the attacker wrote, so the harm is storage cost and a broken retention promise, not exposure. Caveat: Convex does not document a size limit on index keys; a low one would make this smaller. | Give this prune its own page size of 15 or less (15 × 1 MiB < 16 MiB), so no page can exceed the limit whatever was written. This builds on the existing 2026-09-15 `security-optimizations.md` entry about `authRateLimits.identifier`. |
| Low | `convex/signIn.ts:299-321` | Scheduling the send also keeps the dev sender's code out of the requester's browser. On a **dev** deployment, Convex forwards a function's log lines to the client that called it. `deliverSignInCode` is scheduled, so it has no calling client. The comment gives two reasons for the scheduling boundary (randomness and scheduler arguments) but not this one. | Suppose a copier "simplifies" this by awaiting `sendCode` inside `requestSignInCode`. On any dev deployment with `SIGN_IN_CODE_LOG_ENABLED=true`, every requester would then see the code for any member's address in their own browser console. That is account takeover on dev, and dev deployments often hold real team addresses. This is latent; the shipped code is safe. | Add this third reason to the block comment. |
| Low | `convex/http.ts:50-55`; `convex/memberRemoval.ts:67-71`; `convex/otpRedeem.ts:119-125` | Three security statements in comments are wrong, in ways a copier will repeat. **(a)** `http.ts` calls mounting an HTTP route "the one act … that puts a function on the open internet", and says everything else is reachable only through a Convex function reference. In fact every public `query`, `mutation` and `action` is on the open internet, through the deployment URL that ships in the bundle. **(b)** `memberRemoval.ts` says addresses reach `_scheduled_functions` "for any address at all, member or stranger". Only addresses that passed the gate are scheduled (`signIn.ts:464-466`). **(c)** The guessing bound is stated per address only. Across the deployment it is also capped by the ceiling: at most 300 codes × 5 guesses per window, across all members. That is the number that changes when `DEPLOYMENT_MAX_SENDS_PER_WINDOW` is raised. | (a) teaches readers that non-HTTP exports are shielded from the internet. (b) leads to over-declaring in a privacy policy. (c) hides a third factor in the brute-force bound. None of them is exploitable. | Correct the three sentences. |
| Low | `convex/otpRedeem.ts:265-312` | Redemption is not padded. When a challenge exists, a refusal does one more read and one more write than when none exists. An attacker who requests a code for address X and then times wrong redemptions against X is, in effect, testing whether X is a member. | The difference is one write, well under a millisecond, and it has to be pulled out of network jitter. The attacker gets at most 25 samples an hour per address (5 per code, 5 codes per window), and each one sends the member an email. This is theoretical. | Build nothing. Add one sentence beside `OTP_REDEEM_REFUSED` stating that constant latency is a property of the request path only, and why redemption does not need it. |

**Not added to `~/Developer/security-optimizations.md`.** This review was scoped as read-only apart from this file, so the Low findings stay here. The TM can carry the `pruneAuthRateLimits` finding into that file as an amendment to the existing `authRateLimits.identifier` entry.

## Recommendations

1. **Medium:** record the permit cost beside the floor and in auth.md's per-IP paragraph, and have the user ratify the per-IP drop with that cost in view. This does not block closing.
2. **Low:** one constant for the page size of `pruneAuthRateLimits`, plus four comment changes: the scheduling reason, the three corrected statements, and the redemption-latency note. One small code pass covers all of them.
3. **Phase 6:** it is what turns every "Landed" above from a comment into an enforced property. Closing without it is the user's decision, and it is already an open question in task.md.

## References

- `docs/4-reports/security/2026-09-15-T036-scaffold-ships-the-sign-in-gate-security-design-review.md`: the findings verified above
- `docs/2-tasks/T036-scaffold-ships-the-sign-in-gate/task.md`: *Assumptions taken* (floor, per-IP), *Open decisions* 1 (Phase 6)
- `docs/guides/auth.md:255-289, 398-409`
- Installed `@convex-dev/auth` 0.0.94: `dist/server/implementation/index.js:41-50,144,253-316`; `signIn.js:7-38,62,102-116`; `mutations/verifyCodeAndSignIn.js:22-36,65-74,112`; `rateLimit.js:19`; `users.js:74,109`; `mutations/createVerificationCode.js:50`; `mutations/userOAuth.js:36`
- Convex limits (docs.convex.dev/production/state/limits): 64/512 concurrent Convex-runtime actions (HTTP actions included), 16 MiB read per transaction, 1 MiB per document
- Convex runtimes and debugging docs: frozen time applies to queries and mutations only; production does not forward logs to the client
- `convex-backend` (`main`): `crates/isolate/src/environment/action/phase.rs` (`unix_timestamp` is live during execution); `crates/application/src/application_function_runner/mod.rs` (the action limiter's permit is held across the run); `crates/common/src/knobs.rs` (`APPLICATION_MAX_CONCURRENT_V8_ACTIONS` = 64, `APPLICATION_FUNCTION_RUNNER_ACTION_SEMAPHORE_TIMEOUT` = 10 s)
- `~/Developer/security-optimizations.md`: 2026-09-15 entry on `authRateLimits.identifier` (amended by the `pruneAuthRateLimits` Low finding above; not edited here)
