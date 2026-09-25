# T039 — the sign-in request returns without waiting

Status: in-progress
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
| 2 Design review | in-progress | code-investigator | — | `docs/4-reports/reviews/` |
| 2 Security review | in-progress | review-security | — | `docs/4-reports/security/` |
| Cross-project survey | in-progress | code-investigator | — | `docs/4-reports/research/` |

## Follow-ups

*Every item ends `done` or `deferred → <destination>`.*

## References

- `docs/4-reports/security/2026-09-23-T036-scaffold-ships-the-sign-in-gate-security-code-review.md` → the Medium finding this task answers
- `docs/specifications/sign-in-identity.md` → *Constant shape, and what it protects*
- T036 — the sign-in backend this reworks one path of
