# T039: the sign-in request returns without waiting (security code review)

**Type:** review
**Date:** 2026-09-25
**Agent:** review-security
**Scope:** Post-implementation audit of commit `f729d17` (`git show f729d17 -- convex`), checked against the [security design review](2026-09-25-T039-sign-in-request-returns-without-waiting-security-design-review.md) (*Conditions* 1–4 and its Low findings), the task's *Revised after the reviews* list, and `implementation/build.md`. Read-only; nothing was run. Line numbers refer to `f729d17`. Comment-only diffs from the parallel docs phase (`convex/http.ts`, `convex/otpRedeem.ts`, `convex/authGate.ts`, `src/auth/sign-in-form.tsx`) are ignored.

---

## Summary

**Status: Pass. There are no Critical or High findings, so nothing here blocks T039 from closing.**

What shipped matches the design:

- **The request path reads nothing.** `requestSignInCode` makes one call and returns `null`. `enqueueSignInRequest` does one insert and one `runAfter`.
- **Only ids reach the scheduler.** Both hand-offs pass an id.
- **The deliver needs a `sent` row.** It mints nothing for any other row.
- **Erasure covers every stage.** It reaches a sign-in that is between hops, and every request row has a retention.

Conditions 1–3 and all four Low findings from the design review have landed, and each has a check that fails if it regresses. **Condition 4 has half landed.** The six-point flood residual is in `convex/signIn.ts`, but `docs/guides/auth.md` → *Limits* still describes the 1-second floor. That half belongs to the docs phase, and the task should not close until it lands.

The two deliberate deviations hold up:

- **The overlong-address mark** refuses every overlong input.
- **`abandonSignInSend` also requires a `sent` row.** A legitimate failure can never fail that check.

There is one new Low finding, which is already stated in the code (see the Findings table below). The design review's Medium, the flood residual, is unchanged. It is now written into the code as the accepted residual, so this review does not raise it again.

## Design-review conditions: did they land?

| # | Condition | Verdict | Where | Would its test fail on a regression? |
|---|---|---|---|---|
| C1 | The request path is exactly two calls, pinned by an allowlist | **Landed** | `convex/signIn.ts:351-370`: coerce and normalise, one `runMutation` to the enqueue, `return null`. The catch (`:362-367`) only logs. `:309-318`: one insert and one `runAfter(0, processSignInRequest, { requestId })`, returning `null`. | **Yes.** Pin 10 (`convex/signInInvariants.test.ts:532-654`) compares every use of `ctx`, every called name, every name in the catch and every `return` against exact lists. The self-test at `:625-639` puts the old catch write back into the real handler text and expects two violations. The one at `:641-653` injects four kinds of read into the enqueue. Pin 10 also catches the regressions TM did not try: a restored floor (`setTimeout` and `Promise` are not on the call list), a second `runMutation` or `runQuery`, returning the request id (checks on `returns` and `return`), an address in the catch log (the catch name list), and storing through `capStoredEmail` (not on the call list). |
| C2 | No address reaches the scheduler, pinned by behaviour | **Landed** | `processSignInRequest({ requestId: v.id('signInRequests') })` at `signIn.ts:396-412`. `deliverSignInCode({ sentAttemptId: v.id('signInAttempts') })` at `:533-564`. | **Yes.** `convex/signIn.test.ts:374-399` runs a member's and a stranger's full chains. Both addresses are typed with capitals and spaces, and the chains run with the development sender on and off. The test then reads `_scheduled_functions` through `ctx.db.system` (`test.helpers.ts:138-140`) and scans `args` and `state` for the typed form, the normalised form and any `@`. `:368-372` shows the scan fires on the old `{ email }` job. Pin 11 (`signInInvariants.test.ts:660-743`) runs beside it: every scheduled target validates ids or numbers only, and a scheduler alias or helper is refused. |
| C3 | `signInRequests` retention and erasure complete in the same change | **Landed** | Retention constant: `convex/signInGate.ts:94`, one hour, stated as the maximum age "processed, failed or still queued". Prune: `convex/crons.ts:304-323` ranges `by_creation_time`, deletes every row it reads, pages at `PRUNE_ROWS_PER_TRANSACTION` and continues itself. Cron every 15 minutes: `:191` and `:486-491`. Erase walk: `convex/memberRemoval.ts:245-251`. `requests` count: `:154`, `:391`, `:423`. A missing row makes the processor stop: `signIn.ts:400-401`. | **Yes.** `crons.test.ts:63-104` covers a pruned straggler whose queued decision then writes nothing, paging, and an interval shorter than the retention. `signIn.test.ts:436-464` erases between the request and the decision, for a member and a stranger. `:466-490` erases between the decision and the send. `memberRemoval.test.ts:63,87,111` checks the receipt count and that a bystander's row is kept. The retention pin (`signInInvariants.test.ts:749-759`) lists `pruneSignInRequests`. |
| C4 | Flood residual written down, replacing the permit text | **Partially landed** | `signIn.ts:91-117` states all six points. The permit paragraph is gone; the floor survives only as the rejected alternative at `:68-74`, which is correct. **`docs/guides/auth.md:282-304` still describes the floor and the permit** ("The drop has a cost, and the floor multiplies it"), and `convex/http.ts:46-59` still names `SIGN_IN_REQUEST_FLOOR_MS`. Both are on the docs phase's list (`build.md` → *Left for the docs phase*). | Prose, so no test is possible. **Close condition:** `auth.md` → *Limits* carries all six points and no floor or permit text. |
| Low | Today's catch write is an address-keyed upsert | **Landed** (see C1) | `signIn.ts:362-367`, with the reasoning at `:86-89` | Yes (pin 10). |
| Low | A call-site scan cannot see through a wrapper, a `runAt` or error text | **Landed** (see C2) | The behavioural scan reads `state` as well as `args`. | Yes. |
| Low | Capping before the decision changes the verdict for an overlong input | **Landed, with a deviation** (see *Deviations* below) | `signInGate.ts:101,128-132` | **Yes.** `signIn.test.ts:257-279` requests a registered 254-character address plus one character, and again with a space followed by more text. A plain `slice(0, 255)` fails the second case, because the trim restores the member's address and mails them. A cut at 254 fails both. `:269-272` pins the stored length at 255. |
| Low | The deliver turns any attempt id into a code; its failure bookkeeping needs the address | **Landed** | The store refuses unless the row exists **and** `outcome === 'sent'` (`signIn.ts:438-443`). `abandonSignInSend` is keyed on the id and reads the address from the row (`:464-478`). | **For the store, yes:** `signIn.test.ts:406-429` hands the deliver a stranger's `not-registered` id and a member's `throttled` id. **For `abandonSignInSend`'s `sent` check, no test can fail.** It is unreachable today, because the store refuses a non-`sent` id before anything can throw. It is harmless (see *Deviations*). |

The design review also asked for two statements in the code. Both are written:

- **Where a failure behind the boundary leaves no attempt row** (§5): `signIn.ts:76-84`.
- **That the prune deleting still-queued rows is intended** (§4): `crons.ts` docstring, and `signInGate.ts:81-88`.

## The two deviations

**1. An overlong address is stored as its first 254 characters plus `…`. Sound.**

- **Every overlong input is still refused.** The enqueue stores 255 UTF-16 units. The decision re-normalises, and that changes nothing:
  - The first character is not whitespace, because the action already trimmed.
  - The mark is not whitespace and has no case.
  - Lowercasing an already-lowercased prefix changes nothing, even when the cut splits `i̇` or a surrogate pair.

  So `isValidEmail` refuses on length (`authGate.ts:106`) before its regex runs. The trailing-space case the build report describes is real, and the mark closes it.
- **The erase walk finds the row.** `memberRemoval.ts:249` keys on `signInRequestEmail(normalizeEmail(email))`, the same derivation the enqueue uses (`signIn.ts:313`). So `eraseAddress` finds an overlong row when given the string that was typed.
- **The attempt key has not changed since before T039.** `recordSignInAttempt` still caps to the first 254 characters.
- **One residual, negligible.** Erasing a person by their own address (at most 254 characters) cannot reach an overlong request row that begins with that address. Such a row is a junk string that no mailbox has. It lives for seconds (until its decision) or at most an hour (until the prune). It can file an attempt keyed on the erased address only if that address is exactly 254 characters long.
- **No test fails if the erase walk regresses to the 254-character key.** That is harmless for the same reason.

**2. `abandonSignInSend` requires a `sent` row. Sound.**

- `outcome` is part of the bucket's key and is never patched. So the id of a real send always passes the check, and no `send-failed` record can be lost to it.
- It refuses only two things:
  - an id that was never a send;
  - a row that erasure has deleted. Stopping there is the intended behaviour: nothing is written about an address after it is erased. The same erase transaction already deleted the challenge, so nothing is left to discard.

## Audit of what no plan covered

**Can `requestSignInCode` return anything but `null`, or return the request id?** No.

- **Inside the handler:** there is one `return null`, after a `try` that wraps every statement (`signIn.ts:358-368`). The catch only calls `console.error`.
- **The request id stops at the enqueue:** the enqueue returns `null` under `returns: v.null()`, and pin 10 enforces both.
- **Outside the handler:** the only other outcomes are a refusal of an unknown extra argument key (accepted earlier; it depends on the argument's shape, not the address) and platform refusals such as concurrency limits or argument size. None of them depends on anyone's registration state.

**Is anything on the request path still timing-dependent on the address?** No.

- **The work:** normalise the caller's own string, then run the enqueue. The enqueue's only branch is on the length of the caller's own input (`signInGate.ts:129`).
- **No retries:** the enqueue has an empty read set, so a concurrent commit cannot trigger an OCC retry.
- **No lookups on insert:** the `by_email` insert does not look at the keys already in the index.
- **Slower processing is invisible:** a member's decision does more work than a stranger's, but it runs behind the scheduler. The caller could only see it as global load, which is far below network noise.

**Can a request row outlive its retention, be processed twice, or be processed after erasure?**

- **Retention:**
  - **Normally:** a row lasts at most the retention plus one 15-minute cron interval.
  - **Under a backlog:** it can last longer, because the prune's own jobs wait in the same queue.
  - **At the 1,000,000-job cap:** a full prune page cannot schedule its continuation, so the whole page rolls back. The prune stalls exactly when the table is largest. This falls under Condition 4's point 4 ("the prunes' continuations"). Once the cap clears, the prune recovers.
- **Processed twice:** no.
  - The decision is a scheduled mutation, so it runs exactly once. It deletes its row in the same transaction it decides in (`signIn.ts:400-404`), so even a second schedule could not decide one request twice.
  - The deliver is at-most-once.
  - Two sends in one hour share the `sent` bucket row's id. Each was decided and budgeted on its own, and challenges are replaced latest-wins.
- **After erasure:**
  - An erase before the decision deletes the request row (serialised by OCC against the processor's `get`).
  - An erase between the decision and the store deletes the `sent` row.
  - Both cases are tested.
  - **One window is left:** an erase can land after the store has committed but before `sendCode` runs. The mail then goes out with a code whose challenge the erase has already deleted, so the code cannot be redeemed. Nothing is written afterwards, because `abandonSignInSend` stops on the missing row. Negligible.

**Does any log line a caller's client can read carry an address or code?** No.

- **What a client can await:** only `requestSignInCode`, and the enqueue it calls.
  - The enqueue logs nothing.
  - The action's catch logs `err.message` from a mutation that reads nothing. Its one argument is always a string, and its insert is schema-valid with at most 255 characters. The only failures possible are platform refusals, which carry no personal data, or a failure caused by the caller's own input.
- **Where the address and code are logged:** the ceiling line (`signInGate.ts:409`), the deliver's failure line (`signIn.ts:550`) and the development sender (`:239`). All three run in scheduled functions, which have no calling client.

**The deleted functions.**

- **Nothing still calls them.**
  - `openSignInAttempt`, `recordAttempt`, `dropSignInChallenge`, `SIGN_IN_REQUEST_FLOOR_MS`, `padToRequestFloor`, `settle`, `nextMacrotask` and `MAX_PUMPS` appear nowhere in `convex/` or `src/` as code.
  - Two textual references remain:
    - the pin-10 self-test fixture (`signInInvariants.test.ts:632`), a string that is never executed;
    - the docs-phase comments in `convex/http.ts:51` and `docs/guides/auth.md:282`.
  - `_generated/api.d.ts` is inferred per module, so it names no removed function.
- **No protection was lost with them.**
  - **The decision:** `decideSignInRequest` is unchanged apart from its return type.
  - **`recordAttempt`:** its one use that has no replacement is the catch write that C1 ordered removed. An enqueue failure now leaves only a log line; the design review accepted that in §5.
  - **`dropSignInChallenge`:** its hash-matched discard lives on unchanged inside `abandonSignInSend`.
  - **The floor:** its timing protection is replaced by a request path that reads nothing. Its side effect of throttling table growth is stated as Condition 4, point 5.
- **Public surface:** it is still `requestSignInCode` and `release.getCurrentVersion` only. Every new function is `systemMutation` (internal).

## Findings

| Severity | Location | Issue | Consequence if exploited | Suggested fix |
|---|---|---|---|---|
| Low | `convex/memberRemoval.ts:245-251` (stated at `:197-202`) | **A flood aimed at one address can hold off that address's erasure.** `signInRequests` is the first address-keyed table with no per-address bound other than how fast it drains. The walk collects every row in one transaction. Decisions for one address conflict with each other on its attempt bucket, so they are processed roughly one at a time, and a single script can queue enough rows to exceed the per-transaction write limit within minutes. | `eraseMember` / `eraseAddress` fails whole, having deleted nothing, until the backlog drains or the prune reaches it (about an hour). Revoking access is a separate path (`revokeMemberAccess`) that does not walk this table, so no one keeps access; only the erasure is delayed. No data is exposed. | Accept as stated: the operator re-runs the erase. If the owner wants it gone, page the request walk inside the erase (delete a bounded page and report `requestsRemaining`), rather than bounding the enqueue, which would put a read back on the request path. |

**Deferred to `~/Developer/security-optimizations.md`:** none. This review's scope was read-only apart from this file.

## Recommendations

1. **Before closing:** the docs phase lands Condition 4's `docs/guides/auth.md` half, with all six points and no floor or permit text. It also clears the stale floor references at `convex/http.ts:46-59` and `auth.md:186,195,282-304`. The spec's *Constant shape* section is on the same list.
2. Nothing else is required. The Low finding is an accepted residual.

## References

- Security design review: `docs/4-reports/security/2026-09-25-T039-sign-in-request-returns-without-waiting-security-design-review.md`
- Task: `docs/2-tasks/T039-sign-in-request-returns-without-waiting/task.md`; build report `implementation/build.md`
- Code: `convex/signIn.ts:68-117, 309-564`; `convex/signInGate.ts:94-132, 271-300, 537-576`; `convex/crons.ts:191, 304-323, 486-491`; `convex/memberRemoval.ts:154, 197-262, 391, 423`; `convex/schema.ts:262-272`; `convex/authGate.ts:53-121`; `convex/otpRedeem.ts:330-348` (redemption re-checks membership)
- Tests: `convex/signInInvariants.test.ts:370-381` (pin 5), `:532-654` (pin 10), `:660-743` (pin 11), `:749-759` (retention); `convex/signIn.test.ts:161-211, 257-279, 367-400, 406-429, 435-491`; `convex/crons.test.ts:63-104`; `convex/memberRemoval.test.ts:63, 87, 111`
