# T037 — scaffold-records-what-the-error-boundary-caught

**Status:** planning

The scaffold gains the client-error half of the ecosystem rule "a caught error is evidence — record it before you render anything": a `clientErrors` table (one row per person+fingerprint+build, with a count, retention ranging on LAST OCCURRENCE), `report` / `listRecent` / `prune`, the retention cron, the client module, and a root `errorComponent` wired to them — plus the erasure step and the privacy-policy section a user-keyed table obliges. The framework-neutral half is **done and committed in `my-kit`** (`@kesteinbakk/my-kit/core` → `isStaleTabError`, `claimStaleReload`, `announceStaleReload`, `describeClientError`); the reference implementation is `~/Developer/rsornaments` at `f05991f`. **Unblocked** — both blockers cleared: the installed kit (2.0.0) exposes all four `core` exports, and T036 committed the substrate — `users` as the only people table, `memberMutation`/`adminQuery`/`systemMutation` in `convex/gates.ts`, `convex/crons.ts`, and the erase path in `convex/memberRemoval.ts` (add `clientErrors` to its `users._id` walk). The test runner is in: T037's unauthenticated or HTTP entries go in `convex/gates.test.ts` → `PINNED_UNAUTHENTICATED` / `PINNED_HTTP_ROUTES`.

**Affects:** `convex/schema.ts`, `convex/clientErrors.ts`, `convex/crons.ts`, `src/lib/clientErrors.ts`, `src/routes/__root.tsx`, `src/main.tsx`, the policy route

*Carried over from the retired task index, where this task had no folder of its own.*
