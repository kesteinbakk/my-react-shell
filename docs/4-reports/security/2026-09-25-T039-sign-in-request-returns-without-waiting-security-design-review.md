# T039 — the sign-in request returns without waiting: security design review
**Verdict: ENDORSE WITH CONDITIONS**

**Type:** review
**Date:** 2026-09-25
**Agent:** review-security
**Scope:** Pre-implementation review of the T039 Plan (`docs/2-tasks/T039-sign-in-request-returns-without-waiting/task.md` → *Plan*). It is checked against the current request path in `convex/signIn.ts`, `signInGate.ts`, `memberRemoval.ts`, `crons.ts` and `gates.ts`, and against `docs/specifications/sign-in-identity.md`. Line numbers refer to HEAD `f589189`. Platform limits were re-read from the Convex docs today. This review is read-only; nothing was run.

---

## Summary

**Build it.** The redesign does what it claims:

- The request path does the same work for every address, by construction.
- It holds an action permit for one short mutation instead of a full second.
- No address reaches `_scheduled_functions`.

The T036 Medium measured the 1 s floor on three things: permit cost, timing, and personal data in the scheduler. The redesign is better on all three. There is no Critical and no High finding.

**What it does not do is remove the cost of a flood.** Every request becomes one queued scheduled job. On Free/Starter the scheduler runs 8 jobs at a time, so a flood can build a queue that:

- delays every legitimate code;
- outlasts the flood;
- at 1,000,000 outstanding jobs, stops scheduling for the whole deployment.

That is still a narrower failure than today's. Session refresh keeps working, and it takes roughly an order of magnitude more traffic to do harm. So it is acceptable as a stated residual (Condition 4), and it is not a reason to stop.

**It also fixes three things nobody asked it to:**

- **An erased person can no longer get a code.** Today, a member erased between the decision and the send still gets a fresh challenge written and a code mailed, after the erasure. That is because the deliver action carries the address itself (`signIn.ts:347-359`). After the change the `sent` row is gone, and the deliver stops.
- **The `sent` row and the scheduled deliver become one transaction.** Today, when `runAfter` throws, a `sent` row can commit with nothing scheduled (baseline §1).
- **The ceiling log line moves off the caller's path.** It moves out of a mutation the caller's action awaits (`signInGate.ts:342`), into a scheduled mutation that no client awaits.

The public surface does not change: `requestSignInCode` and `release.getCurrentVersion` remain the only public functions, and every new function is a `systemMutation`.

## Conditions

Each condition is small, and each has a check that can fail.

1. **The request path is exactly two calls, and the pin is an allowlist.**
   - **`requestSignInCode`:**
     - Coerce and normalise the argument.
     - Make one `ctx.runMutation(internal.signIn.enqueueSignInRequest, …)` call.
     - `return null`.
     - The `catch` logs a line that carries no address, and it **makes no call**. Today's `recordAttempt(send-failed)` in the catch (`signIn.ts:502-507`) goes.
   - **`enqueueSignInRequest`:** one `ctx.db.insert('signInRequests', …)` and one `ctx.scheduler.runAfter(0, internal.signIn.processSignInRequest, { requestId })`, and nothing else.
   - **The Phase 4 pin states this as an allowlist, not as a denylist.**
     - What it checks: in each handler's masked source (the existing `declaration(maskNonCode(src), name)` helper), every occurrence of `ctx` must be one of those member calls.
     - What that rules out: `ctx` passed to a helper, `runQuery`, a second `runMutation`, `db.system`, or a read.
     - Why the planned version is not enough: a denylist of `db.query` / `db.get` misses all of those.
   - **Check:** put today's catch write back; the pin must fail.

2. **No address reaches the scheduler, and this is pinned by behaviour.**
   - **Every scheduled target validates ids only:**
     - `processSignInRequest` takes `{ requestId: v.id('signInRequests') }`.
     - `deliverSignInCode` takes `{ sentAttemptId: v.id('signInAttempts') }`.
   - **A `convex-test` runs the full chain three times:**
     - for a member, typed with capitals and surrounding spaces;
     - for a stranger, typed the same way;
     - once with the development sender off, to cover the failure path.

     It then reads every `_scheduled_functions` row through `ctx.db.system`, the way `signIn.test.ts:120` already does. It asserts that the row's JSON, `args` and `state` both, contains neither the typed nor the normalised address.
   - **Check:** the test passes after the change and fails against today's `deliverSignInCode({ email })`.
   - **This test is the pin.** The planned call-site scan ("every `runAfter` argument object carries ids only") may stay beside it, but it cannot replace it: a wrapper, a `runAt`, or an address in a failed job's error text would pass the scan.

3. **`signInRequests` retention and erasure are complete in the same change.**
   - **Retention:** a named constant beside the table, documented as the maximum age of any request row, whether processed, failed or still queued.
   - **The prune:**
     - It ranges `by_requested_at` below `now − retention`, whatever the row's processing state.
     - It deletes every row it reads.
     - It pages at `PRUNE_ROWS_PER_TRANSACTION` and continues itself while pages are full, in the `pruneSignInChallenges` shape (`crons.ts:196-215`).
     - It runs on a cron at least as often as the retention.
   - **Erase:**
     - `eraseAddressKeyedRows` (`memberRemoval.ts:214-246`) deletes `signInRequests` rows through `by_email`, using the key the enqueue stored.
     - `AddressErasureCounts` and the two erase `returns` validators gain a `requests` count.
   - **The processor:** when its row is missing, it returns with no write and no schedule.
   - **Check:** there are tests for three cases:
     - a straggler older than the retention is pruned;
     - an erase between the request and the processor leaves no attempt row, no job and no mail;
     - an erase between the processor and the deliver leaves no challenge and no mail.

4. **The flood residual is written down, replacing the permit text.**
   - **Where:**
     - the request path's comment in `convex/signIn.ts`, replacing the permit paragraph of the `SIGN_IN_REQUEST_FLOOR_MS` docstring (`:402-418`);
     - `docs/guides/auth.md` → *Limits*, replacing "The drop has a cost, and the floor multiplies it".
   - **What the text must say:**
     1. A request holds an action permit for one mutation round trip, as `auth:signIn` does.
     2. Every request is one scheduled job until it is processed. How fast those jobs are processed is capped by the plan's concurrent-scheduled-job limit: 8 on Free/Starter, 256 on Pro. On Free/Starter a flood can outpace it.
     3. The queue is first in, first out. A legitimate code waits behind it twice, once for the decision and once for the send. The wait lasts until the queue drains, not until the flood stops.
     4. At 1,000,000 outstanding scheduled functions the platform refuses more. Every mutation in the deployment that schedules then fails: sign-in, the prunes' continuations, and any scheduled work the copied app adds.
     5. The floor no longer throttles the tables strangers can grow. `signInAttempts` (30-day retention) grows at the request rate, and each request leaves a completed `_scheduled_functions` row, holding ids only, for 7 days.
     6. The remedy for hostile traffic is still a per-IP front end. To recover from a backlog, cancel the pending `signIn:processSignInRequest` runs in the dashboard's Schedules view; their request rows then fall to the prune.
   - **Check:** both texts carry all six points, and the floor and permit text is gone.

## Findings

| Severity | Location | Issue | Consequence if exploited | Fix |
|---|---|---|---|---|
| **Medium** | Plan → *The shape*, steps 2–3 (one scheduled job per request); *Questions* 3 | **The flood cost moves to the scheduler, and the Plan's one-line residual understates it.** "Delays legitimate decisions rather than blocking actions" leaves out four things: the delay outlasts the flood; a code waits twice; there is a deployment-wide cap of 1,000,000 outstanding scheduled functions; and the floor had been throttling storage growth as a side effect. | On Free/Starter, an unauthenticated script sending more than the scheduler can process (my estimate: a few hundred requests a second) delays every sign-in code by minutes, and the delay keeps growing. With about a million excess requests (roughly an hour at a net few hundred a second, less at higher rates), scheduling fails across the deployment. No data is exposed. | Condition 4. The structural alternative is in §2; it is the owner's call. |
| Low | Plan step 1 and Phase 4 pin; `convex/signIn.ts:497-508` | **Today's catch performs an address-keyed upsert, and the planned pin would not see it.** `recordAttempt` is `recordSignInAttempt`, which reads and then inserts or patches (`signInGate.ts:213-232`). That is the pattern the Plan rejected `signInAttempts` for. The pin looks for `db.query` / `db.get` in the handlers, but this read happens behind `ctx.runMutation`. | An attacker who drives the scheduler to its cap makes every enqueue fail, and every request then runs the upsert. That is a sub-millisecond "was this address asked for this hour" signal. Under pool saturation, the second mutation also holds the caller's action permit through a second wait. | Condition 1. |
| Low | Phase 4 pin "every `runAfter` argument object carries ids only" | **A call-site scan cannot see through a wrapper, a `runAt`, or a failed job's error text.** | An address could return to `_scheduled_functions` while the pin stays green. | Condition 2. |
| Low | Plan → *The carrier* ("normalise and length-cap") | **Capping before the unchanged decision changes the verdict for an overlong input.** Today a string over 254 characters is refused as `invalid-address`. Capped first, its 254-character prefix is validated and looked up instead. | Nothing escalates, because the prefix is a string the caller could have typed. It is a quiet deviation from "the server validates the shape". | Store at most `MAX_STORED_EMAIL_LENGTH + 1` characters. Anything longer is invalid either way, so the processor refuses it and files it under the capped key as today. Alternatively, refuse an overlong string in the action before the enqueue. Real addresses (254 or fewer) keep the erase key. The only rows it misses are overlong strings no mailbox has, and they live only until processed or pruned. |
| Low | Plan step 4; `recordSignInAttempt` gaining a return id | **The deliver turns whatever attempt id it is given into a code in that row's inbox.** `recordSignInAttempt` will now return an id for every outcome, not only `sent`. Separately, its failure bookkeeping (`send-failed`, drop the challenge; `signIn.ts:365-378`) needs the address, and the action now has the address only once the store has returned it. | Today, nothing: only the processor passes an id, and only on `send: true`. A future wrong-id bug would mail codes to non-members outside the send budget. Redemption would still refuse them (`otpRedeem.ts:344-348`). A store that fails or loses its reply leaves no `send-failed` row. | The store mutation stops unless the row exists **and** `outcome === 'sent'`, a positive check. `send-failed` and the drop take `sentAttemptId` and read the address from the row, so the action needs the address only for `sendCode`. |

**Not added to `~/Developer/security-optimizations.md`:** this review was scoped read-only apart from this file.

## Audit

### 1. Constant time by construction: it holds, given Condition 1

After the change, the request path is this:

- **`requestSignInCode`:** coerce and normalise the caller's own string, whose cost scales with its length and nothing else; one `runMutation`; `return null`.
- **`enqueueSignInRequest`:** one insert and one `runAfter(0, …)`. It reads nothing.

I checked each way the work could still vary with another person's state:

- **Handler branches:** there are none. Nothing is read, so there is nothing to branch on.
- **Index writes:** `by_email` and `by_requested_at` are not unique. An insert writes an index entry without looking up the keys already there, so its cost does not depend on whether the address was asked for before. "Always insert, never upsert" is enough. The read-then-insert-or-patch it avoids is the timing difference the Plan correctly refuses to reuse `signInAttempts` for.
- **OCC:** a transaction with an empty read set cannot be invalidated by a concurrent commit, so the enqueue is never retried. That rules out the one route by which contention on the same address could have reached the caller's clock. Processors for members do conflict with each other on the `sent` ranges, but that happens behind the scheduler, where the caller cannot time it.
- **Response and logs:** see §3.

The one gap is today's catch, covered by the Low finding above and by Condition 1. Two residuals from T036 do not move: the redemption-timing Low (one extra write when a challenge exists), and a stranger's ability to lock one member out for an hour by spending their budget of 5 sends.

### 2. The DoS profile

**Platform limits** (Convex limits page, read 2026-09-25):

| Pool | Free/Starter | Pro |
|---|---|---|
| Concurrent Convex-runtime and HTTP actions | 64 | 512 |
| Concurrent mutations | 16 | 256 |
| Concurrent scheduled jobs | 8 | 256 |
| Outstanding scheduled functions | 1,000,000 | 1,000,000 |

**What one request consumes:**

| | Today (floor) | After |
|---|---|---|
| Action permit | ≥ 1 s | one mutation round trip |
| Mutations | 1 (the decision) | 1 enqueue (insert + schedule), then 1 scheduled (the decision) |
| Scheduler | a deliver job, for members only | a processor job for every request, plus a deliver job for members |
| Rows | one attempt upsert | a short-lived request row, one attempt upsert, and a completed `_scheduled_functions` row kept 7 days (ids only) |

**What a flood does on Free/Starter:**

| | Today | After |
|---|---|---|
| **Rate that starts doing harm** | about 64 requests a second fills the action pool | more than the scheduler can process: 8 slots × a decision taking tens of milliseconds, so a few hundred a second |
| **What breaks** | Every action: sign-in, session refresh (members drop out as their one-hour tokens expire), and every app action. | New codes arrive late, first in first out, and they wait twice. Session refresh and every other function keep working until the flood also fills the mutation pool, which takes the same rate as flooding any public function. |
| **When the flood stops** | recovers at once | the delay lasts until the backlog drains |
| **Sustained** | as above | at 1,000,000 outstanding functions, every scheduling mutation in the deployment fails |
| **Growth of tables strangers can write** | limited by the pool to about 64 new strings a second | grows at the request rate |

**The limits are documented; the rates are my estimates, not measurements.** The enqueue reads nothing and has twice as many slots as the scheduler, so on Free/Starter one script can add jobs faster than they are processed. On Pro, the scheduler has as many slots as the mutation pool, and the backlog is a weak lever.

**Is this an acceptable residual? Yes, once it is stated.**

- Doing harm takes more traffic.
- The harm is narrower: sign-in is delayed rather than everyone being signed out.
- The cap takes about a million excess requests.
- The per-IP front end that the scaffold already names as the remedy fixes both the old problem and the new one.

**The mail limits still hold exactly.** Each decision is still one serializable mutation that reads the `sent` ledger and writes to it:

- **Two processors for one address:** both read that address's `sent` range (`signInGate.ts:255-263`) and one writes into it, so they conflict and run one after the other. The second sees the first's row and is refused by the cooldown.
- **The deployment ceiling:** it reads the deployment-wide `sent` range (`:292-297`), so any two member sends serialize the same way.
- **What moves:** only `now`, which becomes the time of processing instead of the time of the request. Every limit is measured between sends, so nothing loosens.

The limits stay as today: 5 per address per hour, 60 s apart, and 300 per deployment per hour.

**If the owner wants the cap gone rather than stated:** take the queue out of the scheduler.

- **The change:**
  - The request path only inserts; it loses its `runAfter` as well.
  - A short-interval cron drains `signInRequests` in pages, and continues itself while work remains.
- **What that buys:**
  - The scheduler never holds more than one drainer continuation plus the deliver jobs.
  - The backlog lives in an app table that the prune bounds.
- **What it costs:**
  - Every sign-in waits up to one cron interval.
  - The drainer runs several decisions per transaction. Each ceiling read can scan up to 600 rows, which must be budgeted against the 32,000-document scan limit.

That is a design change, not a condition.

### 3. The id-carrier

**Where an address could still show up:**

- **`_scheduled_functions` arguments:** after the change it receives `{ requestId }` and `{ sentAttemptId }`, plus the prunes' `{}` and `{ after }`. None of them holds an address or a code. The one call that passes an address today (`signIn.ts:495`) is the one being removed.
- **Failed-job records:** a failed scheduled function keeps its error in `state` for 7 days. Nothing on the new path throws an error that carries an address: `decideSignInRequest` refuses by returning, and the deliver catches everything. Condition 2 reads `state` as well as `args`, so that stays true.
- **Logs a caller's client can read:** after the change, the only functions a client awaits are `requestSignInCode` and the enqueue it calls. Neither logs an address. The catch logs `err.message` from a mutation whose one string argument cannot fail validation. The ceiling line and the development sender's line both run in scheduled functions, which have no calling client.
- **The response:** `returns: v.null()`, unchanged. The `requestId` must never leave the server: a later "did my code go out?" read keyed on it would rebuild the oracle. The `v.null()` return is the pin for that.

**Reading the address back from an aggregated `sent` row is exact.**

- A row is identified by (address, `sent`, hour).
- After insert, `recordSignInAttempt` only patches `count` and `lastAt`, and redemption only patches `verifiedAt`, so `email` never changes.
- Concurrent sends to different addresses land on different rows. Sends to one address in one hour land on one row, which holds that address.
- On the patch path the returned id is `existing._id`; on the insert path it is the new row's id. Both name the right address.

**Erasure between the hops:**

- **Between request and processor:** the erase walk deletes the request row (Condition 3). The processor finds nothing and returns, so nothing is written after the erasure.
- **Between processor and deliver:** the erase deletes the `sent` row, which `memberRemoval.ts:229-233` already walks. The deliver's store finds nothing and stops, so there is no challenge and no mail. This closes today's race.

### 4. The `signInRequests` table

It holds addresses anyone can type, so it needs the full treatment. The Plan has the three parts (retention, prune, erase walk), and Condition 3 fixes the details.

- **The prune deletes by age, whatever the processing state.** Under a backlog it will delete requests whose processors are still queued. That is correct: the age bound is the retention promise, and it turns those jobs into no-ops that drain faster. It has to be the stated intent, though, because the Plan describes the prune as being for "a processor that failed".
- **It pages and continues itself,** like the other three prunes, for the reason `crons.ts:27-36` gives: strangers can grow the table as fast as they can send. Under a backlog, its continuations queue behind the flood like every other job. So during a flood the table is really bounded by the backlog, not by the retention. That is part of Condition 4's statement.
- **Failed processors cannot strand rows forever, as long as the prune ships in the same change.**
  - A processor that fails with a developer error rolls back its own delete and is not retried, so its row waits for the prune.
  - Without the prune, that row would stay forever, which is why the prune has to ship in the same change (Phase 3 does that).

### 5. Exactly-once and at-most-once

**What each hop guarantees:**

- **Enqueue:**
  - Its insert and its schedule commit together or not at all.
  - It is never retried by OCC, because it has no read set.
  - If the action loses the reply after the commit, the request still runs, and the caller got `null` either way.
- **Processor:**
  - It is a scheduled mutation, so it runs exactly once.
  - The delete, the decision, the `sent` row and the deliver schedule are one transaction. So a request is decided at most once, even if something scheduled it twice.
- **Duplicate requests** (double click, client retry):
  - They become two rows and two decisions, and the 60 s cooldown makes the second `throttled`.
  - The budget collapses duplicates. No dedupe is needed, and none may be added on the request path, because it would be a read.
- **Deliver:**
  - It is a scheduled action, so it runs at most once, and no code is minted twice.
  - Even a double run could not leave two live codes, because `replaceSignInChallenge` keeps only the latest.
  - A deliver lost to a transient failure leaves a `sent` row with no challenge, and the member waits out the cooldown, as today.

**A decision can be lost in two places:**

- **A developer error in the processor.** The job fails, everything rolls back, and the request row waits for the prune. No attempt row records it; the only trace is the failed job in the dashboard.
- **The scheduler cap.** The enqueue rolls back, and the only trace is the action's log line.

Both are acceptable. The first belongs in the docs, because today's text says every failure behind the boundary becomes a `send-failed` row (`signIn.ts:11-14`).

## Answers to the Plan's questions

1. **Keep the `publicAction`.**
   - **What a public mutation would save:** the action permit. After the change, though, the permit is held only for one mutation round trip, which is what `auth:signIn` holds for its own `auth:store` call.
   - **Which pools a flood fills first:** on Free/Starter, mutations (16) and scheduled jobs (8). Both shapes use those identically.
   - **What only the action gives:**
     - A `catch` that turns any platform failure into the same `null`, the scheduler cap included. A mutation cannot catch a failure of its own commit.
     - It keeps the pinned statement that this backend has no unauthenticated write builder (`gates.ts:364-366`, `gates.test.ts:157-159`).
   - **The one cost:** while the mutation pool is full, each request holds its action permit as it waits for a mutation slot, so a flood on the mutation pool also presses on the action pool. `auth:signIn` behaves the same way, so an attacker gains nothing new from it.
2. **Enqueue malformed input; don't refuse it on the request path.**
   - Refusing it on the request path would leak nothing, because the only fact it branches on is the caller's own input.
   - It would also buy nothing. It saves a job only for malformed strings, and an attacker can generate well-formed addresses for free.
   - One path is simpler to pin, and Condition 1's allowlist assumes it.
   - One wrinkle: the carrier's cap must not change the verdict (the overlong-input Low).
3. **The backlog is acceptable as the residual, but only when stated with the shape in §2 (Condition 4).** The Plan's one-line version understates it. The send ceiling, the per-address budget and the cooldown still limit mail exactly (§2).
4. **Nothing is missed on the scheduler path. Beside it there are two misses, one hardening, and one thing to keep:**
   - **Miss:** today's catch write (Condition 1).
   - **Miss:** the deliver's failure bookkeeping, which needs the address (the last Low finding).
   - **Hardening:** pin by behaviour, including failed-job `state` (Condition 2).
   - **Keep:** the `requestId` never leaves the server.

## References

- `docs/2-tasks/T039-sign-in-request-returns-without-waiting/task.md` → *Plan*, *Questions for the reviews*
- `docs/2-tasks/T039-sign-in-request-returns-without-waiting/baseline-review.md`: §1 (the request path, and the `sent`-without-schedule path), §4a (scheduler facts), §4c (pins)
- `docs/4-reports/security/2026-09-23-T036-scaffold-ships-the-sign-in-gate-security-code-review.md`: the Medium finding answered here, and the redemption-timing Low (unchanged)
- `convex/signIn.ts:347-382, 402-418, 471-513`; `convex/signInGate.ts:204-233, 250-300, 338-349, 459-498`; `convex/memberRemoval.ts:63-107, 155-159, 214-246, 362-413`; `convex/crons.ts:27-36, 113-119, 148, 196-215`; `convex/gates.ts:364-366`; `convex/otpRedeem.ts:344-348`
- Convex limits, docs.convex.dev/production/state/limits (read 2026-09-25):
  - concurrency: queries and mutations 16 / 256; Convex-runtime and HTTP actions 64 / 512; scheduled jobs 8 / 256;
  - outstanding scheduled functions: 1,000,000;
  - per transaction: 32,000 documents scanned.
- Convex scheduling, docs.convex.dev/scheduling/scheduled-functions:
  - mutations run exactly once and actions at most once;
  - results are kept for 7 days after completion;
  - runs can be cancelled from the dashboard.
