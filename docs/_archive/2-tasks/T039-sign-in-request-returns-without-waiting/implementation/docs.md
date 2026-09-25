# Phase 4 — docs: the request path as it ships

**Status:** done, uncommitted. Comments only in code files; no code, test or `.env*` change.

**Files:** `docs/guides/auth.md` · `docs/specifications/sign-in-identity.md` ·
`convex/http.ts` · `convex/otpRedeem.ts` · `convex/authGate.ts` · `src/auth/sign-in-form.tsx`.

Every statement was checked against `convex/signIn.ts`, `signInGate.ts`, `schema.ts`,
`crons.ts` and `memberRemoval.ts` as committed in `f729d17`.

---

## `docs/guides/auth.md`

| Section | Change |
|---|---|
| *What ships* | `schema.ts` row lists `signInRequests`. `signInGate.ts` row adds the request row's retention. `signIn.ts` row says "scheduled functions that decide a request and mint and mail the code". `crons.ts` row now says **four** prunes (it said three). |
| *How a sign-in runs*, step 1 | Now covers the whole flow: the action records the request row, schedules the decision by the row's id, and returns `null` before anything is decided. The decision deletes the row, decides, and writes one attempt row. The deliver is scheduled with the `sent` row's id and reads the address back from that row. The "never answers in under one second" text is gone. |
| *Defining functions* | No query returns a `signInRequests` row. |
| Open membership, step 1 | Retitled "the decision stops consulting registration state". The *welcome back* warning now matches the new shape: the decision runs behind the scheduler, so it is off the caller's clock, and a read in it becomes an oracle again as soon as the decision runs where a caller can time it. |
| Open membership, step 5 | "same `null`, same floor" is gone. A suppressed address is refused inside the scheduled decision, the request path still reads nothing, and the caller gets the same `null`. |
| Open membership, *What stays* | "The one-second floor" is gone. What stays is the request path that decides nothing (request row, its prune and its erase walk included). It keeps the throttle and suppression branches off the caller's clock by construction. |
| *Limits* → *Constant shape and latency* | Rewritten to the two-call, read-nothing path, insert-never-upsert and the pin. It also says why neither fix is used: a read on the path would give the timing oracle back, and a fixed delay holds an action permit (64 on Free/Starter, shared with HTTP actions and `auth:signIn`). |
| *Limits* → flood residual | "The drop has a cost, and the floor multiplies it" is replaced by six numbered points, one per item of Condition 4 (see the table below), plus one line saying the mail limits still hold exactly under a flood. |
| *Operating it* → two keys | The address key now reaches `signInRequests` too. The false claim that `_scheduled_functions` holds `{ email }` is corrected: it holds ids only, each scheduled function reads the address back from its row, and erasing a row stops a sign-in already under way. The privacy-policy sentence is gone. |
| *Operating it* → retention | `signInRequests`: at most one hour from the request (`SIGN_IN_REQUEST_RETENTION_MS`), pruned every 15 minutes, deleted by age whatever became of the request. |
| *First deploy*, step 4 | The alert string `[sign-in] request refused behind the constant boundary` no longer exists in the code. It is replaced by `[sign-in] request not enqueued`, and the step now says a decision that throws shows only as a failed `signIn:processSignInRequest` run. |
| *Moving an existing project* | "add the three prunes" → four. |

### Condition 4: where each point is in the new text

| # | Point | Where it is |
|---|---|---|
| 1 | One mutation round trip per request, like `auth:signIn` | flood list, item 1 |
| 2 | One scheduled job per request; 8 Free/Starter, 256 Pro | item 2 |
| 3 | First in, first out; a code waits twice, until the queue drains | item 3 |
| 4 | Scheduling stops deployment-wide at 1,000,000 outstanding jobs | item 4 |
| 5 | `signInAttempts` (30 days) and `_scheduled_functions` (ids only, 7 days) grow at the request rate | item 5 |
| 6 | Per-IP front end; cancel pending `signIn:processSignInRequest` runs in the Schedules view | item 6 |

## `docs/specifications/sign-in-identity.md`

- `last_updated` → 2026-09-25.
- *Four records, four tables* → **Five records, five tables**, with a new **Request** row
  (`signInRequests`). It is written only by a request path that is branch-free and
  schedules by id; it lives seconds, is deleted by its decision and is pruned by age. No
  link pointed at the old anchor.
- A sentence after the table: the request table is filled by strangers and is not
  aggregated. Its decision and an age prune are what bound it, and the erase path walks it
  by address.
- Step 3 of *Sign-in goes through the app's two actions*:
  - It is retitled "The request is decided in constant shape" and no longer says the
    action decides.
  - Where the decision runs depends on the latency mechanism: behind the scheduler, or
    inside the action with padding.
  - "Everything thrown becomes a `send-failed` row" was false. It now reads: a failed send
    is a `send-failed` row, and a scheduled decision that throws is a failed job.
- *Constant shape*, the branch-free bullet:
  - The stated cost now belongs to scheduling **by address**.
  - Scheduling **by an app-owned row id** avoids it. The price is a short-lived request
    row with its own retention, prune and erase walk, inserted and never upserted. The
    send goes on the same way, by id.
  - The mechanism's residual is now the scheduler queue under a flood, not an action
    permit.
- *Constant shape*, the fixed-floor bullet: kept as an alternative. It gains its permit
  cost: the sleeping action holds a concurrent-action permit for the whole floor, which
  makes pool starvation take 10–20× fewer calls than without it.
- *Key code*: the `requestSignInCode` row no longer depends on the mechanism. A new
  `signInRequests` row is added.

## Code comments

| File | Change |
|---|---|
| `convex/http.ts` | The permit and floor paragraph, which named the deleted `SIGN_IN_REQUEST_FLOOR_MS`, is replaced by the scheduler cost. It points to `signIn.ts` → *What a flood costs*. "Lowering the floor" is replaced by "keep the request path deciding nothing". |
| `convex/otpRedeem.ts` | "pads its latency to protect" → "keeps off the request side's clock by answering before anything is decided". "Not padded" → "nothing equalises that". |
| `convex/authGate.ts` | The list of normaliser callers names the request row, the decision and its `sent` row keying the challenge, and the redemption lookup. |
| `src/auth/sign-in-form.tsx` | "the oracle the server pads its latency to close" → "closes by answering before anything is decided". |

## Grep sweep

I searched the whole repo for `floor`, `permit`, `pad`, `one second` / `one-second`,
`SIGN_IN_REQUEST_FLOOR_MS` and `_scheduled_functions`, skipping `node_modules`,
`_generated`, `docs/2-tasks/` and `docs/4-reports/` (dated reports that describe the state
they reviewed). I also searched for the other terms the build removed:
`openSignInAttempt`, `recordAttempt`, `dropSignInChallenge`, `three prunes` and the old log
string.

Every hit that is left is accurate:
- the fixed-floor alternative in the spec and the guide;
- the flood residual;
- `signIn.ts`'s own header;
- the pins and self-tests;
- unrelated uses (`floor(at / window)`, "Eight is the floor", the rate-limit recovery floor,
  `padStart`, the role guides).

Already current, and not changed: `convex/gates.ts`, `convex/gates.test.ts` and
`convex/signInChallengeCore.ts`, which the baseline's §3b listed.
