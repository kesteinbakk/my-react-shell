# T039 — the sign-in request returns without waiting: code review

**Type:** review
**Date:** 2026-09-25
**Agent:** code-investigator (code review)
**Scope:** `git diff ad46076..HEAD -- convex src docs/guides docs/specifications`: the build commit `f729d17` and the docs commit `182bb85`. Checked against `task.md` (*Revised after the reviews*), `baseline-review.md` §3, the design review, and `implementation/{build,docs}.md`. Security is covered by the security code review and is not repeated here. Nothing was run.

---

## Code Review

**Status:** Pass with Notes. Every fix listed below is applied and **not committed**. There are no open items.
**Build:** not run and not supplied.
**TypeScript:** not supplied. My edits change comments, docs and two test titles, so they cannot change a typecheck or test result. TM should still run `pnpm typecheck` and `pnpm test:run` once over the whole task. `implementation/build.md` says the build was never verified.

## Summary

- **The code is sound.** I found no index or query mismatch and no continuation that can stall. No path decides a request twice, and none mails a code outside the budget. The tests pin what the task's *Revised* list asks for, and each structural pin has a case showing it can fail.
- **The kill-list is clear.** Every item in baseline §3 is either gone or rewritten to the new shape.
- **All the defects were in the prose.** The new shape made twelve statements false that no list had named:
  - "The request path" is now a defined term: hops 1 and 2, which read nothing. Four comments still used it to mean the whole request, and so said the request path decides, mints or stamps.
  - Four places said "mints nothing" or "before a code exists". The deliver actually mints the code before the store refuses it.
  - Two erasure passages said "no code is mailed". That is false in one narrow window.
  - Three places said `_scheduled_functions` holds no personal data at all, which `memberRemoval.ts` itself says must never be claimed.
- **No dead code** is left behind by the deletions.

---

## 1. Kill-list (baseline §3)

| Baseline item | State |
|---|---|
| **3a** `SIGN_IN_REQUEST_FLOOR_MS`, `padToRequestFloor`, `startedAt`, the pad call | gone |
| **3a** decision awaited in the public action; `runAfter(…, { email })`; `deliverSignInCode({ email })`; `openSignInAttempt` | gone. The action makes one `runMutation` to the enqueue (`signIn.ts:363`). The deliver takes `{ sentAttemptId: v.id('signInAttempts') }` (`:536`). `openSignInAttempt`, `recordAttempt` and `dropSignInChallenge` are deleted |
| **3b** `signIn.ts` header (pad condition, CONSTANT LATENCY block, per-IP cost), `SendSignInCode`, the `openSignInAttempt` docstring, the deliver block, the floor and pad docstrings | rewritten or deleted. The floor now appears only as the rejected alternative (`signIn.ts:68-74`) |
| **3b** `signInGate.ts:11-15`, `:97-103`, `:423-457` | rewritten. `:97-103` (now `:158-164`) was still true and is unchanged |
| **3b** `memberRemoval.ts:63-107` (the `_scheduled_functions` residual), `:208-212` | rewritten (`memberRemoval.ts:64-105`, `:219-224`) |
| **3b** `crons.ts:113-119` | rewritten (`crons.ts:118-127`). The disagreement the baseline noted between the two descriptions is gone |
| **3b** `http.ts:36-39`, `:46-59` | `:36-39` still true ("its own constant-shape boundary to rebuild"). `:46-59` rewritten to the scheduler cost |
| **3b** `gates.ts:19-20`, `:342-349`, `:364-366` | still true, unchanged. That was the docs phase's call, and I agree |
| **3b** `otpRedeem.ts:147-156`, `signInChallengeCore.ts:78-86`, `sign-in-form.tsx:37-40` | rewritten, or still true |
| **3c** `signIn.test.ts` header, the floor import, `request()`, the six-branch floor test | rewritten. The floor test is replaced by the eight-input identical-effects test (`signIn.test.ts:161-211`) |
| **3c** `test.helpers.ts` `useBackendClock` comment, `settle` | comment rewritten. `settle`, `nextMacrotask` and `MAX_PUMPS` deleted |
| **3c** `gates.test.ts:62` `why`, `signInInvariants.test.ts` pin 5 | rewritten, and pin 5 retargeted onto the enqueue |
| **3d** `auth.md:30`, `:43-50`, `:88-90`, `:182-183`, `:192-194`, `:278-283`, `:292-301`, `:318-324` | all rewritten. *Limits* carries the six flood points and no floor or permit text, apart from the rejected alternative |
| **3d** spec step 3, *Constant shape*, *Key code* | rewritten. A *Request* record row and a `signInRequests` *Key code* row were added |

A grep for `floor`, `permit`, `pad`, `one second`, `SIGN_IN_REQUEST_FLOOR_MS`, `openSignInAttempt`, `recordAttempt`, `dropSignInChallenge`, `settle`, `three prunes` and the old log string finds only accurate hits:
- the rejected-alternative text;
- the flood residual;
- the pin-10 self-test fixture;
- unrelated uses (`Math.floor`, "Eight is the floor", the rate-limit recovery floor).

## 2. Beyond the kill-list — what the new shape made false (all fixed)

| Location | Stated | Actual | Fix |
|---|---|---|---|
| `signInGate.ts:2` | "every decision **the request path** makes" | `signIn.ts:26` defines the request path as hops 1–2, which decide nothing | "the decision behind every sign-in code request" |
| `signInChallengeCore.ts:4` | "The request path mints" | the scheduled deliver mints | "The scheduled deliver mints" |
| `signInChallengeCore.ts:55` | "The request path stamps `expiresAt`" | `replaceSignInChallenge`, behind the scheduler, stamps it | "The challenge write stamps" |
| `otpRedeem.ts:335` | "The request path already checked it" | the decision checked it | "The request's decision already checked it" |
| `signIn.ts:420` (store) | "It **mints** nothing unless … a `sent` row" | the store never mints. The deliver has already minted by the time the store refuses | "It writes no challenge unless …" |
| `signIn.ts:509` (deliver) | "an erased row stops the send **before a code exists**" | `generateSignInCode` runs before the store (`:541-546`) | "stops it before a challenge is written" |
| `signIn.ts:548` | "Nothing was minted into a row" | same | "No challenge was written" |
| `memberRemoval.ts:96-104` | "the deliver … mints nothing … **no code is mailed**" | An erase that commits after the store and before `sendCode` still lets that mail go, with a code that cannot be redeemed. The security review names this window | "stores nothing and mails nothing", plus one sentence stating the window |
| `auth.md:356-359` | "writes and mails nothing" | same window | the same qualifier |
| `signIn.ts:28-30` | "no personal data lands in `_scheduled_functions`" | `memberRemoval.ts:84-90`: the claim is "the arguments carry ids only", **never** "no personal data can ever reach it" (a failed job's error text) | "no address lands in the arguments `_scheduled_functions` persists" |
| `crons.ts:126` | "**It holds no address**; `memberRemoval.ts` states the one residual" | contradicts itself, since the residual is an address in the error text | "**Its arguments hold** no address and no code" |
| `auth.md:352-353` | "`_scheduled_functions` … holds no address" | same | "is handed no address" |
| `signIn.ts:293-298` (enqueue) | "no branch … its work the same for every input" | `signInRequestEmail` branches on input length (`signInGate.ts:128-132`), which that function's own docstring says | "no branch of its own", naming the one length branch it reaches; "depends on nothing but what was sent" |
| `crons.test.ts:8-9` | `_creationTime` is what "the rate-limit prune ranges on" | the request prune ranges on it too | "the rate-limit and request prunes" |

Other uses of "request path" in the looser sense still read true under both meanings, so I left them: `registration.ts:65`, `schema.ts:12`, `authGate.ts:97`, `auth.ts:96`, `gates.ts:347` and `otpRedeem.test.ts:136`.

I also changed three test comments and titles so they no longer read as history:
- `signIn.test.ts:369`: "held when the deliver was handed" → "would hold if the deliver were handed";
- `signInInvariants.test.ts:736`: "when it was handed" → "were it handed";
- the pin-10 self-test title: "a write restored to" → "a write added to".

Two formatting fixes in `auth.md` rewrap a line cut off after "The" (`:90-93`) and an over-long line (`:462-466`).

## 3. Correctness

- **The request path** (`signIn.ts:311-372`).
  - The action has one `try` around the coercion and the one `runMutation`. The catch only logs, and `return null` is the last statement.
  - The enqueue has an empty read set, then one insert and one `runAfter`. They commit together, so hitting the scheduler's cap leaves no orphan row.
  - Pin 10's allowlists agree with the source: the `ctx` uses `[ctx, ctx.runMutation]` and `[ctx, ctx.db.insert, ctx.scheduler.runAfter]`, and the call-name sets. The branch regex finds nothing in the enqueue's masked body.
- **`processSignInRequest`** (`:398-414`).
  - `get` → `null` → return, with no write. Otherwise it deletes, decides, and schedules the deliver in the same transaction.
  - A throw rolls back the delete, so the row goes to the prune. A cap on scheduling rolls back the `sent` row too, so nothing is counted that was not handed on.
  - `decideSignInRequest` re-normalises the stored key. A value of 255 characters ending in the mark fails `isValidEmail` on length, and `recordSignInAttempt` caps the attempt key to 254. That matches the overlong test's expected `${LONGEST}:invalid-address ×2`.
- **`storeSignInChallenge` / `abandonSignInSend` / `deliverSignInCode`**.
  - Both mutations require `attempt !== null && outcome === 'sent'`.
  - A `null` from the store returns before the catch, so nothing is recorded after an erasure.
  - A throw from the mint or the hash leaves `codeHash` as `null`, and the failure is still filed through the row. A throw from the store rolls back its own challenge, so the discard by hash finds nothing, which is correct.
  - Several sends in one hour share one bucket id. Each deliver reads the same `email`, which is part of the key and never patched. The discard by hash touches only its own challenge.
- **`pruneSignInRequests`** (`crons.ts:304-323`) takes `by_creation_time` `lt(cutoff)`, deletes every row it reads, and continues only on a full page. New rows land above the cutoff, so the candidate set strictly shrinks and the chain ends.
  - The cron runs every 15 minutes, below the 1-hour retention. `crons.test.ts` holds that relation.
  - The pin's retention list includes the prune.
- **The erase walk** (`memberRemoval.ts:250-254`) looks up `by_email` with `signInRequestEmail(normalized)`, which is the enqueue's derivation (`signIn.ts:315`). `requests` appears in `AddressErasureCounts` and in both `returns` validators, and both receipt assertions compare the whole object.
- **Schema.** `signInRequests { email }` with the `by_email` index, and no `requestedAt`, as design m1 asked. Every index the code queries exists.
- **Tests.**
  - The request-path tests use a plain `await t.action(…)` under the fake clock. One hop is `runOnlyPendingTimers` + `finishInProgressScheduledFunctions`, matching `convex-test` 0.0.53's semantics in the design review.
  - The address scan has a self-test that catches the `{ email }` job.
  - Pin 11's non-empty check requires all six scheduled targets.
  - The erase-between-hops tests assert the job list, the attempt record, the challenges and the mail.

`abandonSignInSend`'s `sent` check has no test that can fail. The security review covers this, and it is harmless.

## 4. Comments against the code

- **Constants cited by name all exist, and the numbers match the code:**
  - `SIGN_IN_REQUEST_RETENTION_MS` (1 h), `SIGN_IN_REQUEST_PRUNE_EVERY` (15 min) and `PRUNE_ROWS_PER_TRANSACTION`;
  - `MAX_STORED_EMAIL_LENGTH` + 1 and `OVERLONG_ADDRESS_MARK`;
  - the flood residual's "five … a minute apart … three hundred", against `MAX_SENDS_PER_ADDRESS_PER_WINDOW`, `SEND_COOLDOWN_MS` and `DEPLOYMENT_MAX_SENDS_PER_WINDOW`.
- **Cross-references resolve:**
  - `signIn.ts` → *What a flood costs* (from `http.ts:52` and `signInGate.ts:92`);
  - `crons.ts` → `pruneSignInRequests`, `signIn.abandonSignInSend` and `signIn.processSignInRequest`;
  - `test.helpers.ts` → `signInGate.replaceSignInChallenge`.
- **The log strings in `auth.md` *First deploy* step 4** match the code exactly: `request not enqueued`, `the code could not be sent`, `the code did not redeem` and `DEPLOYMENT SEND CEILING TRIPPED`.
- **The "only X" claims hold:**
  - "the only thing `requestSignInCode` calls";
  - "the one table … a stranger can fill for one address without bound";
  - "the one cursored prune";
  - "three of the four tables are grown by an UNAUTHENTICATED endpoint";
  - "one of these four skips rows";
  - "Eight are not pruned".
- **No process references** appear in shipped code, guides or spec: no task IDs, phases or review names.

## 5. Dead code

None. `openSignInAttempt`, `recordAttempt`, `dropSignInChallenge`, the floor constant, the pad, `settle`, `nextMacrotask` and `MAX_PUMPS` are deleted, and nothing references them except the pin-10 fixture string, which is never executed. The `signInOutcome` import in `signIn.ts` went with `recordAttempt`.

Every export in the touched modules still has the same users it had before. The exports with no user outside their own module (`SEND_COOLDOWN_MS`, `SignInVerdict`, `withinAddressSendBudget`, …) already had none before this change. `test.helpers.ts` keeps the `internal` and `vi` imports, which `register` and `useBackendClock` still use.

## Fix before closing

None open. The twelve prose defects in §2 are fixed and not committed:
- `convex/signIn.ts`
- `convex/signInGate.ts`
- `convex/signInChallengeCore.ts`
- `convex/otpRedeem.ts`
- `convex/memberRemoval.ts`
- `convex/crons.ts`
- `convex/crons.test.ts`
- `convex/signIn.test.ts`
- `convex/signInInvariants.test.ts`
- `docs/guides/auth.md`

## Minor

None.

**Doc/skill gaps surfaced:** none.

**Recommendations:** run `pnpm typecheck` and `pnpm test:run` over the task. `implementation/build.md` is still marked "not verified". Commit the fixes above with the task.

## References

- `docs/2-tasks/T039-sign-in-request-returns-without-waiting/{task,baseline-review}.md`, `implementation/{build,docs}.md`
- `docs/4-reports/reviews/2026-09-25-T039-sign-in-request-returns-without-waiting-design-review.md`
- `docs/4-reports/security/2026-09-25-T039-sign-in-request-returns-without-waiting-security-code-review.md` (*Audit* → the erase-after-store window)
- `convex/signIn.ts`, `signInGate.ts`, `crons.ts`, `memberRemoval.ts`, `schema.ts:234-272`; `convex/signIn.test.ts`, `signInInvariants.test.ts:525-745`, `crons.test.ts:63-104`, `memberRemoval.test.ts`, `test.helpers.ts`; `convex/test.sourceScan.ts:402-455`
