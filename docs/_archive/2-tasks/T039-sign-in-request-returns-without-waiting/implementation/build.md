# Phase 3 — build: schema, request path, retention and erasure, tests

**Status:** built, uncommitted, not verified. The task owner runs typecheck and tests.

**Files:** `convex/schema.ts` · `convex/signIn.ts` · `convex/signInGate.ts` ·
`convex/crons.ts` · `convex/memberRemoval.ts` · `convex/signIn.test.ts` ·
`convex/signInInvariants.test.ts` · `convex/gates.test.ts` · `convex/memberRemoval.test.ts` ·
`convex/crons.test.ts` · `convex/test.helpers.ts`. No new module; `_generated/api.d.ts`
is untouched. No dependency added. `convex/gates.ts` needed no change: none of its comments
describe the floor, the permit or an address in the scheduler.

---

## What shipped

| Hop | Function | Builder | Args | Does |
|---|---|---|---|---|
| 1 | `requestSignInCode` | `publicAction` | `{ email?: any }` | coerce and normalise, one `runMutation(enqueueSignInRequest)`, `return null`; the catch only logs (no address, no call) |
| 2 | `enqueueSignInRequest` | `systemMutation` | `{ email: string }` | one `db.insert('signInRequests')`, one `runAfter(0, processSignInRequest, { requestId })`, `return null` |
| 3 | `processSignInRequest` | `systemMutation` | `{ requestId: v.id('signInRequests') }` | row gone → return with no write; else delete it, `decideSignInRequest`, on a send `runAfter(0, deliverSignInCode, { sentAttemptId })` |
| 4 | `deliverSignInCode` | `systemAction` | `{ sentAttemptId: v.id('signInAttempts') }` | mint, hash, `storeSignInChallenge`; `null` reply → stop; send; on any throw `abandonSignInSend` |
| — | `storeSignInChallenge` | `systemMutation` | `{ sentAttemptId, codeHash }` | only when the row exists **and** `outcome === 'sent'`: write the challenge, return `{ email, expiresAt }`; else `null` |
| — | `abandonSignInSend` | `systemMutation` | `{ sentAttemptId, codeHash: string \| null }` | only for a `sent` row: record `send-failed`, discard the challenge by hash |

- `signInGate`: `recordSignInAttempt` returns the hour bucket's row id;
  `decideSignInRequest` returns `{ send: false } | { send: true; sentAttemptId }`;
  new `SIGN_IN_REQUEST_RETENTION_MS` (1 h) and `signInRequestEmail` (the one stored-form
  derivation, shared by the enqueue and the erase walk).
- `schema`: `signInRequests { email }`, index `by_email`. The prune uses the built-in
  `by_creation_time`.
- `crons`: `pruneSignInRequests`. It deletes every row older than the retention, pages at
  `PRUNE_ROWS_PER_TRANSACTION` and continues itself. It runs every 15 minutes
  (`SIGN_IN_REQUEST_PRUNE_EVERY`, exported for its test).
- `memberRemoval`: the address walk deletes `signInRequests` by `by_email`. It adds a
  `requests` count to `AddressErasureCounts` and to both `returns` validators.
- Deleted: `SIGN_IN_REQUEST_FLOOR_MS`, `padToRequestFloor` and `startedAt`,
  `openSignInAttempt`, `recordAttempt`, `dropSignInChallenge`; `settle`,
  `nextMacrotask` and `MAX_PUMPS`.
- Comments rewritten to the new shape in every owned file. This includes the six-point
  flood residual (item 8), in `signIn.ts` → *What a flood costs*.

## Checks that must be able to fail

| Condition | Test | How it fails on the old shape |
|---|---|---|
| C1 — two calls, allowlist | `signInInvariants` pin 10: `ctx` uses, called names, catch identifiers and returns are compared to exact lists | a self-test puts today's catch write back into the real handler, and expects the two violations it causes; a second injects four kinds of read into the enqueue |
| C2 — no address in the scheduler | `signIn.test` *no address reaches the scheduler*: member and stranger, typed with capitals and spaces, full chain, with the sender on and off; scans every job's `args` and `state` for the typed form, the normalised form and `@` | a self-test runs the detector on the old deliver job, `{ email }`, and expects it to find the address. Pin 11 (validators: ids and numbers only) runs alongside it, with its own self-test on `email: v.string()` |
| C3 — retention and erasure | `crons.test` *pruneSignInRequests*: a straggler is pruned while its decision is still queued, and the decision then writes nothing; paging; interval shorter than the retention. `signIn.test` *erasure reaches a sign-in already under way*: an erase between the request and its decision, and an erase between the decision and the send. `memberRemoval.test` receipt | — |
| Low — deliver needs a `sent` row | `signIn.test` *deliverSignInCode*: the deliver is handed a stranger's `not-registered` id and a member's `throttled` id | without the outcome check, a challenge is written and a code is mailed |
| M3 — overlong input | `signIn.test` *refuses an overlong address*: a registered address of exactly 254 characters, requested with one more character, and again with a space followed by more | see decision 2 |
| Identical request-path effects | `signIn.test`, first case: eight inputs (`sent` first and completed, then throttled, inactive, not-registered, malformed, overlong, non-string, missing). Each input's snapshot is taken around a plain `await t.action(…)` | — |

## Decisions taken where the plan left a choice

1. **Retention: one hour. The prune runs every 15 minutes. The constant lives in
   `signInGate.ts`**, beside `ATTEMPT_RETENTION_MS` (design m2). A request an hour old is
   one the person has given up on.
2. **The stored cap is `MAX_STORED_EMAIL_LENGTH + 1`, but the 255th character is a mark
   (`…`), not the input's own character.** A plain `slice(0, 255)` leaves a hole:
   - The decision normalises again, and `normalizeEmail` trims.
   - Take a 254-character member address followed by a space and more text. It would
     be stored with a trailing space.
   - The decision would trim that space and see the member's address, then mail them.

   The mark is never trimmed. The erase walk uses the same function, and the attempt key
   is still the first 254 characters. This is a deviation from the literal wording of
   item 6. It has a test.
3. **`abandonSignInSend` also requires `outcome === 'sent'`**, the same positive check the
   store uses (design M2 only asked for "row gone → return").
4. **The action's catch still logs `err.message`**, as it does today. The security review
   (§3) accepts this: the enqueue's one argument cannot fail validation.

## Left for the docs phase

These comments are outside this unit and still describe the floor or the old hand-off:

- `convex/http.ts:36-59` names `SIGN_IN_REQUEST_FLOOR_MS`, which no longer exists.
- `convex/otpRedeem.ts:147-156`.
- `convex/authGate.ts:4-7`: its list of address paths does not name the request row.
- `src/auth/sign-in-form.tsx:37-40`.
- `docs/guides/auth.md` and `docs/specifications/sign-in-identity.md`, per baseline §3d
  and design M5.

## Residual written into the code

`eraseAddressKeyedRows` collects `signInRequests` for one address. If a flood targets one
address while its decisions are still queued, that read can exceed one transaction's limit.
The erase then fails whole, having deleted nothing, and succeeds when re-run once the
backlog drains. This is stated in the function's docstring.
