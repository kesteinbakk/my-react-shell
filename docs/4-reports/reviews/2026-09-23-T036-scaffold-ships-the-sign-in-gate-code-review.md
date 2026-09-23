# T036 — the scaffold ships the sign-in gate: code review

**Type:** review
**Date:** 2026-09-23
**Agent:** code-investigator (code review)
**Scope:** `git diff 53c54a0..HEAD`: the twelve `convex/` modules, `src/auth/sign-in-form.tsx`, `src/routes/login.tsx`, the tsconfigs, and the docs. Security is covered by a separate review.

---

## Code Review

**Status:** Pass with Notes. Every fix-before-closing item below is fixed but **not committed**. The open items are minor, or sit outside the task's files.
**Build:** not run and not supplied.
**TypeScript:** not supplied. My edits touch comments and docs only, so they cannot change a typecheck result. TM should still run `pnpm typecheck` once over the task as a whole. The task doc says `convex/_generated/api.d.ts` was aligned by hand (`a281bf5`), and the review needs that result.

## Summary

The logic is sound. I found no off-by-one, index or query mismatch, or broken continuation in the prunes, the budgets, the ceiling or the redemption transaction. Every file:line citation into `@convex-dev/auth` 0.0.94 that I checked holds. The `pnpm exec auth --prod` step in the first-deploy checklist matches the CLI source.

The defects were all in the prose:
- Six comments contradict the code beside them.
- Seven passages still refer to sibling projects or to the history of the change.
- Two client comments still say `src/auth/` is the only `@convex-dev/auth` importer.
- The dev sign-in recipe leaves out the registration step, and without it no code is ever minted.

I fixed all of them.

---

## 1. Supersession kill-list

**All eight baseline §4 passages are gone.** I checked each against the tree.

| Baseline passage | State |
|---|---|
| `auth.md:98-100` "ships the client seam only…" | gone. *What ships* table |
| `auth.md:64-67` "the seam covers only the React client wiring" | gone |
| `auth.md:28-29` "ships **no UI**" | gone. The form and `/login` are listed |
| `new-projects.md:33-46` wire-it-yourself *Sign-in* section | replaced (`new-projects.md:33-61`) |
| `concept.md:97-98` auth = seam only | replaced (`concept.md:97-105`) |
| `concept.md:216-219` "ships the Convex Auth default behind the seam" | replaced |
| `concept.md:57` module-table row | replaced |
| `README.md:15` | replaced |

**No source predecessor exists.** Nothing under `convex/` imports a raw builder from `_generated/server` except `gates.ts`. There is one normaliser, and each constant is defined once.

**The kill-list missed these, and I fixed them:**
- `src/auth/convex-auth.tsx:8-12` and `src/providers/index.ts:8-11` still said the two client files are the only `@convex-dev/auth` importers, and that replacing them drops the dependency. In fact `convex/{auth,gates,otpRedeem,schema}.ts` import it too. They now say "only client code", and point at *Bring your own*.
- The *Bring your own* list in `docs/guides/auth.md` left out `src/auth/sign-in-form.tsx`, the `/login` route and the `authRateLimits` prune in `crons.ts`. All three are added (`auth.md:514-520`).
- `docs/specifications/sign-in-identity.md:762` described `auth.md` as "the client seam this contract sits under". It now names `auth.md` as the scaffold's implementation of the contract.

**The kill-list also missed these. I did not fix them: they are outside the task's files, or they need a decision.**
- `docs/roles/my-shell-master.md`:
  - Lines 5-6 describe the scaffold as "providers, the auth seam, …".
  - Lines 22-25 give the scaffold's own source as `src/providers/`, `src/auth/` and the harness. Neither mentions `convex/`.
  - Lines 7-9 and 26-31 still say the kit is `link:`ed "permanently". That contradicts `README.md`, `distribution-model.md` and `package.json` (`^2.0.0`), which this task corrected.
- `.claude/agents/my-shell-master.md:3`: the description lists "providers, auth seam, …" and omits the backend.
- `.claude/skills/react-framework/SKILL.md:33-53` (synced) tells a copier to wire closed membership through "a lookup-only `callbacks.createOrUpdateUser`". This task established that the callback never runs on the shape the copy now inherits. This needs a `~/Developer/dev-docs/proposals/` entry.
- `docs/specifications/sign-in-identity.md`:
  - `:49` says "…because the scaffold shipped the client seam and no backend contract". This is history, now false as a present-tense framing.
  - `:764` says `mini-competitions` holds "the same model in a running app's terms". Mini's own spec says it is not on the model, and it names a sibling project's review.
  - The *Key code* table (`:751-755`) still lists `redeemSignInCode` in `signIn.ts` and `signInTickets`. Neither exists. This is the deferred "spec still recommends the ticket shape" follow-up, confirmed still open.
- These were already stale before this task and are not caused by it:
  - `docs/guides/providers.md:4-7, 14, 19, 46-48, 86-87` and `docs/maintainers/module-authoring.md:17, 66-67, 88, 95-97` still use the package-era `my-shell/providers`, `my-shell/auth/convex` and `my-shell/styles.css` paths, and the "optional peer" framing.
  - `.githooks/pre-commit:9` quotes `"^0.3.0"` as the committed kit range. The committed range is `^2.0.0`.

## 2. Does the code do what its comments say?

Constants, error codes, log strings, index names and library citations all check out. These comments did not, and are fixed:

| Where | Was | Now |
|---|---|---|
| `convex/signInChallengeCore.ts:82-84` | "the **request action** mints the code and hands **it** to the mutation that stores it" | The scheduled `deliverSignInCode` mints the code and hands over only the **hash**. The old text described the exact shape `signIn.ts` warns against, where the code crosses the scheduler. |
| `convex/registration.ts:95-97` | "Promoting or demoting an admin is not here" | `setMemberAdmin` is in this file. The comment now says so. |
| `convex/signIn.ts:248-252` `recordAttempt` | "the only writer outside the decision mutation… `redeem-failed` when the redemption path lands" | `consumeSignInChallenge` writes `redeem-failed` in its own transaction and never calls this. The history wording is also gone. |
| `convex/otpRedeem.ts:361-365` | `beforeSessionCreation` runs "between" the session insert and token issue | It runs just before the insert (`sessions.js:41` → `:46`). This now agrees with `auth.ts` and `gates.ts`. |
| `convex/auth.ts:23-24` | "Every library insert site runs inside `upsertUserAndAccount`" | This is false for `authSessions`, `authRefreshTokens`, `authRateLimits` and `authVerifiers`. It now reads "the library's one `users` insert (`users.js:74`)". |
| `convex/auth.config.ts:33-40` | `SITE_URL` is read "…and when a caller passes `redirectTo`" | `redirectAbsoluteUrl` has exactly two callers: `signIn.js:71` and `index.js:188`. A `redirectTo` passed on the credentials path never reaches it. Also, "three other library defaults" is now "the four properties `auth.ts` names". |
| `convex/signIn.ts:306-309` | "`crypto.subtle.digest` is likewise an action-side API" | Nothing supports this. Convex's runtime docs list SubtleCrypto without restricting it to actions, and the library hashes inside its own mutation (with a pure-JS sha256). Now: "the hash is taken beside it". `otpRedeem.ts:208-212` already hedged this correctly. |
| `convex/signInGate.ts:441-445` | "`signInChallengeCore.ts` requires both to run in the ACTION runtime" | That file requires this only of the mint. |
| `convex/schema.ts:204` | "Nothing reads this table today" | The gate, the redemption stamp and the erase path all read it. Now: "No query exposes this table". |
| `convex/crons.ts:212-216` | a row is kept "for the retention plus at most one window" *because* it is measured from the bucket start | Measuring from the bucket start makes the newest entry's retention *shorter*. Any extra time comes from the hourly schedule. |
| `convex/gates.ts:67` | "Never a fourth builder" | Six builders exist. Now: "Never a builder for it". |
| `convex/registration.ts:22-24, 80-81, 153-156` | the insert is "in `registerMember`"; the builder list names three; `createOrUpdateAccount` re-points to "whatever the account lookup returns" | The insert is in `registerMemberRow`. The partial builder list is dropped. The citation now reads "whatever `createOrUpdateUser` returns (`users.js:117-120`)". |
| `convex/signIn.ts:381-382` | "two indexed `signInAttempts` reads" on the slowest branch | three: budget, ceiling, and the counter upsert |

**References to sibling projects or to history in shipped code**, all fixed:
- `crons.ts:8-10` and `:291-299`: `ikomm-aksjer`, "departure from the reference implementation", and "Do not restore".
- `crons.ts:24-28`: "Until this file existed…".
- `signIn.ts:149-152` and `:218-220`: "the house pattern (`offansk/…`, `kons-ev/…`)". The first now cites `code-craft.md` → *Auth and access checks fail closed*.
- `signInGate.ts:18-19`: "every reference implementation this is modelled on". Now: "the specification's recommended shape".
- `gates.ts:424`: "BOTH STEPS NOW EXIST".
- "production `users` rows exist in projects copied from this scaffold", at `authGate.ts:68-71`, `signIn.ts:435-439` and `sign-in-form.tsx:20-25`. Each now states the property instead of the history.

**Claims checked and found correct** (each against source):
- `sessions.js:4` (30 d); `tokens.js:4` (1 h) and `:7` `requireEnv("JWT_PRIVATE_KEY")`.
- `refreshSession.js:8-60` (never reads `users`) and `:13-21`; `refreshTokens.js:9`.
- `mutations/signIn.js:11-13, :17`.
- `users.js:2-6, 14-20, 21-27, 74, 109`; `types.d.ts:143-144, 181-206`.
- `index.js:113-144, 164, 300`; `index.d.ts:345-348`; `ConvexCredentials.d.ts:52`.
- `react/client.js:111,143`.
- `implementation/signIn.js:13-24, 102-116, 138`; `verifyCodeAndSignIn.js:22, 33-35`.
- `rateLimit.js:1, 19, 26-34, 45-48`; `retrieveAccountWithCredentials.js:26-30`.
- `createVerificationCode.js:50`; `userOAuth.js:26, 36`; `verifier.js:3`; `redirects.js:38`.
- The four `upsertUserAndAccount` callers.
- Every index name against `implementation/types.js`.
- `convex-backend` `crates/isolate/src/environment/action/task_executor.rs` handles `AsyncOpRequest::Sleep`.
- The kit's `<Input>` really does swallow `required` (`dist/components/Input.js`).
- `inputVariants` has `fullWidth`. `Text` takes `tone`, `PageFrame` takes `roomy`, and `Button` takes `fullWidth`.
- The rate-limit prune's recovery argument holds: both `recordFailedSignIn` callers check `isSignInRateLimited` first, so `attemptsLeft` is never below 0 when a failure is recorded.

## 3. Correctness

**No logic defects.** What I checked:

- **Prunes.**
  - `pruneSignInChallenges` and `pruneSignInAttempts` delete every row in range, so each continuation shrinks the set and terminates.
  - `pruneAuthRateLimits` skips rows, and so uses a strict `gt` cursor over `by_creation_time`. It advances whether or not anything was deleted.
  - The upper bound `cutoff = now − 1h` moves forward by only the elapsed time between continuations, so it terminates.
  - Rows sharing a `_creationTime` at a page boundary wait for the next hourly run, as documented.
- **Budget, cooldown and ceiling.**
  - Budget: `count >= 5` refuses, so at most five sends across the previous and current buckets.
  - Cooldown: `now − lastAt < 60 s` refuses, so exactly 60 s is allowed.
  - Ceiling: `sends < 300` passes, so the most is 300. "≥ 60 addresses" is correct (300/5).
  - The two-bucket range `attemptWindowStart(now − WINDOW)` is the previous bucket's start, the same in all three readers.
  - Concurrent requests read the same index range they write to, so Convex OCC serialises them and the caps hold.
- **Redemption.**
  - The cap trips on the 5th wrong guess and deletes the row.
  - Expiry is `<=` both here and in the prune.
  - Single-use deletion comes before the membership re-check.
  - The refusal path commits, so the counter holds.
- **Schema versus queries.** Every `withIndex` matches the declared field order, and prefix-only use is valid.
- **Form state machine.** Request → redeem is unconditional. Pending state disables submit, which also blocks implicit Enter submission. A refusal reselects the code. Success navigates away. Two minor gaps are listed below.

## 4. Do the docs describe the code?

`docs/guides/auth.md` is accurate against the code:
- every function, argument and error code;
- the constants: 5 × 5, 60 s, 300 per hour, 1 s floor, 30 d, 15 min;
- the alert strings, byte for byte;
- the `convex run` commands;
- the env table.

I checked the **First deploy** checklist against `node_modules/@convex-dev/auth/src/cli/index.ts`:
- `pnpm exec auth` resolves, because `bin` is a bare string, so the bin name is `auth`.
- `--prod` is supported.
- The CLI asks for `SITE_URL` first, with no default on prod.
- It generates and sets `JWT_PRIVATE_KEY` and `JWKS` together.
- Its tsconfig step finds `convex/tsconfig.json` already set up.
- Its templates use double quotes, so `auth.config.ts`, `auth.ts` and `http.ts` each fail its template match. It prints a template and asks "Ready to continue?". The guide's "continue, do not paste" is right.

Fixed:
- **The dev sign-in recipe omitted registration.** This affected `auth.md:341-349` and `new-projects.md:59-61`. A copier following either one verbatim gets no code and no `DEVELOPMENT SENDER` line, because an unregistered address is refused silently. Both now include `registration:registerMember`.
- The `SITE_URL` row in the env table said "Set by —", yet First deploy step 1 has the CLI set it. It now says "the setup CLI".
- `auth.md:109` called `ResendOTP` "the library's". The library ships `Email` and `Phone`. `ResendOTP` is a project-side provider.

## 5. Consistency

The `gates.ts` vocabulary is used by every module, including `release.ts`. `normalizeEmail` is the only normaliser. `OTP_REDEEM_PROVIDER_ID` and `SIGN_IN_CODE_DIGITS` are imported by the form, not restated. `ATTEMPT_RETENTION_MS` is imported by the cron. The only literal duplicate is `RATE_LIMIT_FULL_RECOVERY_MS = 1h` next to `ATTEMPT_WINDOW_MS = 1h`. They are different quantities and are documented as independent.

---

## Fix before closing — all fixed, uncommitted

1. `signInChallengeCore.ts:82-84`: the mint comment described the rejected design.
2. `registration.ts:95-97`: "admin promotion is not here" was wrong; `setMemberAdmin` is in the file.
3. `signIn.ts:248-252`: `recordAttempt`'s "only writer" and "when the redemption path lands" were wrong.
4. `convex-auth.tsx:8-12`, `providers/index.ts:8-11` and `auth.md` *Bring your own* gave an incomplete, false picture of what replacing auth takes.
5. References to sibling projects and to history in shipped code: seven sites, listed in §2.
6. The dev sign-in recipe omitted registration: `auth.md:341-349`, `new-projects.md:59-61`.

## Minor — fixed

These are listed in §2 and §4:
- `otpRedeem.ts` "between those two"
- `auth.ts` "every library insert site"
- `auth.config.ts` `SITE_URL`/`redirectTo`, the property count, and `npx` → `pnpm exec`
- `signIn.ts` `crypto.subtle`, and the read count
- `signInGate.ts` "requires both"
- `schema.ts` "nothing reads"
- `crons.ts` retention arithmetic
- `gates.ts` "fourth builder"
- `registration.ts` insert site, builder list and citation
- `auth.md` `SITE_URL` "Set by" and `ResendOTP`
- the spec's *Related* line

## Minor — open, each needs a decision

1. **The form's client check is looser than the server's.**
   - The browser's `type="email"` accepts `a@b` (no dot). `isValidEmail` refuses it, and the person then waits for a code that never comes.
   - In the other direction, WHATWG's valid-email grammar allows only ASCII in the local part, while `isValidEmail` allows Unicode. A registered person with such an address cannot submit the form. This is inferred from the grammar; I did not test it in a browser.
   - `authGate.ts:20-23` and `auth.md:27` both say the check can run in the form, but it doesn't.
   - I narrowed the form's comment (`sign-in-form.tsx:20-25`) to say what is actually true.
   - Options: (a) run `isValidEmail(normalizeEmail(email))` in `requestCode`, with one line of error copy; (b) add a `pattern` requiring a dot, which needs no new copy but duplicates part of the regex; (c) leave it, since the comment now states the gap.
2. **The redeem step is a dead end** (`sign-in-form.tsx:64, 81`). Nothing returns to `request`. So a mistyped but well-formed address, or a code destroyed after five wrong guesses, can only be recovered by reloading `/login`. A "use a different address" control is new UI.
3. **Task-doc housekeeping (TM):**
   - The Phase 0 row still says "not started" (done in `9dfa540`).
   - Rows 7 and 8b say "uncommitted" (committed in `520f4be` and `956568c`).
   - The Phase 7 row's "type-pinned literal" deviation is resolved: `OTP_REDEEM_PROVIDER_ID` now lives in `signInChallengeCore.ts` and the form imports the value.
   - The follow-up "`signIn.ts` not migrated → deferred Phase 8b" is done.

## Dead code

None. Nothing was superseded in source. `release.ts` moved onto `publicQuery` and `systemMutation`, and no raw builder imports remain outside `gates.ts`.

## Doc and skill gaps surfaced

- **`react-framework` skill** (`SKILL.md:33-53`, synced from dev-docs). It currently says: *"Closed … redemption finds the row, through a lookup-only `callbacks.createOrUpdateUser`"*. Suggested replacement: *"Closed … redemption finds the row. On a credentials-only shape (the my-shell scaffold) `createOrUpdateUser` never runs — the lookup lives inside `ConvexCredentials.authorize`, and the callback is an unconditional throw that keeps the library's linking default unreachable. Copy the scaffold's `convex/` rather than wiring from the spec."* This needs a `~/Developer/dev-docs/proposals/` entry.
- **`docs/roles/my-shell-master.md`** and **`.claude/agents/my-shell-master.md`** should name the sign-in backend under `convex/` among the scaffold's source. The role doc also needs the "kit is permanently `link:`ed" paragraphs replaced with the registry-range model that `README.md` now states.

## Questions

1. **Form address check (open item 1).** Should I wire `isValidEmail` into the form, and if so, with copy or with a `pattern`? *Default: (c), leave as is. The comment now states the gap.*
2. **Redeem dead end (open item 2).** Should a way back to the request step be added? *Default: no. This is the harness, and a reload resets it.*
3. **Guide edits.** My role usually leaves guides to others. I edited `auth.md`, `new-projects.md` and the spec's *Related* line because they are this task's deliverables and each fix had one correct answer. Keep them? *Default: keep.*
4. **Out-of-task staleness** (`providers.md`, `module-authoring.md`, the role doc, `.githooks/pre-commit:9`, spec `:49`/`:764`). Should these be filed for a follow-up task? *Default: yes. TM reserves a follow-up at Finish; T036 does not widen for them.*

## References

- Task: `docs/2-tasks/T036-scaffold-ships-the-sign-in-gate/task.md`, `baseline-review.md` §4, `implementation/phase-8b-docs.md` (findings 1–8: 1, 2, 3, 6 and 7 are resolved in `dc391b3` and `a798cc1`; 4 is resolved by this review; 5 is open, see *Doc and skill gaps*; 8 is TM housekeeping).
- Library: `node_modules/@convex-dev/auth` 0.0.94, `dist/server/implementation/**` and `src/cli/index.ts`.
- Convex runtime docs: <https://docs.convex.dev/functions/runtimes>. `convex-backend` `crates/isolate/src/environment/action/task_executor.rs`.
