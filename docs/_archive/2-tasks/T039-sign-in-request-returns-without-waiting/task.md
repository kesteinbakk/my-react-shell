# T039 — the sign-in request returns without waiting

Status: archived — delivered, verified and reviewed
Worktree: (primary — this repo works on `main`)

## Main goal

The public sign-in code request is constant-time **by construction** rather than by
waiting. Today `requestSignInCode` awaits the membership decision and then sleeps out a
fixed 1 s floor, so every branch takes the same time. The final security review of T036
found the cost: the sleep holds one of the deployment's concurrent-action permits (64 on
Convex Free/Starter), so a few dozen requests a second starve sign-in **and** session
refresh across the deployment — 10–20× more cheaply than without the floor.

The redesign: the public endpoint records the request and hands the whole decision to a
scheduled function by an **app-owned row id**, then returns at once. It never reads
registration state, so there is no branch to time; it holds no permit beyond one short
write; and because the scheduler's argument is an id rather than an address, no personal
data lands in `_scheduled_functions` — the one location T036's erase path cannot reach.

## User's goals

*Maintained throughout the task — every clarification the user voices is folded in here.*

- "Create a task as TM for the delay rewrite." — this task.
- "Continue if security review are for it." — the build gate is pre-authorized,
  **conditional on the security design review endorsing the redesign**. If it does not,
  stop and bring its objection back.
- "List to me which projects need a redesign after you finish." — a cross-project survey
  of every sign-in implementation copied from or modelled on this scaffold, reported at
  the end.

**Delivered:** the task was created; the security design review returned **ENDORSE WITH
CONDITIONS** ("Build it"), which met the user's condition, so it was built; every
condition landed with a test that fails on regression (four mutation-checked by hand);
the post-implementation security review passed with no Critical/High and the code review
passed with notes. The project list is in the
[survey](../../4-reports/research/2026-09-25-sign-in-implementations-survey.md) and was
reported to the user.

## Baseline

See [`baseline-review.md`](baseline-review.md).

## Plan

### The shape

Today: `requestSignInCode` (public action) → **awaits** `openSignInAttempt` (the whole
decision: validation, membership, budget, cooldown, ceiling) → on a hit schedules
`deliverSignInCode({ email })` → **sleeps out a 1 s floor** → returns `null`.

After: three hops, and the public one does no deciding at all.

1. **`requestSignInCode`** stays a `publicAction` — `convex/gates.test.ts` pins that no
   `publicMutation` exists and that `publicAction` / `publicQuery` are the only
   unauthenticated builders. Its handler makes **one** call — `enqueueSignInRequest` —
   and returns `null`. No floor, no pad, no timer. Everything thrown is caught and logged;
   the return value never varies.
2. **`enqueueSignInRequest`** (`systemMutation`): normalise and length-cap the address,
   **insert** one `signInRequests` row, **schedule** `processSignInRequest({ requestId })`,
   return. It reads nothing — no `users`, no attempt record, no budget — so its work is
   the same for every input **by construction**, not by measurement. This is the
   request path's whole server-side work.
3. **`processSignInRequest`** (`systemMutation`, scheduled — runs exactly once): load the
   request row (gone → return: erased, or already handled), delete it, run the existing
   decision (`signInGate.decideSignInRequest` — validation, membership, budget, cooldown,
   ceiling, attempt record, all unchanged), and on a hit schedule
   **`deliverSignInCode({ sentAttemptId })`** — the id of the `sent` attempt row, not the
   address. `recordSignInAttempt` returns the row id for this.
4. **`deliverSignInCode`** (`systemAction`, unchanged in role): mints the code, stores the
   hash through a mutation that reads the address **from the `sent` row** and returns it
   (row gone → stop), sends, and on failure records `send-failed` as today.

**What changes for a caller:** nothing visible. The response was always `null`; now it
arrives after one short write instead of after a second.

**What it buys:**
- **No permit held.** The public action holds an action permit for one short mutation
  call, like any other public action (the library's own `auth:signIn` included), instead
  of for a full second. The deployment-wide starvation lever the T036 security review
  found is gone rather than documented.
- **Constant-time by construction.** The request path contains no membership read, so
  there is no branch to time — the spec's first mechanism, which no longer needs the
  floor's "only while every branch finishes inside it" condition.
- **No personal data in `_scheduled_functions`.** Both scheduler arguments are ids
  (`requestId`, `sentAttemptId`). The one location T036's erase path cannot reach stops
  receiving addresses, and the erase path's residual note goes.

### The carrier — a new `signInRequests` table

`{ email (normalised, capped), requestedAt }`, indexed `by_email` (erase walk) and
`by_requested_at` (prune). One row **per request, always inserted** — never upserted —
so the request path's work cannot depend on whether the address was asked for before.
Deleted by its own processor within seconds; a prune removes stragglers (a processor that
failed) past a stated retention; the erase path's address walk gains it.

Why not reuse `signInAttempts`: its rows are aggregated per (address, outcome, hour), so
recording a request there is an insert the first time and a patch after — a timing
difference that reveals *"somebody asked for this address this hour"*. Not membership,
but an oracle about another person's activity, and exactly the kind the request path
exists not to have.

### Phases

**Phase 1 — schema.** `signInRequests` in `convex/schema.ts`; retention constant beside it.
**Phase 2 — the request path.** `requestSignInCode`, `enqueueSignInRequest`,
`processSignInRequest`, `deliverSignInCode`'s new argument, `recordSignInAttempt`
returning its id; the floor, the pad helper and `startedAt` deleted. No new module (a new
one means hand-editing `_generated/api.d.ts`). **Phase 3 — retention and erasure.**
`crons.ts` prunes `signInRequests`; `memberRemoval.ts` walks it by address; the
`_scheduled_functions` residual prose goes (in `memberRemoval.ts`, `crons.ts` — whose
current text is also wrong about what reaches it — and `auth.md`). **Phase 4 — tests.**
Rework `convex/signIn.test.ts` (the fake-clock floor test and the five tests that depend on
the decision running before the return, per baseline §4d); adapt the shared
`storeChallenge` helper if the storing mutation's signature changes. New pins:
**the request path reads nothing** (`requestSignInCode` and `enqueueSignInRequest` contain
no `db.query` / `db.get` and do not reference the registration lookup), and **no scheduler
call anywhere passes an address** (every `runAfter` argument object carries ids only).
Behaviour: a registered, an unregistered and a malformed request have identical
request-path effects (one request row, one scheduled job, `null`, no attempt row, no
challenge) before scheduled functions run, and diverge only after; a member erased
between request and processing is sent nothing. **Phase 5 — docs.** Every item in the
baseline's §3b and §3d: `auth.md`, the spec's *Constant shape* (the scaffold now uses the
branch-free mechanism, and carrying an id makes its stated cost — addresses in
`_scheduled_functions` — go away), step 3 of *Sign-in goes through the app's two
actions*, and the comment sites in `signIn.ts`, `signInGate.ts`, `gates.ts`,
`gates.test.ts`, `http.ts`, `otpRedeem.ts`, `signInChallengeCore.ts`, `sign-in-form.tsx`.

### Revised after the reviews — these override anything above they contradict

**Security verdict: ENDORSE WITH CONDITIONS** ("Build it"; no Critical/High) —
[security design review](../../4-reports/security/2026-09-25-T039-sign-in-request-returns-without-waiting-security-design-review.md).
The user's condition for building ("continue if the security review is for it") is met.
**Design review: Needs Changes**, five majors, none reversing the plan —
[design review](../../4-reports/reviews/2026-09-25-T039-sign-in-request-returns-without-waiting-design-review.md).

Binding for the build:

1. **The request path is exactly two calls, pinned by an allowlist** (security C1).
   `requestSignInCode`: coerce + normalise, one `runMutation(enqueueSignInRequest)`,
   `return null`; its `catch` logs a line with **no address** and **makes no call** —
   today's `recordAttempt(send-failed)` there goes. `enqueueSignInRequest`: one
   `db.insert('signInRequests', …)` and one `scheduler.runAfter(0, processSignInRequest,
   { requestId })`, nothing else. The pin scans each handler's masked source and requires
   every use of `ctx` to be one of those member calls (a denylist of reads misses helpers,
   `runQuery`, `db.system`). Its check: restoring today's catch write fails it.
2. **No address reaches the scheduler, pinned by behaviour** (security C2). Scheduled
   targets validate ids only: `processSignInRequest({ requestId: v.id('signInRequests') })`,
   `deliverSignInCode({ sentAttemptId: v.id('signInAttempts') })`. A `convex-test` runs the
   full chain for a member and for a stranger (each typed with capitals and surrounding
   spaces) and once with the development sender off, then reads every `_scheduled_functions`
   row via `ctx.db.system` and asserts neither the typed nor the normalised address appears
   in its args or state. It must fail against today's `deliverSignInCode({ email })`.
3. **The deliver refuses a non-`sent` row** (security Low): the storing mutation mints
   nothing unless the row it is handed is a `sent` attempt row — `recordSignInAttempt`
   now returns an id for every outcome.
4. **The decision's return widens** to `{ send: false } | { send: true; sentAttemptId }`
   (design M1); `openSignInAttempt` loses its caller and goes.
5. **One failure mutation keyed on the id** — `abandonSignInSend({ sentAttemptId,
   codeHash | null })` records `send-failed` and drops the challenge (design M2);
   `recordAttempt` and `dropSignInChallenge` lose their production callers and go.
6. **The stored cap is `MAX_STORED_EMAIL_LENGTH + 1`**, one derivation shared by the
   enqueue and the erase walk (design M3), so an overlong input is still refused as
   `invalid-address` rather than truncated into a valid-shaped address.
7. **`signInRequests` carries only `email`**; the prune ranges the built-in
   `by_creation_time` below `now − retention` (design default; this *is* security C3's
   "by request age"). Retention is a named constant stated as the maximum age of any row,
   processed or not. The prune deletes every row it reads, pages at
   `PRUNE_ROWS_PER_TRANSACTION`, continues itself, and runs at least as often as the
   retention. The erase walk deletes by `by_email`; `AddressErasureCounts` and both erase
   `returns` validators gain a `requests` count. A processor that finds its row gone
   returns with no write and no schedule. Tests: a straggler is pruned; an erase between
   request and processor leaves no attempt row, job or mail; an erase between processor
   and deliver leaves no challenge and no mail (security C3).
8. **The flood residual replaces the permit text** (security C4) in `convex/signIn.ts`
   and `docs/guides/auth.md` → *Limits*, carrying all six points of the security review's
   Condition 4 — one mutation round trip per request; one scheduled job per request,
   drained at the plan's concurrent-scheduled-job limit (8 Free/Starter, 256 Pro); FIFO,
   so a legitimate code waits behind the backlog twice; the 1,000,000 outstanding-job cap
   stops every scheduling mutation in the deployment; `signInAttempts` and
   `_scheduled_functions` (ids only, 7 days) grow at the request rate; the remedy is a
   per-IP front end, and recovery is cancelling pending `signIn:processSignInRequest`
   runs in the dashboard.
9. **Every table the login surface grows is named** (design M5): the retention pin's list,
   the table lists in `crons.ts`, `memberRemoval.ts`, `auth.md` and the spec.
10. **Tests move with the code that forces them** (design M4): the build is one unit
    (schema, request path, retention/erasure, tests) because `convex/tsconfig.json`
    includes the tests. Request-path tests use a plain `await t.action(...)` under the
    fake clock, and `runOnlyPendingTimers` + `finishInProgressScheduledFunctions` to run
    one hop — not `settle`, which can fire the processor before the "before" snapshot.
    Structural pins list what is allowed rather than what is forbidden.

### Questions for the reviews

1. **Keep the endpoint a `publicAction` that calls one mutation, or make it a public
   mutation?** A mutation holds no action permit at all, but it breaks the pinned
   statement *"this backend has no unauthenticated write builder"* and adds a
   `publicMutation` to the vocabulary. *Default: keep the action.*
2. **Malformed input: enqueued and classified by the processor (the request path stays
   branch-free), or refused on the request path?** A malformed address is the
   requester's own input, so a branch there leaks nothing about anyone else. *Default:
   enqueue — one path, easier to pin.*
3. **The scheduler queue is the new shared resource under a flood.** Each request is one
   insert plus one scheduled mutation; a sustained flood builds a backlog that delays
   legitimate decisions rather than blocking actions. Is that acceptable as the residual,
   and does the send ceiling still bound mail? *Default: acceptable, and stated.*
4. **Anything the id-carrier misses** — a path that still hands an address, or a code, to
   the scheduler or to a log a caller can read.

## Implementation Status

| Phase | Status | Agent | Summary | Detail |
|-------|--------|-------|---------|--------|
| 1b Baseline | done | code-investigator | Request path, `signInAttempts`, the full kill-list, scheduler and `convex-test` facts; `publicMutation` is pinned out | [`baseline-review.md`](baseline-review.md) |
| 2 Design review | done — Needs Changes | code-investigator | Fits the code; 5 majors folded in above | [design review](../../4-reports/reviews/2026-09-25-T039-sign-in-request-returns-without-waiting-design-review.md) |
| 2 Security review | done — **ENDORSE WITH CONDITIONS** | review-security | "Build it"; no Critical/High; 4 conditions folded in above | [security review](../../4-reports/security/2026-09-25-T039-sign-in-request-returns-without-waiting-security-design-review.md) |
| 3 Build — schema, request path, retention/erasure, tests | done — verified | code + TM | Enqueue-and-return request path; ids only through the scheduler; `signInRequests` with retention, prune and erase; 73 tests; each security condition mutation-checked | [`build.md`](implementation/build.md) |
| 4 Docs | done | code | `auth.md` request flow and six-point flood residual; spec *Constant shape*, step 3, records table, *Key code*; four comment sites | [`docs.md`](implementation/docs.md) |
| Post-impl security review | done — Pass, no Critical/High | review-security | Conditions 1–4 and all Lows landed; one new Low (a flood aimed at one address can delay that address's erasure until the queue drains), accepted and stated in code | [security code review](../../4-reports/security/2026-09-25-T039-sign-in-request-returns-without-waiting-security-code-review.md) |
| Post-impl code review | done — Pass with notes | code-investigator | No logic errors, kill-list clear, no dead code; twelve statements the new shape made false corrected | [code review](../../4-reports/reviews/2026-09-25-T039-sign-in-request-returns-without-waiting-code-review.md) |
| Cross-project survey | done | code-investigator | 4 redesign · 2 targeted fixes · 1 sound (+2 inherit offansk's) | [survey](../../4-reports/research/2026-09-25-sign-in-implementations-survey.md) |

## Follow-ups

*Every item ends `done` or `deferred → <destination>`.*

- **A flood aimed at one address can hold off that address's erasure** until the queue
  drains (about an hour at most). Revocation is a separate path and unaffected; nothing
  is exposed. Accepted residual, stated in `convex/memberRemoval.ts`; the operator re-runs
  the erase. `done`
- **An erase can still let one mail go** if it lands between the challenge being stored
  and the send leaving; that code can no longer be redeemed. Stated in
  `convex/memberRemoval.ts` and `docs/guides/auth.md`. `done`
- **Two checks have no failing test**, both judged harmless by the security code review:
  `abandonSignInSend`'s `sent`-row requirement (nothing can reach it with another row), and
  the erase walk's overlong-address key (a regression would leave only overlong junk
  strings, pruned within the hour). `done` — accepted as stated.
- **Other projects' sign-in** — four need a redesign, two need targeted fixes, one is
  sound; each is that repository's own work and approval. `deferred → the owning projects`,
  per the [survey](../../4-reports/research/2026-09-25-sign-in-implementations-survey.md).
- **Production-by-hand:** none. This repo is never deployed, and the new prune ships as a
  cron with the code. `done`

## References

- `docs/4-reports/security/2026-09-23-T036-scaffold-ships-the-sign-in-gate-security-code-review.md` → the Medium finding this task answers
- `docs/specifications/sign-in-identity.md` → *Constant shape, and what it protects*
- T036 — the sign-in backend this reworks one path of
