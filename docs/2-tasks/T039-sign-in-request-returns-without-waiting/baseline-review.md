# T039 — baseline review

**Phase:** 1b · **Agent:** code-investigator · **Date:** 2026-09-25
**Tree:** primary, `main` at `30919e0`. Line numbers refer to that commit.
**Scope:** current-state inventory of the sign-in request path, the attempt record, everything that
describes or pins the latency floor or the address-in-scheduler hand-off, and the platform and test
facts a redesign meets. No opinions, no plan. Nothing was run.

---

## 1. The request path as it stands

### Flow

```
client ─ useAction(api.signIn.requestSignInCode)            src/auth/sign-in-form.tsx:68,96
  requestSignInCode  (publicAction)                          convex/signIn.ts:471-513
    startedAt = Date.now()                                   :479
    email = normalizeEmail(string | '')                      :486-487
    runMutation(internal.signIn.openSignInAttempt,{email})   :489-492
      └ decideSignInRequest(ctx, email)                      convex/signInGate.ts:459-498
          shape → registry → verdict → budget → ceiling → record 'sent'
    if send: scheduler.runAfter(0, internal.signIn.deliverSignInCode, { email })   :494-496
    catch: console.error + runMutation(recordAttempt, send-failed)                 :497-508
    padToRequestFloor(startedAt)  → sleeps to SIGN_IN_REQUEST_FLOOR_MS (1 000)     :510
    return null                                                                    :511
  … later, scheduled:
  deliverSignInCode  (systemAction, args { email })          convex/signIn.ts:347-382
    generateSignInCode → hashSignInCode                      :353-354
    runMutation(storeSignInChallenge,{email,codeHash}) → expiresAt   :355-358
    sendCode({ email, code, expiresAt })                     :359
    catch: console.error, recordAttempt send-failed, dropSignInChallenge   :360-379
```

### `convex/signIn.ts` — function by function

| Function | Builder | Args (validator) | Reads | Writes | Hands to scheduler | Returns |
|---|---|---|---|---|---|---|
| `requestSignInCode` `:471-513` | `publicAction` (`gates.ts:368` = `action`) | `{ email: v.optional(v.any()) }` `:472-475` | nothing directly (action: no `ctx.db`) | through `openSignInAttempt`; on catch through `recordAttempt` `:503` | `internal.signIn.deliverSignInCode`, `{ email }` (the normalised address), delay 0, only when `decision.send` `:494-496` | `v.null()`; the one `return` is `:511` |
| `openSignInAttempt` `:242-247` | `systemMutation` (`gates.ts:313` = `internalMutation`) | `{ email: v.string() }` | see `decideSignInRequest` | see `decideSignInRequest` | nothing | `v.object({ send: v.boolean() })` |
| `recordAttempt` `:254-261` | `systemMutation` | `{ email: v.string(), outcome: signInOutcome }` — any of the seven outcomes | `signInAttempts` via `recordSignInAttempt` | one `signInAttempts` insert or patch | nothing | `v.null()` |
| `storeSignInChallenge` `:272-277` | `systemMutation` | `{ email: v.string(), codeHash: v.string() }` | `signInChallenges` `by_email` `.collect()` (`signInGate.ts:380-383`) | deletes every row for the address, inserts one (`signInGate.ts:384-387`) | nothing | `v.number()` — the `expiresAt` it wrote |
| `dropSignInChallenge` `:281-288` | `systemMutation` | `{ email: v.string(), codeHash: v.string() }` | `signInChallenges` `by_email` `.collect()` (`signInGate.ts:410-413`) | deletes rows whose `codeHash` matches (`signInGate.ts:414-416`) | nothing | `v.null()` |
| `deliverSignInCode` `:347-382` | `systemAction` (`gates.ts:336` = `internalAction`) | `{ email: v.string() }` | nothing directly | through `storeSignInChallenge`; on catch through `recordAttempt` (`send-failed`) and `dropSignInChallenge` | nothing | `v.null()` |
| `sendCode` `:223-229` | plain `const` (`SendSignInCode`, `:144`) | `SignInCodeMail { email, code, expiresAt }` `:112-128` | `process.env.SIGN_IN_CODE_LOG_ENABLED` per call | a `console.info` line holding the code when the flag is `'true'` (`:184-190`) | — | throws `ConvexError({ code: 'send_not_configured' })` otherwise `:228` |
| `padToRequestFloor` `:433-443` | module-private `async function` | `startedAt: number` | `Date.now()` | — | — | resolves after `setTimeout(resolve, remaining)`; resolves at once if `remaining <= 0` or `setTimeout` throws |
| `SIGN_IN_REQUEST_FLOOR_MS` `:420` | exported `const` | `1_000` | — | — | — | — |

Details that hold on the current shape:

- `email` is hoisted outside the `try` as `''` (`:483`); if normalisation never ran, the catch records
  `send-failed` against `''` (`:503`).
- A `send-failed` row is written from **two** places: the request action's catch (`:503` — the decision
  mutation or the `runAfter` call threw) and the deliver action's catch (`:366`).
- If `openSignInAttempt` committed `sent` and `scheduler.runAfter` then threw, the record holds both a
  `sent` and a `send-failed` row for the address and nothing is scheduled (`:489-508`).
- In `deliverSignInCode`, `codeHash` is assigned (`:354`) before the store (`:355`), so the drop at
  `:371-378` runs whenever hashing succeeded, including when the store itself threw.
- Neither the address nor the code appears in either `console.error` payload (`:361-364`, `:498-501`).
- `requestSignInCode` itself holds no `now` other than `startedAt`; every timestamp the decision uses is
  the mutation's own `Date.now()` (`signInGate.ts:462`).

### `convex/signInGate.ts` — knobs

| Constant | Value | Line | Consumers |
|---|---|---|---|
| `ATTEMPT_WINDOW_MS` | 1 h | `:55` | `attemptWindowStart` `:187`; the two-bucket lower bound in `addressSendRecord` `:261`, `deploymentSendCount` `:295`, `otpRedeem.stampVerifiedSend` `otpRedeem.ts:202`; ceiling log `:346` |
| `ATTEMPT_RETENTION_MS` | 30 d | `:71` | `crons.pruneSignInAttempts` `crons.ts:250` |
| `SEND_COOLDOWN_MS` | 60 000 | `:80` | `withinAddressSendBudget` `:285` |
| `MAX_SENDS_PER_ADDRESS_PER_WINDOW` | 5 | `:105` | `withinAddressSendBudget` `:286` |
| `DEPLOYMENT_MAX_SENDS_PER_WINDOW` | 300 | `:138` | `withinDeploymentSendCeiling` `:340,344` |

### `convex/signInGate.ts` — functions (plain functions, no Convex definitions, `:11-15`)

| Function | Signature | Reads | Writes | Notes |
|---|---|---|---|---|
| `signInGateVerdict` `:176-179` | `(user: Doc<'users'>) => 'ok' \| 'inactive'` (`SignInVerdict` `:152` also names `'not-registered'`) | nothing (sync, ctx-free) | — | `isActive !== true` → `'inactive'` |
| `attemptWindowStart` `:186-188` | `(at) => number` | — | — | `Math.floor(at / ATTEMPT_WINDOW_MS) * ATTEMPT_WINDOW_MS` |
| `recordSignInAttempt` `:204-233` | `(ctx: MutationCtx, emailRaw, outcome, now = Date.now())` | `signInAttempts.by_email_outcome_window` eq email · eq outcome · eq windowStart, `.first()` `:213-218` | patch `{ count+1, lastAt }` `:221` or insert `{ email, outcome, windowStart, count: 1, firstAt, lastAt }` `:225-232` | key is `capStoredEmail(normalizeEmail(emailRaw))` `:210`; returns `void` — no row id |
| `addressSendRecord` `:250-272` | `(ctx: QueryCtx, email, now) => { count, lastAt }` | `by_email_outcome_window` eq `capStoredEmail(email)` · eq `'sent'` · gte `attemptWindowStart(now − 1 h)`, `.collect()` | — | sums `count`, max `lastAt` over current + previous bucket |
| `withinAddressSendBudget` `:279-288` | `(ctx, email, now) => boolean` | via `addressSendRecord` | — | false if `now − lastAt < SEND_COOLDOWN_MS` or `count >= 5` |
| `deploymentSendCount` `:291-300` | `(ctx, now) => number` | `by_outcome_window` eq `'sent'` · gte previous bucket, `.collect()` | — | sums `count`; read bounded by the ceiling (`:132-136`) |
| `withinDeploymentSendCeiling` `:338-349` | `(ctx, now) => boolean` | via `deploymentSendCount` | `console.error('[sign-in] DEPLOYMENT SEND CEILING TRIPPED …', { sends, ceiling, windowStart, windowMs })` on refusal `:342-347` | no address in the log line |
| `replaceSignInChallenge` `:374-389` | `(ctx, email, codeHash, now = Date.now()) => expiresAt` | `signInChallenges.by_email` `.collect()` | delete all for address; insert `{ email, codeHash, expiresAt: now + SIGN_IN_CODE_TTL_MS, failedAttempts: 0 }` | `email` used as given — not normalised or capped here; TTL 10 min (`signInChallengeCore.ts:59`) |
| `discardSignInChallenge` `:405-417` | `(ctx, email, codeHash)` | `signInChallenges.by_email` `.collect()` | delete rows with matching `codeHash` | — |
| `decideSignInRequest` `:459-498` | `(ctx: MutationCtx, submittedEmail, now = Date.now()) => { send }` | see branch table | exactly one `recordSignInAttempt` per branch | normalises again `:464` |

`decideSignInRequest` branches, in order:

| # | Check | Line | Reads before it returns | Outcome written | `send` |
|---|---|---|---|---|---|
| 1 | `email === '' \|\| !isValidEmail(email)` | `:466-469` | none | `invalid-address` | false |
| 2 | `findMemberByEmail` → `ambiguous` | `:471-475` | `users.email` index `.take(2)` (`registration.ts:180-183`) | `inactive` | false |
| 2 | → `user === null` | `:476-479` | same | `not-registered` | false |
| 3 | `signInGateVerdict(user) !== 'ok'` | `:481-484` | same | `inactive` | false |
| 4 | `!withinAddressSendBudget` | `:486-489` | + address `sent` range | `throttled` | false |
| 5 | `!withinDeploymentSendCeiling` | `:491-494` | + deployment `sent` range | `throttled` | false |
| — | all passed | `:496-497` | + counter upsert read | `sent` | true |

`findMemberByEmail(ctx: QueryCtx, normalizedEmail)` (`registration.ts:173-187`) returns
`{ user: null, ambiguous: false }` for `''` without a read (`:177`).

The `sent` row is written inside the decision transaction, before any code is minted or mailed
(`signInGate.ts:97-103`, `:446-457`).

---

## 2. `signInAttempts` as it is

**Schema** — `convex/schema.ts:210-232`:

| Field | Validator | Line |
|---|---|---|
| `email` | `v.string()` — normalised, capped at 254 (`authGate.ts:43,119-121`) | `:212` |
| `outcome` | `signInOutcome` | `:213` |
| `windowStart` | `v.number()` — `floor(at / window) * window` | `:215` |
| `count` | `v.number()` | `:216` |
| `firstAt` | `v.number()` | `:217` |
| `lastAt` | `v.number()` | `:218` |
| `verifiedAt` | `v.optional(v.number())` — stamped on `sent` at redemption | `:224` |

**Indexes:** `by_email_outcome_window ['email','outcome','windowStart']` `:227`;
`by_outcome_window ['outcome','windowStart']` `:230`; `by_window ['windowStart']` `:232`.

**Outcome union** — `schema.ts:20-28`: `sent` · `invalid-address` · `not-registered` · `inactive` ·
`throttled` · `send-failed` · `redeem-failed`. Exported type `SignInOutcome` `:29`.

**Keying and aggregation.** One row per (normalised capped address, outcome, hour bucket) with a
`count`; a repeat in the same bucket patches `count` and `lastAt` (`signInGate.ts:220-222`). A `sent`
row therefore stands for every send to that address in that hour, not for one request. Readers sum
`count` over the current and previous bucket (`signInGate.ts:261,265-270,295-299`).

**Writers per outcome:**

| Outcome | Written by |
|---|---|
| `invalid-address`, `not-registered`, `inactive`, `throttled`, `sent` | `decideSignInRequest` `signInGate.ts:467,473,477,482,487,492,496` |
| `send-failed` | `recordAttempt` from `requestSignInCode` catch `signIn.ts:503` and from `deliverSignInCode` catch `signIn.ts:366` |
| `redeem-failed` | `consumeSignInChallenge` `otpRedeem.ts:259,285,296,308,324,346` |

**Readers per outcome:**

| Reader | Outcome(s) | Index / range | Line |
|---|---|---|---|
| per-address budget (`addressSendRecord`) | `sent` | `by_email_outcome_window`, two buckets, `.collect()` | `signInGate.ts:255-263` |
| deployment ceiling (`deploymentSendCount`) | `sent` | `by_outcome_window`, two buckets, `.collect()` | `signInGate.ts:292-297` |
| counter upsert (`recordSignInAttempt`) | the one being written | `by_email_outcome_window`, exact bucket, `.first()` | `signInGate.ts:213-218` |
| redemption stamp (`stampVerifiedSend`) | `sent` — newest by `lastAt`, patched only if `verifiedAt === undefined` | `by_email_outcome_window`, two buckets, `.collect()` | `otpRedeem.ts:191-214`, called `:350` |
| prune (`pruneSignInAttempts`) | all | `by_window` `lt now − 30 d`, `.take(256)`, self-continues via `ctx.scheduler.runAfter` | `crons.ts:246-265`; cron hourly `:20` `crons.ts:417-422` |
| erase (`eraseAddressKeyedRows`) | all, for one address | `by_email_outcome_window` eq email | `memberRemoval.ts:229-233` |

No app code reads `invalid-address`, `not-registered`, `inactive`, `throttled`, `send-failed` or
`redeem-failed` except the prune and the erase walk. No query exposes the table (`schema.ts:202-205`).

---

## 3. Kill-list — everything that describes or pins the floor or the address-in-scheduler shape

### 3a. Code that implements it

| Item | Location |
|---|---|
| `SIGN_IN_REQUEST_FLOOR_MS = 1_000` | `convex/signIn.ts:420` |
| `padToRequestFloor` | `convex/signIn.ts:433-443` |
| `startedAt` capture | `convex/signIn.ts:478-479` |
| `await padToRequestFloor(startedAt)` | `convex/signIn.ts:510` |
| decision awaited inside the public action | `convex/signIn.ts:489-492` |
| `scheduler.runAfter(0, deliverSignInCode, { email })` — the address as scheduler argument | `convex/signIn.ts:495` |
| `deliverSignInCode` args `{ email: v.string() }` | `convex/signIn.ts:348` |
| `openSignInAttempt` returning `{ send }` to the action | `convex/signIn.ts:242-247` |

Every reference to `SIGN_IN_REQUEST_FLOOR_MS` (grep, whole repo excluding `node_modules`):
`convex/signIn.ts:42,79,389-420,423,434`; `convex/signIn.test.ts:11,26,152`; `convex/http.ts:51`;
`docs/guides/auth.md:279`. Plus task records: `docs/2-tasks/T036-…/task.md`, its
`implementation/phase-2-gate.md`, `phase-6-tests.md`, `phase-8b-docs.md`, `review-followups.md`,
`phase-5b-crons-erase.md`; `docs/2-tasks/_index/2026-09.md` (T036, T039 rows); the T036 security code
review.

### 3b. Code comments and docstrings

| Location | What it states |
|---|---|
| `convex/signIn.ts:28-31` | constant-shape condition 2 includes "the pad cannot throw by construction" |
| `convex/signIn.ts:33-69` | CONSTANT LATENCY block: padding mechanism (`:40-43`), why padding over always-schedule (`:45-52`), `setTimeout` precondition — action-only sleep op (`:54-60`), residual leak (`:62-69`) |
| `convex/signIn.ts:71-79` | per-IP paragraph: "with its cost, which the floor multiplies … beside `SIGN_IN_REQUEST_FLOOR_MS`" |
| `convex/signIn.ts:139-143` | `SendSignInCode`: caller "answered `null` a second ago by an action that never awaited this" |
| `convex/signIn.ts:235-241` | `openSignInAttempt`: returns `{ send }` so "the action above has nothing to leak" |
| `convex/signIn.ts:294-331` | `deliverSignInCode` block: code never through the scheduler (`:311-315`); dev-log reason (`:316-324`); "The address does cross — that is unavoidable for any hand-off … `convex/memberRemoval.ts` names it as the one location its erase path cannot reach" (`:326-331`) |
| `convex/signIn.ts:388-419` | floor docstring: branch cost list (`:392-394`), may be raised never lowered (`:395-397`), permit cost (`:402-413`), remedy is a per-IP front end (`:415-418`) |
| `convex/signIn.ts:422-432` | pad docstring: cannot throw; loses constant latency rather than constant shape |
| `convex/signInGate.ts:11-15` | module wraps into "the one decision mutation, the scheduled deliver action and the public request action" |
| `convex/signInGate.ts:97-103` | `sent` row written inside the decision mutation, before the send |
| `convex/signInGate.ts:423-457` | `decideSignInRequest` docstring: returns `{ send }` only; one row per branch; decides but does not mint; "a `sent` row can exist for a moment with no challenge behind it" |
| `convex/memberRemoval.ts:63-107` | `_scheduled_functions` residual: `requestSignInCode` schedules `deliverSignInCode` with `{ email }` (`:67-74`); cannot be deleted (`:76-82`); the id-shaped alternative "is simply not the shape shipped" (`:84-91`); bounded by platform retention (`:93-98`); never a code (`:100-106`) |
| `convex/memberRemoval.ts:208-212` | `decideSignInRequest` files a missing address as `invalid-address` keyed on `''` |
| `convex/crons.ts:113-119` | `_scheduled_functions` "persists the arguments of every scheduled call, which for `signIn.deliverSignInCode` includes the address somebody typed … the fourth place a person's address lives" |
| `convex/http.ts:36-39` | moving `requestSignInCode` onto the router means rebuilding "its own constant-shape boundary" |
| `convex/http.ts:46-59` | "the request floor multiplies it … pads every call to a one-second floor and holds one of the deployment's concurrent-action permits"; "Lowering the floor is not the remedy" |
| `convex/gates.ts:19-20` | `systemAction` audience: "a scheduled send" |
| `convex/gates.ts:342-349` | `publicAction`: properties built because of the one endpoint — "constant shape, constant latency, a send budget, a deployment ceiling, an attempt record" |
| `convex/gates.ts:364-366` | "Do not add a `publicMutation` … this backend has no unauthenticated write" |
| `convex/otpRedeem.ts:147-149` | "the same fact `convex/signIn.ts` pads its latency to protect on the request side" |
| `convex/otpRedeem.ts:152-156` | "Constant LATENCY is a property of the request path only" |
| `convex/signInChallengeCore.ts:78-86` | the scheduled deliver action mints the code and hands only the hash to the storing mutation |
| `src/auth/sign-in-form.tsx:37-40` | "a 'no account found' here would reopen the membership oracle the server pads its latency to close" |

The two `_scheduled_functions` descriptions differ: `crons.ts:114-115` says the argument is "the address
somebody typed"; `memberRemoval.ts:70-74` and `auth.md:321-324` say only a member's address reaches it.

### 3c. Tests and test support

| Location | What it pins |
|---|---|
| `convex/signIn.test.ts:1-21` | header: "every caller gets the same answer (`null`) after the same wait (the fixed floor)"; "THE FLOOR, UNDER FAKE TIMERS" |
| `convex/signIn.test.ts:26` | imports `SIGN_IN_REQUEST_FLOOR_MS` |
| `convex/signIn.test.ts:59-64` | `request()` measures fake-clock `elapsed` around `settle(t.action(requestSignInCode))` |
| `convex/signIn.test.ts:130-165` | "waits out the same floor on every branch": six branches, each `null after ${SIGN_IN_REQUEST_FLOOR_MS}ms` (`:152`) |
| `convex/test.helpers.ts:51-64` | `useBackendClock` — comment: faked `setTimeout` "holds the request action's latency pad too" (`:54-56`) |
| `convex/test.helpers.ts:81-107` | `settle` — comment: "a call padded to a one-second floor comes back with the clock exactly one second later" (`:87-89`) |
| `convex/gates.test.ts:57-64` | `PINNED_UNAUTHENTICATED` `signIn.ts:requestSignInCode`, builder `publicAction`, `why` ends "and is padded to a fixed floor" (`:62`) |
| `convex/signInInvariants.test.ts:349-354` | pin 5: inside `requestSignInCode`, `normalizeEmail(` precedes `/\bopenSignInAttempt\b/` |

### 3d. Docs

| Location | What it states |
|---|---|
| `docs/guides/auth.md:30` | `signIn.ts` row: "the scheduled action that mints and mails the code" |
| `docs/guides/auth.md:43-50` | *How a sign-in runs* step 1: "never answers in under one second. Behind that boundary one mutation decides … On `send`, a scheduled action mints the code" |
| `docs/guides/auth.md:88-90` | unauthenticated set pinned in `PINNED_UNAUTHENTICATED` |
| `docs/guides/auth.md:182-183` | open sign-up step 5: suppressed address refused with "same `null`, same floor" |
| `docs/guides/auth.md:192-194` | "What stays: … the one-second floor" |
| `docs/guides/auth.md:278-283` | *Limits*: "pads to `SIGN_IN_REQUEST_FLOOR_MS` (one second) … The floor may be raised — each raise lengthens the permit hold" |
| `docs/guides/auth.md:292-301` | *Limits*: "The drop has a cost, and the floor multiplies it" — permit numbers, 10–20×, "Lowering the floor is not a remedy" |
| `docs/guides/auth.md:318-324` | *Operating it*: `_scheduled_functions` holds `{ email }` of the scheduled send; privacy policy names it |
| `docs/specifications/sign-in-identity.md:134-142` | *Sign-in goes through the app's two actions* step 3: "The action decides in constant shape … On a hit it mints a ticket and **schedules** the send … its latency is made constant by one of the mechanisms in Constant shape" |
| `docs/specifications/sign-in-identity.md:231-287` | *Constant shape, and what it protects*: two mechanisms — branch-free action (`:244-250`, cost: every address in `_scheduled_functions`) and fixed floor (`:251-256`); open-signup relaxation (`:258-279`); constant shape stays (`:281-287`) |
| `docs/specifications/sign-in-identity.md:754` | *Key code*: `requestSignInCode` — "validate, record, gate, ticket, schedule the send" |

---

## 4. Constraints the redesign meets

### 4a. Scheduler — platform facts

| Fact | Source |
|---|---|
| `ctx.scheduler` exists on a mutation ctx | `node_modules/convex/dist/esm-types/server/registration.d.ts:83` (`GenericMutationCtx.scheduler: Scheduler`), convex 1.41.0 |
| `ctx.scheduler` exists on an action ctx | same file `:312` (`GenericActionCtx`) |
| a query ctx has no `scheduler` | same file `:166-215` (`GenericQueryCtx`) — no `scheduler` member |
| a mutation (internal included) can schedule an action | `scheduler.d.ts:10` — `SchedulableFunctionReference = FunctionReference<"mutation" \| "action", "public" \| "internal">`; `runAfter` / `runAt` accept it (`:82,109`) and return `Id<"_scheduled_functions">` |
| a scheduled function's own ctx is a normal mutation/action ctx, so a scheduled mutation can schedule again | same types; used in this repo by mutation → mutation self-continuation `crons.ts:211,261,383`. No mutation in this repo schedules an action today; `gates.ts:416-417` describes the pattern |
| scheduling from a mutation is atomic with its commit: "if the mutations fails, no function will be scheduled"; `runAfter(0)` from a mutation runs "after this mutation commits" | docs.convex.dev/scheduling/scheduled-functions; `scheduler.d.ts:37,63` |
| scheduling from an action "does not depend on the outcome of the function" | same doc page |
| scheduled mutations execute exactly once, retried on internal errors; scheduled actions at most once, not retried | `scheduler.d.ts:16-20`; same doc page |
| auth is not propagated to a scheduled function | same doc page |
| one function may schedule up to 1000 functions, total argument size 8 MB | same doc page |
| completed scheduled-function results are kept 7 days | same doc page |
| `_scheduled_functions` fields: `name`, `args: any[]`, `scheduledTime`, `completedTime?`, `state` (`pending` / `inProgress` / `success` / `failed{error}` / `canceled`) | `node_modules/convex/dist/esm-types/server/schema.d.ts:476-495` |
| readable from a query or mutation via `ctx.db.system` | `database.d.ts:101-118` |
| an action has no `ctx.db` | `gates.ts:332-334` (the repo's statement); action ctx type exposes `runQuery`/`runMutation`/`runAction`/`scheduler`, `registration.d.ts:259-320` |
| mint and hash are treated as action-only in this repo | `signInChallengeCore.ts:78-86` (mint; "a question this repo has not answered" for the mutation runtime); `otpRedeem.ts:222-226` (hash via `crypto.subtle` treated as action-side); `signIn.ts:305-310` |
| a timer (`setTimeout` sleep) exists only in the action environment | `signIn.ts:54-60`, citing `convex-backend` `crates/isolate/src/environment/action/task_executor.rs` |
| the permit a public action holds, 64 / 512 concurrent actions, HTTP actions share the pool, 10 s wait before `TooManyConcurrentRequests` | T036 security code review, Medium row and references (`convex-backend` `application_function_runner/mod.rs`, `knobs.rs`) |

### 4b. `convex-test` 0.0.53 — how scheduled functions run

- A schedule call (`1.0/schedule`) inserts a `_scheduled_functions` row `{ args: [parsedArgs], name,
  scheduledTime, state: { kind: 'pending' } }` into the calling transaction's pending writes, then queues
  a global `setTimeout` for `max(0, scheduledTime − Date.now())` (`node_modules/convex-test/dist/index.js:1061-1133`).
- When the timer fires, a job whose row is gone (the scheduling mutation rolled back) or `canceled` is
  skipped (`:1090-1098`); otherwise the row goes `inProgress` → `success` / `failed` (`:1099-1127`).
  Scheduled functions run with no auth (`:1085-1088`).
- From an action, scheduling goes through `1.0/actions/schedule` (`:1056-1060`).
- `finishInProgressScheduledFunctions()` awaits only jobs whose timer already fired (`:1338-1356`).
- `finishAllScheduledFunctions(advanceTimers, maxIterations = 100)` alternates `advanceTimers()` with
  waiting on in-flight jobs, pumping `MessageChannel` up to 10 000 times per iteration, and throws after
  100 iterations (`:1802-1841`) — a job that schedules another is picked up on the next iteration.
- Transactions: `commit` / `rollbackWrites` on the fake DB (`:196-221`); top-level functions run one at a
  time (`:1358-1380`).

How this repo drives it (`convex/test.helpers.ts`):

- `useBackendClock()` fakes `setTimeout`, `clearTimeout` and `Date`, clock at `FIXED_NOW`
  (2026-09-23 12:10 UTC) (`:49,61-64`). Scheduled functions and the pad both sit on the faked
  `setTimeout` (`:54-58`).
- `settle(pending)` loops `vi.runOnlyPendingTimers()` + one real macrotask until the promise settles,
  max 10 000 pumps (`:91-107`). `runOnlyPendingTimers` fires every pending faked timer, which includes
  `convex-test`'s scheduled-function timers.
- Suites finish scheduled work with `t.finishAllScheduledFunctions(vi.runAllTimers)`
  (`signIn.test.ts:94,117,154,174,192`; `crons.test.ts:78,104`).
- `_scheduled_functions` is read in a test with `t.run(ctx => ctx.db.system.query('_scheduled_functions').collect())`
  (`signIn.test.ts:120`).
- `modules` glob loads every `convex/**/*.*s` except tests, `.d.ts`, `test.helpers.ts`,
  `test.sourceScan.ts` (`test.helpers.ts:30-36`), so a new module is picked up without edits.

### 4c. Repo-local structural pins a new shape meets

| Pin | Location | What it requires |
|---|---|---|
| pin 3 | `convex/gates.test.ts:111-150` | every function defined with a builder from `gates.ts`; no module but `gates.ts` imports a raw builder |
| pin 4 — no `publicMutation` | `gates.test.ts:157-159` | `gates.ts` defines no `publicMutation` |
| pin 4 — unguarded builders | `gates.test.ts:161-181` | the only unguarded builders are exactly `{ publicAction: 'action', publicQuery: 'query' }` (`:76`) |
| pin 4 — pinned set | `gates.test.ts:183-203` | `publicAction` / `publicQuery` define exactly the `PINNED_UNAUTHENTICATED` entries, by `module:export ← builder` |
| pin 4 — argument | `gates.test.ts:205-208` | each pinned `why` ≥ 60 characters |
| pin 4 — no HTTP route | `gates.test.ts:210-221` | no `.route(` in any module; `PINNED_HTTP_ROUTES` empty (`:80`) |
| pin 5 — request path | `signInInvariants.test.ts:349-354` | `signIn.ts` imports `normalizeEmail` from `./authGate`; in `requestSignInCode`, `normalizeEmail(` precedes `openSignInAttempt` |
| pin 5 — no lowercasing | `signInInvariants.test.ts:295,326-332` | `signIn.ts`, `signInGate.ts`, `memberRemoval.ts`, `otpRedeem.ts`, `registration.ts` call no `.toLowerCase(` |
| pin 7 | `signInInvariants.test.ts:402-424` | `_generated/api.d.ts` (hand-maintained) lists exactly the modules codegen would; a new top-level module means editing it (`auth.md:372-375`) |
| module presence | `signInInvariants.test.ts:79-96`; `gates.test.ts:122-124` | `signIn.ts`, `signInGate.ts` among the scanned modules |

### 4d. Existing tests that exercise or pin the current request path

| Test | Location | What it depends on |
|---|---|---|
| answers registered and unregistered alike | `signIn.test.ts:84-102` | `api.signIn.requestSignInCode` via `settle`; one challenge for the member only after `finishAllScheduledFunctions`; one mailed code |
| malformed / wrong-typed / missing address | `signIn.test.ts:104-128` | `{}` accepted by the validator (`:115`); **`_scheduled_functions` empty** after four refused requests (`:120-121`); outcome strings `:123-127` |
| same floor on every branch | `signIn.test.ts:130-165` | `SIGN_IN_REQUEST_FLOOR_MS`; `elapsed` equal across six branches (`:152`); second `MEMBER` request `throttled` because the first request's decision wrote `sent` before returning (`:140-141,157-164`) |
| development sender off | `signIn.test.ts:167-181` | `sent ×1` + `send-failed ×1` — `sent` written before the send (`:178-180`) |
| whole chain, three spellings | `signIn.test.ts:183-224` | request → scheduled deliver → mailed code → `consumeSignInChallenge`; one `sent` row stamped `verifiedAt` (`:220-222`) |
| request-path normaliser pin | `signInInvariants.test.ts:349-354` | the names `requestSignInCode` and `openSignInAttempt` |
| unauthenticated-set pin | `gates.test.ts:57-64,183-208` | `signIn.ts:requestSignInCode ← publicAction`; `why` text |
| erasure seed | `memberRemoval.test.ts:53-55` | `storeChallenge` → `internal.signIn.storeSignInChallenge`; `internal.signIn.recordAttempt` called with `outcome: 'sent'` and `'redeem-failed'` |
| redemption suite | `otpRedeem.test.ts:67-327` (every `storeChallenge` call) | `internal.signIn.storeSignInChallenge` `{ email, codeHash }` → `expiresAt` |
| challenge prune | `crons.test.ts:51-53` | same `storeChallenge` helper |
| fixture helper | `test.helpers.ts:148-155` | `internal.signIn.storeSignInChallenge` signature and return |
