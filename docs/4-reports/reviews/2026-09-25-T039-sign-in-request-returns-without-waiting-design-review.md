# T039 — design review (pre-implementation)

**Type:** review
**Date:** 2026-09-25
**Agent:** code-investigator (design review)
**Scope:** the *Plan* and *Questions for the reviews* in
`docs/2-tasks/T039-sign-in-request-returns-without-waiting/task.md`, against `baseline-review.md` and
the code on `main` at `f589189`: `convex/{signIn,signInGate,schema,memberRemoval,crons,authGate,registration,otpRedeem}.ts`,
`convex/{signIn,signInInvariants,gates,memberRemoval,crons}.test.ts`, `convex/test.{helpers,sourceScan}.ts`,
`node_modules/convex-test` 0.0.53, `node_modules/convex` 1.41 types, and the Convex limits page.
Security is left to the parallel review. Nothing was run.

---

## Summary

**Status: Needs Changes.** The shape fits the code. The decision can move into a scheduled mutation
without changing what it decides, and reading the address back from the `sent` row gives exactly the
string the current code passes. Five changes to the Plan before building, none of which reverses it:

- the decision's return has to carry the row id (M1);
- the deliver's failure path has to be keyed on the id too (M2);
- the length cap on the request row must not change what the decision sees (M3);
- the phase boundaries need moving (M4);
- the work the new table owes is assigned to no phase (M5).

---

## 1. Fit with what exists

**The decision moves cleanly.** `decideSignInRequest(ctx: MutationCtx, submittedEmail, now = Date.now())`
(`signInGate.ts:459-463`) takes nothing from its caller that a scheduled mutation cannot give it:

- it normalises its own input again (`:464`);
- its `now` defaults to the transaction's own clock (`:462`);
- every read and write is inside the one transaction;
- two processors racing on one address are serialised by OCC over the same `sent` ranges
  (`:255-263`, `:292-297`), exactly as two `openSignInAttempt` calls are today.

What the current action supplies around it, and what becomes of each:

| The action does today | After | Effect |
|---|---|---|
| catches a throw from the decision and records `send-failed` (`signIn.ts:497-508`) | the scheduled mutation fails; its request row stays until the prune | the `send-failed` row for "the decision threw" is gone — minor m3 |
| schedules the deliver **after** the decision commits (`:494-496`) | scheduled **inside** the decision's transaction | better: the `sent` + `send-failed` pair with nothing scheduled (baseline §1) can no longer happen |
| coerces a non-string to `''` (`:486-487`) | stays in the action | none |

Anything that assumed the action was waiting is prose only: `signInGate.ts:426-429` ("the action above it
cannot leak"), `signIn.ts:139-143` and `:239-240`. All of it is in the baseline's §3b.

**`recordSignInAttempt` can return the id for every outcome.** Both branches hold one: `existing._id`
(`signInGate.ts:221`) and the insert's result (`:225`). All 14 callers use it as a bare `await …;`
statement, so changing `Promise<void>` → `Promise<Id<'signInAttempts'>>` changes no caller's behaviour:

- `signInGate.ts:467,473,477,482,487,492,496`;
- `otpRedeem.ts:259,285,296,308,324,346`;
- `signIn.ts:258`.

Its docstring should say the id is the **hour bucket's** row, shared by every send to that address in
that hour, not a per-request row.

**The `sent`-row carrier is exact.** The row's `email` is `capStoredEmail(normalizeEmail(x))`
(`signInGate.ts:210`). A `sent` row exists only once `isValidEmail` has passed, and that refuses anything
over 254 characters (`authGate.ts:106`), so the cap does nothing there. The string read back is therefore
exactly today's `{ email }` argument (`signIn.ts:487,495`), and exactly the key redemption uses
(`otpRedeem.ts:197-201`).

`email` is part of the row's key, so it never changes under a patch:

- more sends in the same hour share the row and read the same address;
- an erased row stops the deliver;
- a row erased and then re-created by a later request has a new id, so the old deliver stops and the new
  one sends.

**The storing mutation, and the least disruptive shape.** Today it is
`storeSignInChallenge({ email: v.string(), codeHash: v.string() }) → v.number()` (`signIn.ts:272-277`).
It has two callers:

- `deliverSignInCode` (`signIn.ts:355`);
- `test.helpers.storeChallenge` (`test.helpers.ts:150-155`), which in turn has 24 call sites: 21 in
  `otpRedeem.test.ts`, 2 in `crons.test.ts` and 1 in `memberRemoval.test.ts`.

Change the mutation where it stands:

```ts
storeSignInChallenge({ sentAttemptId: v.id('signInAttempts'), codeHash: v.string() })
  → v.union(v.null(), v.object({ email: v.string(), expiresAt: v.number() }))
// row gone → null. Optional: also null when row.outcome !== 'sent' (fail closed, m4).
```

Then point the helper at the writer function instead of the mutation. Its signature stays the same, so
none of the 24 call sites change:

```ts
export async function storeChallenge(t: Backend, email: string, code: string): Promise<number> {
  const codeHash = await hashSignInCode(code)
  return await t.run(async (ctx) => await replaceSignInChallenge(ctx, email, codeHash))
}
```

No cast is needed. `t.run` hands a `GenericMutationCtx<DataModel>` (`convex-test/dist/index.d.ts:45`),
which is the type `_generated/server`'s `MutationCtx` resolves to (`_generated/dataModel.d.ts:60`). The
helper still goes "through the backend's own writer" (`test.helpers.ts:10-14`, a comment to update).

Keeping the old mutation beside a new one would leave `storeSignInChallenge({ email })` deployed with only
a test calling it.

---

## 2. Major — change the Plan before building

### M1 — `decideSignInRequest` has to return the id; the Plan says it stays unchanged

The Plan says the processor runs the decision "all unchanged" and that "`recordSignInAttempt` returns
the row id for this". But `recordSignInAttempt` is called *inside* `decideSignInRequest`, which returns
`{ send }` and nothing else (`signInGate.ts:463, 496-497`). Its docstring makes that a stated property:
"Returns `{ send }` and NOTHING ELSE … a later reader cannot widen this return … without the change being
visible at the type" (`:426-429`).

The processor cannot get the id without one of these:

- **(a) Widen the return:** `Promise<{ send: false } | { send: true; sentAttemptId: Id<'signInAttempts'> }>`.
  Only the last two lines change:
  `const sentAttemptId = await recordSignInAttempt(ctx, email, 'sent', now); return { send: true, sentAttemptId }`.
  Rewrite the docstring: still no reason, no verdict and no address; the one addition is the id the send
  is carried by.
- **(b) Look the row up again** in the processor. Rejected: it needs the same `now`, the same key
  derivation and an extra read to recover a value the decision already held.

Recommend (a). `decideSignInRequest` has no caller except `openSignInAttempt` (`signIn.ts:242-247`), which
has no caller once the action stops awaiting. Put both on Phase 2's kill-list — the Plan names only the
floor, the pad and `startedAt`.

### M2 — the deliver's failure path needs the id too

`deliverSignInCode`'s catch records `send-failed` with `recordAttempt({ email, … })` (`signIn.ts:366`)
and drops the challenge with `dropSignInChallenge({ email, codeHash })` (`:373`). Under `{ sentAttemptId }`
the action learns the address only from the store's return value. Anything that fails before that
return leaves the catch with no address, so nothing records `send-failed`:

- the mint (`:353`);
- the hash (`:354`);
- the store itself (`:355`).

Today it is recorded on all of those paths (baseline §1, "the drop runs whenever hashing succeeded,
including when the store itself threw"). The Plan's "records `send-failed` as today" does not hold
without a change.

Least disruptive exact shape: one mutation keyed on the id replaces the two best-effort calls.

```ts
abandonSignInSend({ sentAttemptId: v.id('signInAttempts'), codeHash: v.union(v.string(), v.null()) }) → v.null()
// row gone → return; else recordSignInAttempt(ctx, row.email, 'send-failed');
// if codeHash !== null → discardSignInChallenge(ctx, row.email, codeHash). One transaction.
```

`recordAttempt` and `dropSignInChallenge` then have no production caller, **provided the request action's
catch only logs**. Make that explicit in the Plan. The Plan's "caught and logged" implies it, but not
recording is a change, and the spec's step 3 says "everything thrown behind the boundary becomes a
`send-failed` attempt row" (`sign-in-identity.md:138-139`). Recording from the action would need the
address in the action and a write on the request path. Delete both mutations.

`memberRemoval.test.ts:54-55` seeds through `recordAttempt`. Switch it to
`t.run((ctx) => recordSignInAttempt(ctx, …))` — still the backend's own writer.

Alternative if TM prefers the smaller diff: keep `recordAttempt({ email })` and use the address the store
returned when there is one. That loses `send-failed` whenever the mint, the hash or the store throws.

### M3 — the length cap on the request row must not change what the decision sees

Enqueue "normalise[s] and length-cap[s]". The house cap is `capStoredEmail`, which truncates to 254
(`authGate.ts:119-121`); `isValidEmail` refuses anything longer (`:106`).

Today the decision receives the **uncapped** normalised string, so input longer than 254 characters is
always `invalid-address`. If the request row stores the 254-cap and the processor decides on it,
truncation can turn an invalid input into a valid one:

- `'a@b.co' + 'm'.repeat(300)` truncates to `a@b.commm…m`, which matches `EMAIL_SHAPE` (`authGate.ts:67`),
  so it is recorded as `not-registered` instead of `invalid-address`;
- a member whose registered address is exactly 254 characters is matched by that address plus any
  suffix, so it is recorded as `sent` and a code is mailed.

Neither leaks anything, but it breaks "the decision, unchanged".

Fix without adding a branch: cap the request row at `MAX_STORED_EMAIL_LENGTH + 1`. Any over-long input is
then stored as 255 characters, which `isValidEmail` still refuses, and anything shorter is stored whole.
The attempt row's key does not change: `recordSignInAttempt` caps to 254 itself (`signInGate.ts:210`),
the same 254 characters as today.

Define the derivation once and use it in both places, because `eraseAddressKeyedRows` derives a 254-cap
(`memberRemoval.ts:218`) and would miss a 255-character row:

- the enqueue;
- the erase walk over `signInRequests`.

Pin it with one test: an over-long input is recorded as `invalid-address`, keyed on its first 254
characters.

The 255-character row stays small, so the shared prune page is still safe (`crons.ts:143-146`).

### M4 — Phases 2 and 3 do not typecheck or pass on their own

`convex/tsconfig.json` includes `./**/*`, so `pnpm typecheck` covers the test files too.

| Phase | Typechecks alone | Tests green alone | What breaks |
|---|---|---|---|
| 1 schema | yes | yes | — |
| 2 request path | **no** | **no** | type errors: `test.helpers.ts:151` (the store's new args), `signIn.test.ts:26` (imports the deleted `SIGN_IN_REQUEST_FLOOR_MS`), `memberRemoval.test.ts:54-55` (if `recordAttempt` goes, M2). Test failures: pin 5 (`signInInvariants.test.ts:353`, `openSignInAttempt` gone), `signIn.test.ts:120-121` (`_scheduled_functions` is no longer empty), `:130-165` (the floor) |
| 3 retention/erasure | yes | **no** | `memberRemoval.test.ts:70-79` compares the receipt with `toEqual` and does not expect the new `requests` count |
| 4 tests | — | — | depends on 2 and 3 |

Move each forced test edit into the phase that forces it:

- **Phase 2** takes: the `storeChallenge` helper and its header; rewrites of the `signIn.test.ts` tests
  that depend on the old shape; pin 5 retargeted; the seed in `memberRemoval.test.ts:54-55`.
- **Phase 3** takes: the receipt and a request-row seed in `memberRemoval.test.ts`; a `crons.test.ts` case
  for the new prune; the retention pin (M5).
- **Phase 4** is then only the new structural pins and the new behaviour tests.

The alternative is to declare Phases 2–4 one build unit with a single verification gate.

### M5 — work the new table owes, assigned to no phase

Phase 5 covers the baseline's §3b/§3d, which is everything that has to be *removed*. The things the new
table needs *added* are listed nowhere. The spec makes naming every table non-optional: "Every table the
login surface can grow is named, each with a retention rule and a prune written in the same change that
introduces it" (`sign-in-identity.md:80-82`; restated at `crons.ts:50`). The §3c test items are not
assigned either.

| Item | Location | Phase |
|---|---|---|
| Delete `openSignInAttempt` and its docstring | `signIn.ts:235-247` | 2 |
| Delete `recordAttempt` and `dropSignInChallenge` (M2) | `signIn.ts:249-261, 279-288` | 2 |
| `decideSignInRequest`'s return type and docstring (M1); `recordSignInAttempt`'s docstring | `signInGate.ts:190-203, 423-463` | 2 |
| Retarget pin 5: `normalizeEmail(` must come before `.insert(` in `enqueueSignInRequest` | `signInInvariants.test.ts:349-354` | 2 |
| `PINNED_UNAUTHENTICATED` `why` string ("padded to a fixed floor"). A string in §3c, not one of the comment sites the Plan's Phase 5 names | `gates.test.ts:62` | 2 |
| Delete `settle`, `nextMacrotask` and `MAX_PUMPS` once no test uses them (§4 below); fix `useBackendClock`'s comment | `test.helpers.ts:54-58, 66-107` | 4 |
| Add `pruneSignInRequests` to the retention pin's list. Without it the pin never checks the new table, and stays green | `signInInvariants.test.ts:505-515` | 3 |
| Add `requests` to `AddressErasureCounts`, to both `returns` validators, and to the receipt test | `memberRemoval.ts:155-159, 364-373, 400-404`; `memberRemoval.test.ts:70-79` | 3 |
| Name the new table wherever the address-keyed or stranger-grown tables are listed | `memberRemoval.ts:29-39`; `crons.ts:11-20`, `:30-31` ("two of the three tables"), `:143-146`; `memberRemoval.test.ts:5-10`; `authGate.ts:4-7` | 3 |
| Schema docstring for the new table: personal data, no query ever returns it, retention, and bounded by drain rather than by aggregation (Q3) | `schema.ts` | 1 |
| Guide: the schema row, "the three prunes", the two-keys list, the Retention paragraph | `auth.md:26, 36, 318-320, 326-329` | 5 |
| Spec: a fifth record in the records table; the "every table is named" paragraph; *What bounds the tables*; a *Key code* row | `sign-in-identity.md:104-117, 444-…, 751-757` | 5 |

---

## 3. Minor

- **m1 — `requestedAt` and `by_requested_at` duplicate `_creationTime`** and the built-in
  `by_creation_time` index, which `crons.pruneAuthRateLimits` already ranges on (`crons.ts:367-371`).
  Dropping them removes one field and one index. Optional.
- **m2 — the retention constant has two jobs; name both.** It removes stragglers, and it is also the
  longest backlog the request path honours. A prune that reaches a pending row makes the processor find
  it gone and return, so the request is dropped silently. Size it above any plausible backlog (Q3).
  Declaring it beside `ATTEMPT_RETENTION_MS` in `signInGate.ts` follows the house pattern
  (`signInGate.ts:57-71`); `schema.ts` holds no knobs today.
- **m3 — state the failed-decision case.** A throw in the processor now leaves a `failed` job and a
  request row for the prune, not a `send-failed` row (§1). Update the spec's step-3 sentence to match.
- **m4 — the store should fail closed on a non-`sent` row.** `row === null || row.outcome !== 'sent'` →
  `null`. The id always comes from the processor, so this is defence in depth that costs one comparison.
- **m5 — seed the request row directly in `memberRemoval.test.ts`.** The suite runs on real timers (it
  never calls `useBackendClock`, `:24`). Seeding through `enqueueSignInRequest` would fire the processor
  on a real `setTimeout(0)` in the middle of the test and change the counts. Use
  `t.run((ctx) => ctx.db.insert('signInRequests', …))`.
- **m6 — decide at processing time.** Call `decideSignInRequest` with its default `now`, not
  `requestedAt`. The cooldown then compares against when the decision actually ran, so a resend clicked
  during a backlog is throttled rather than mailed twice.

---

## 4. The tests

### Existing tests that change

| Test | Location | Change |
|---|---|---|
| suite header | `signIn.test.ts:1-21` | rewrite: no floor, no `settle` |
| import | `:26` | drop `SIGN_IN_REQUEST_FLOOR_MS` |
| `request()` helper | `:59-64` | plain `await t.action(...)`; no `elapsed` |
| registered vs unregistered | `:84-102` | unchanged apart from the helper: `finishAllScheduledFunctions` now runs process, then deliver |
| malformed / wrong-typed / missing | `:104-128` | `:115` becomes a plain await. `:120-121` currently asserts `_scheduled_functions` is empty; it now holds four processor jobs and no deliver job. Assert that instead. Outcome strings unchanged |
| floor on every branch | `:130-165` | replaced by the identical-effects test below; `:157-164` stays as its assertion after processing |
| dev sender off | `:167-181` | unchanged, provided M2 records `send-failed` through the `sent` row |
| whole chain | `:183-224` | unchanged apart from the helper; add the `_scheduled_functions` argument check below |
| pin 5 | `signInInvariants.test.ts:349-354` | retarget (M5) |
| unauthenticated set | `gates.test.ts:57-64` | `why` text only |
| erasure seed and receipt | `memberRemoval.test.ts:53-55, 70-79` | M2, M5, m5 |
| helper | `test.helpers.ts:148-155` | §1 shape; the 24 call sites are untouched |

### The two structural pins — written so a comment can neither pass nor break them

Both scan `maskNonCode` output, the pattern `test.sourceScan.ts:334-338` exists for: comments **and**
literals are blanked, so neither a comment nor a string can stand in for code. Both use the suite's
`declaration()` helper (`signInInvariants.test.ts:67-71`). Both build their checks on the code's
**shape**: a list of forbidden reads, the Plan's `db.query` / `db.get`, is not enough.

**Pin A — "the request path reads nothing".** A forbidden-reads list is bypassed by
`const { db } = ctx; db.query(…)`, by `ctx.runQuery`, or by a helper that reads, called by name.
Check instead:

1. In `requestSignInCode`, the only uses of `ctx` are the handler parameter and one
   `ctx.runMutation(internal.signIn.enqueueSignInRequest, …)`. Enumerate `\bctx\b(\s*\.\s*[\w$]+)?`
   matches and compare to an exact list.
2. In `enqueueSignInRequest`, the only uses of `ctx` are the parameter, `ctx.db.insert` and
   `ctx.scheduler.runAfter`. Comparing `\bctx\b(?:\s*\.\s*[\w$]+){0,2}` matches to an exact list catches a
   bare `ctx` being destructured or handed to a helper.
3. Every call in `enqueueSignInRequest` (`([\w$]+)\s*\(`) is on a closed list: the builder, the
   validators, `normalizeEmail`, the M3 cap, `insert`, `runAfter`. Any new helper fails the pin.
4. Optionally, the enqueue body has no `if`, `switch`, ternary, `&&`, `||` or `??`, which pins
   "the same work for every input" directly.
5. To assert that the insert's target is `signInRequests`, read the same span out of `maskComments`
   output. `maskNonCode` blanks the table name.

**Pin B — "no scheduler call carries a value that can hold an address".** Checking argument
*keys* alone misses `{ id: email }`. Check the scheduled function's own validator; the typecheck then
enforces it at every call site:

1. Across `convexRuntimeModules()`, every `scheduler` token has the form `ctx.scheduler.runAfter(` or
   `ctx.scheduler.runAt(`, never an alias.
2. For each call, `enclosedSpan` plus `topLevelEntries` gives exactly three entries. The second matches
   `^internal\.([\w$]+)\.([\w$]+)$`, and the third is an object literal, not a variable.
3. For each target, find its declaration and its `args: { … }`. Every entry's validator is `v.id(`,
   `v.number()` or `v.optional(v.number())`; the last is needed for the `after` cursor at
   `crons.ts:351`. None of these can hold a string. `v.id` is a branded type, so passing an address at
   any call site is a type error.
4. Anti-vacuity: the targets found include `signIn.processSignInRequest`, `signIn.deliverSignInCode` and
   the three prunes.

Pair Pin B with a behaviour check in the whole-chain test. After `finishAllScheduledFunctions`, the
`_scheduled_functions` names are exactly processor + deliver, and no row's `JSON.stringify(args)`
contains the address or an `@`.

### Observing "identical request-path effects before scheduled functions run" — do not use `settle`

In `convex-test`, the scheduled function's `setTimeout` is registered **inside the scheduling
syscall**, while the enqueue mutation is still running (`convex-test/dist/index.js:1083-1133`).
`settle` loops `runOnlyPendingTimers()` plus one real macrotask until the action's promise resolves
(`test.helpers.ts:91-107`). If a pump lands between that registration and the action resolving, the
processor fires. It then waits for the transaction lock (`index.js:1370`) and can finish **before** the
test takes its "before" snapshot. Whether that happens depends on how many macrotasks `convex-test`'s
own return path takes. A test must not depend on it.

Use a plain `await t.action(api.signIn.requestSignInCode, { email })`. With the floor gone, nothing on
the request path waits on a faked timer, and the repo already awaits an action this way under the fake
clock (`signIn.test.ts:202-207`, `auth:signIn`). Every scheduled job stays parked on the faked
`setTimeout` until the test moves time:

- `t.finishAllScheduledFunctions(vi.runAllTimers)` for the whole chain;
- `vi.runOnlyPendingTimers()` then `await t.finishInProgressScheduledFunctions()` to run exactly one
  hop. The processor runs; the deliver it schedules is a new timer and stays parked.

Shape of the identical-effects test: one fresh backend per input (with `MEMBER` and `DEACTIVATED`
registered), or deltas on one backend.

1. Await the action and take a snapshot with the address factored out: the return value; a count of
   `signInRequests` rows; `_scheduled_functions` as `(name, state.kind, Object.keys(args[0]),
   args[0].requestId === <that row's _id>)`; the `signInAttempts` count; the `signInChallenges` count.
2. `expect` the snapshot to be equal for registered, unregistered, deactivated, malformed, non-string
   and missing input.
3. For throttled, prime one send first and finish its scheduled work, then take the delta. This shows
   the request path ignores the attempt record.
4. Finish all scheduled work and assert the existing divergent outcome list (`:157-164`).

The two erase tests:

- **Between request and processing** (in the Plan): erase with no timers advanced, then finish. No mail,
  no challenge, no attempt rows for the address.
- **Between processing and delivery** (add this; it exercises the carrier itself): run one hop as above,
  erase, then finish. The deliver finds its `sent` row gone and stops, with no mail and no challenge.

---

## 5. The four questions for the reviews

**Q1 — keep a `publicAction` that calls one mutation?** **Yes, keep the action.**

- A `publicMutation` breaks pin 4 (`gates.test.ts:157-159, 161-181`) and the stated vocabulary
  (`gates.ts:364-366`).
- It buys almost nothing. The action now holds its permit for one `runMutation` round trip — the same
  order as `auth:signIn`, which is public and stays public (`signIn.ts:409`). A flood lever of that size
  exists on the deployment whatever this endpoint is.
- The limiting pool is the same either way. Convex's limits page (fetched 2026-09-25) caps Free/Starter
  at **16 concurrent mutations** against 64 actions, and the enqueue takes a mutation slot in both
  designs. A public mutation saves only the short action permit.

**Q2 — enqueue malformed input, or refuse it on the request path?** **Enqueue.**

- It stores nothing new in kind. Malformed input is already kept, capped, as `invalid-address` for 30
  days, and the erase path exists to reach it (`memberRemoval.ts:185-191`).
- It keeps one path, so Pin A can require it to have no branches at all.
- It is conditional on M3's cap.
- The type coercion stays in the action (`signIn.ts:486-487`). That is a branch on the caller's own input
  type, so it leaks nothing, and the internal mutation keeps `email: v.string()`.

**Q3 — the scheduler queue as the flood resource; does the ceiling still bound mail?**

**The ceiling still bounds mail, exactly as today.**

- Every mail follows a `sent` row written after the ceiling check (`signInGate.ts:491-497`).
- The deliver is scheduled only from that transaction, and stops if its row is gone.
- Scheduled mutations run exactly once and actions at most once (baseline §4a), so one decision produces
  at most one mail.

**The residual is acceptable, but the Plan's statement of it is missing three facts:**

- **(a) Scheduled-job concurrency is small.** Free/Starter runs at most **8 scheduled jobs at a time**
  (Pro 256; same limits page). Processors, deliveries and the prunes' self-continuations
  (`crons.ts:211, 261, 383`) share those slots. Under a flood, real users' decisions, their mail and the
  retention sweeps all queue behind the junk.
- **(b) Outstanding scheduled functions are capped at 1,000,000 per deployment.** A backlog that reaches
  the cap makes every `runAfter` in the deployment throw:
  - the enqueue: caught, the request returns `null` (the response is unchanged) and is lost;
  - the processor's deliver hand-off: the processor throws and rolls back;
  - the prunes' continuations.

  That is a deployment-wide sign-in stop open to a stranger who can outpace the drain. It is the new
  analogue of the permit lever and far more expensive to reach. The security review should weigh it,
  and the residual statement should name it.
- **(c) The new table is bounded by drain, not by structure.** `signInRequests` is the first
  stranger-grown table bounded only by drain plus prune. `signInAttempts` is bounded structurally by
  aggregation (`schema.ts:193-196`). And every request, not just every member hit, now leaves a
  `_scheduled_functions` row. It carries ids only, and the platform keeps it about 7 days (baseline §4a).

**Q4 — anything the id-carrier misses?** No path hands an address or a code to the scheduler. After the
change the complete list is:

- `enqueue` → `process` with `{ requestId }`;
- `process` → `deliver` with `{ sentAttemptId }`;
- the three prunes with `{}` or `{ after: number }` (`crons.ts:211, 261, 383-385`).

Arguments passed with `ctx.runMutation` are not persisted. That covers `codeHash` going into the store,
and the address the store hands back. The code is still minted inside the scheduled deliver.

Three residuals, none a regression:

- **(a) A failed job's error message.** Real Convex keeps `state.failed.error` for a scheduled job that
  failed (`convex/dist/esm-types/server/schema.d.ts:486-489`); `convex-test` records only
  `{ kind: 'failed' }` (`index.js:1114`), so no test can see this. A processor throw whose message embeds a
  document — a schema-validation failure on the attempt insert, i.e. a code defect — could put an address
  there. So the erase-path prose should say "the arguments carry ids only", not "no personal data ever
  reaches it".
- **(b) The request action's catch.** It logs `err.message` (`signIn.ts:498-501`). On a dev deployment
  that line reaches the calling client, but any address in it is the caller's own input.
- **(c) The development sender's log line** (code + address) stays inside the scheduled deliver, which
  has no calling client. Unchanged.

---

## 6. Decisions for TM (defaults are what this review recommends)

1. M2 failure path: `abandonSignInSend({ sentAttemptId, codeHash | null })`; `recordAttempt` and
   `dropSignInChallenge` deleted.
2. The request action's catch: logs only, writes no attempt row.
3. M3 cap: `MAX_STORED_EMAIL_LENGTH + 1`, one derivation shared by the enqueue and the erase walk.
4. m1: drop `requestedAt` and `by_requested_at`; prune on `by_creation_time`.
5. M4: forced test edits move into Phases 2 and 3, rather than one combined build gate.

## Doc/skill gaps surfaced

None. The guides that apply are correct; M5 lists documentation this change owes, not gaps in the
guides.

## References

- `docs/2-tasks/T039-sign-in-request-returns-without-waiting/{task,baseline-review}.md`
- `convex/signInGate.ts:190-233, 423-498`; `convex/signIn.ts:235-288, 347-382, 471-513`;
  `convex/authGate.ts:43, 67, 104-121`; `convex/memberRemoval.ts:155-246, 362-413`; `convex/crons.ts:11-53, 143-146, 196-265, 367-371`
- `convex/test.helpers.ts:10-14, 51-107, 148-155`; `convex/signIn.test.ts`; `convex/signInInvariants.test.ts:67-71, 349-354, 505-515`;
  `convex/gates.test.ts:57-64, 157-181`; `convex/memberRemoval.test.ts:24, 53-55, 70-79`
- `node_modules/convex-test/dist/index.js:1061-1133, 1338-1356, 1370, 1802-1841`; `dist/index.d.ts:45`
- `node_modules/convex/dist/esm-types/server/schema.d.ts:476-495`
- Convex limits, https://docs.convex.dev/production/state/limits (fetched 2026-09-25): 8 concurrent scheduled
  jobs and 16 concurrent mutations on Free/Starter; 1,000,000 outstanding scheduled functions; 4 MiB per
  scheduled call's arguments
