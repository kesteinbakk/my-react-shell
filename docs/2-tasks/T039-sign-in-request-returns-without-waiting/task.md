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

*Written after the baseline.*

## Implementation Status

| Phase | Status | Agent | Summary | Detail |
|-------|--------|-------|---------|--------|
| 1b Baseline | in-progress | code-investigator | — | `baseline-review.md` |
| Cross-project survey | in-progress | code-investigator | — | `docs/4-reports/research/` |

## Follow-ups

*Every item ends `done` or `deferred → <destination>`.*

## References

- `docs/4-reports/security/2026-09-23-T036-scaffold-ships-the-sign-in-gate-security-code-review.md` → the Medium finding this task answers
- `docs/specifications/sign-in-identity.md` → *Constant shape, and what it protects*
- T036 — the sign-in backend this reworks one path of
