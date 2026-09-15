# Phase 5b — crons, the erase path, and the two missing builders

**Status:** done — not verified in this repo. `convex codegen` cannot run here (Phase 0's
finding), so every `internal.*` reference this phase writes fails to resolve against the
committed `_generated/api.d.ts`. See *Verification* for the exact list, so the expected
failures can be told from real ones.

**Files:**

- `convex/crons.ts` — new. The three prunes and the schedule, plus the enumeration of the
  eight tables that are *not* pruned.
- `convex/memberRemoval.ts` — new. The erase path (both keys) and the revocation action.
- `convex/gates.ts` — edited, only for the two documented additions plus the two sentences
  they made stale.

**Not touched:** `signIn.ts`, `signInGate.ts`, `otpRedeem.ts`, `registration.ts`,
`auth.ts`, `schema.ts`, `authGate.ts`, `signInChallengeCore.ts`, any `.env*`, anything
under `_generated/`.

---

## 1. `convex/crons.ts`

### The prunes

| Table | Retention | Range | Continuation |
|---|---|---|---|
| `signInChallenges` | the code's own life (`SIGN_IN_CODE_TTL_MS`, 10 min), already on the row as `expiresAt` | `by_expires`, `expiresAt <= now` | re-take; every candidate is deleted, so the range shrinks |
| `signInAttempts` | `signInGate.ATTEMPT_RETENTION_MS` (30 days), imported not restated | `by_window`, `windowStart < now − retention` | same |
| `authRateLimits` | none by time — a row goes when its allowance has fully grown back | `by_creation_time`, cursored | `_creationTime` cursor, because this one **skips** rows |

Schedule: challenges every 15 minutes; attempts hourly at :20; rate limits hourly at :40.
Each entry carries its own reason for its frequency.

Three things worth pulling out of the file:

**The prunes are what make the retention real.** `ATTEMPT_RETENTION_MS` has been a constant
nothing read since Phase 2 — `signInGate.ts` says so in its own docstring
("**Nothing enforces this yet.**"). That docstring is now stale in the good direction; I did
not edit it, because `signInGate.ts` is not mine this phase. **Cross-phase note: that
paragraph should lose its "nothing enforces this yet" sentence.**

**Every prune is bounded per transaction and continues itself.** 256 rows per transaction,
then `ctx.scheduler.runAfter(0, …)` when the page was full. This is not decoration: two of
the three tables are grown by an *unauthenticated* endpoint, so a fixed page *per run*
falls permanently behind anyone who cares to fill them — and a prune that cannot keep up is
the same defect as no prune. Termination is argued per function; the cursored one is the
one that can skip rows, and a self-scheduling mutation that skips rows without a cursor
loops forever.

**`authRateLimits` — a deliberate departure from the named reference, flagged here so it can
be reversed in one line.** The brief pointed at `~/Developer/ikomm-aksjer/convex/authSweep.ts:198-245`,
which recomputes the library's linear decay (`rateLimit.js:45-48`) from its own copy of
`maxFailedAttempsPerHour` and deletes rows whose restored allowance has reached the max. I
read it and shipped the **max-independent form of the same condition** instead:

```
rate = max per hour, whatever max is;  attemptsLeft never goes below 0
  ⟹ recovery from the floor takes at most one hour, for every possible max
  ⟹ now − lastAttemptTime >= 1 h  implies  fully recovered
```

Why not the recomputation: `convex/auth.ts` deliberately leaves
`signIn.maxFailedAttempsPerHour` **unset** (so the library default of 10 at `rateLimit.js:1`
applies), and a copier may set it. A local copy of that number that is *lower* than the
configured one deletes rows **mid-lockout** — silently, and in the unsafe direction, handing
a caller their attempts back. The hour test has no constant to desynchronise. It is
conservative in the safe direction only: it keeps an already-recovered row for up to an hour
longer, never deletes one early. The file says all of this at the function, including "do
not restore the recomputation" — with an hour elapsed the recomputed test is always true, so
adding it back would be dead code that reads as load-bearing.

`lastAttemptTime` decides and `_creationTime` only finds candidates (there is no index on
`lastAttemptTime`; `lastAttemptTime >= _creationTime` always, so the creation-time range is
the superset a candidate range must be). That is ikomm's structure, kept.

### The enumeration — eight tables, four reasons

"Nothing to sweep" is written as an enumerated claim, verified by listing every
`ctx.db.insert` under `@convex-dev/auth@0.0.94`'s `dist/server/implementation/` rather than
from the documentation:

| Table | Why it is not pruned |
|---|---|
| `authVerificationCodes` | cannot grow — `createVerificationCode.js:50` needs an e-mail/phone provider, `userOAuth.js:36` needs the OAuth callback route |
| `authVerifiers` | cannot grow — one insert (`verifier.js:3`) reached only from `callVerifier` at `signIn.js:138`, inside `handleOAuthProvider`; the route that fills its signature (`index.js:164`) is registered only when `hasOAuth`, and it **patches** |
| `authAccounts` | cannot grow — its only insert is `users.js:109` inside `upsertUserAndAccount`, four closed call sites |
| `users` | no insert path outside `registration.registerMemberRow`; a row is a *person*, removed by the erase path and never by a schedule |
| `authSessions` | grows one row per successful sign-in by a member; never self-prunes (`sessions.js:19-28` deletes only the caller's *own* prior session; an expired row goes only if a client returns and presents its refresh token, `refreshSession.js:13-21`) |
| `authRefreshTokens` | grows one row per token issue **and one per refresh** (`refreshTokens.js:9`), deleted only with their session |
| `_scheduled_functions` | a system table — no app code can delete a row in it |
| `releaseMeta` | one row, rewritten per release |

**The first three are contingent on the PROVIDER LIST, not on the library, and the file says
so at the top of that block** — a copier who registers `ResendOTP` flips all three in one
line and then needs prunes nobody has written.

**The two that do grow are not swept for a concrete reason rather than a judgement:** the
field a retention sweep would range on is not indexed. `authSessions` indexes `userId` only
and `authRefreshTokens` indexes `sessionId` — neither has an index on `expirationTime`, so a
sweep over them is a full table scan. The file names what a copier does instead (restate
`authSessions` in `schema.ts` the way `users` is restated, with an `expirationTime` index and
the spread still first, then add the prune here). Both are bounded *per member* and
membership is closed, so neither is strangers-growable.

---

## 2. `convex/memberRemoval.ts` — the erase path

### Why that name and not `erasure.ts`

The module holds two operations, not one: `eraseMember` / `eraseAddress`, and
`revokeMemberAccess` (the `invalidateSessions` half that Phase 3 left owed). They belong
together — both are operator-run removals of access, and both need something a single gated
mutation cannot do (one needs two key spaces, the other needs an action ctx) — which is
exactly why neither fits in `registration.ts`, whose header already says the erase path is
not there. A module called `erasure.ts` containing a revocation action would be the kind of
name-that-lies this backend's comments argue against. Renaming it is one `git mv` plus three
docstring references if the name is not wanted.

### Two keys, stated once

| Key | Tables |
|---|---|
| `users._id` | `authSessions` → `authRefreshTokens`; `authAccounts` → `authVerificationCodes`; `users` |
| the normalised address string | `signInChallenges`, `signInAttempts`, `authRateLimits` |

The header states that a person has two keys, that a `users._id` join **cannot see** the
second set at all (there is no column to join on — not "might miss them"), and why the
address key is a **deliberate exception to code-craft → *References are IDs*:** a challenge
is written by an unauthenticated login field at a moment when no identity exists and may
never exist, so keying it on a `users._id` would mean minting the identity to hold the
claim — the precise defect the whole backend is built against. The exception is charged for:
erasure, retention, and any future "everything about this person" question each need both
keys.

The two keys agree only because one normaliser serves every writer, so `eraseMember` reads
the address key **off the `users` row it is about to delete**, derived the way the writers
derived it (`capStoredEmail(normalizeEmail(…))`) rather than by an argument about why an
already-normalised value needs neither.

### The fourth location, stated and not worked around

`_scheduled_functions` persists the arguments of every scheduled call, and
`signIn.requestSignInCode` schedules `signIn.deliverSignInCode` with `{ email }`. No app
code can delete a row in a system table. The header says so, says **do not build a
workaround** and names why each shape that looks like one costs more than the residual
(dropping the scheduler hand-off removes the constant-latency mechanism; hashing the address
makes the mail undeliverable; routing through an app-owned row re-creates a
stranger-growable table). It is bounded by the scheduled function's own lifetime — the
platform's retention, not ours — and it **never holds a code**, because Phase 2 mints the
code *inside* the scheduled action precisely so no credential crosses that boundary.

### What shipped

| Export | Kind | What it does |
|---|---|---|
| `eraseMember` | `systemMutation({ userId })` | both keys, one transaction; returns the counts as the operator's receipt |
| `eraseAddress` | `systemMutation({ email })` | the address key only — for somebody who was never registered; **refuses** (`member_exists`) if a `users` row still holds it, so it cannot be a half-erase that reports success |
| `revokeMemberAccess` | `systemAction({ userId })` | `setMemberActive(false)` **then** `invalidateSessions` |
| `RemovalErrorCode` | type | `'not_found' \| 'member_exists'` |
| `MemberErasureCounts` / `AddressErasureCounts` | types | the receipts |

Four decisions inside it, each argued at the code:

- **`eraseMember` reads the `users` row first and deletes it last.** In one transaction that
  is presentational (Convex mutations are atomic); it stops being presentational the moment
  anyone pages it, because deleting the `users` row in the first page makes the rest
  unreachable by any index this schema has. The file says the paged version must keep that
  delete in the last page, and names the fan-out worth measuring first
  (`authRefreshTokens`, one row per refresh over a session's life).
- **Erase does not call `invalidateSessions`.** It deletes the session and refresh-token
  rows itself — the same work, in the transaction that is already open and that has to be
  atomic anyway. An access token already issued still validates for the rest of its hour;
  every gated call refuses it because `requireMember` loads the (now absent) `users` row and
  throws `not_signed_in`, which is the case that code was widened to cover.
- **`authVerifiers` is not walked, and that is complete rather than missed.** Its rows
  reference `authSessions` but the library indexes only `signature` — no `sessionId` index —
  so a verifier row belonging to a deleted session would be unreachable by index. It does not
  arise (one insert site, OAuth-only). A copier adding OAuth must restate `authVerifiers` in
  `schema.ts` with a `sessionId` index and walk it here, in the same change.
- **The address walk does not validate the address, and does not guard the empty string.**
  `signInAttempts` deliberately records malformed input (the `invalid-address` outcome) and
  files a caller who sent no address at all under `''`. Applying `isValidEmail` here, or an
  early return on `''`, would make the erase path unable to reach exactly the rows an
  unvalidated public endpoint wrote — the opposite of what an erasure is for.

One honest limit, written at the function: **`authRateLimits` is reached only on an exact
match.** Its `identifier` is whatever the caller put in `params.email`
(`verifyCodeAndSignIn.js:22`) — never normalised by the library, not necessarily an address —
so a row written for `Them@Example.test` is a different key and this walk cannot see it; the
table's only index is `identifier`, so finding it would mean scanning. What bounds that
residual is the new prune: every row there is fully recovered within an hour of its last
failure and goes on the next run. The rows this app itself writes are always normalised.

### `revokeMemberAccess` — the ordering contract becomes code

`gates.ts` has carried "flip first, then invalidate" in prose since Phase 5a; `registration.setMemberActive`
ships step 1 and says step 2 is owed. This is both steps in one call, so the order stops
depending on whoever reads the docstring next. Step 1 throwing `not_found` on an unknown id
also means step 2 is never reached with one. It does not touch `isAdmin`: a revoked admin who
is re-admitted with `registration:setMemberActive true` is still an admin, which is what an
operator flipping a flag back expects.

---

## 3. `convex/gates.ts` — the two additions, and nothing else

```ts
export const systemAction = internalAction
export const publicAction = action
```

Both are plain aliases, for the reason `systemMutation` is one: a wrapper would add a call
frame and check nothing, and what the name buys is that the audience was *chosen* at the
definition site. `publicAction`'s docstring carries the substance — that it is a real
audience with exactly one member and is meant to stay that way, that it is **not** the escape
hatch for "this function does not fit a gate", the two things a copied project must do with
it (allowlist it, and make the pin match the *action* builder — a pin written against query
and mutation builders alone silently exempts every action), and that the absence of
`publicQuery` / `publicMutation` is a statement rather than an oversight.

Two edits beyond the additions, both because the additions made an existing sentence false —
staleness I caused, not restructuring:

- the header's **"THE THREE NAMES"** list is now five, with a paragraph naming the two
  audiences still without a builder (`memberQuery`, `adminMutation`) as a gap rather than a
  decision;
- the `invalidateSessions` docstring's closing **"Neither path is built yet"** paragraph now
  points at `memberRemoval.revokeMemberAccess` and states why erasure deliberately does *not*
  call `invalidateSessions`.

Nothing else in that file was touched — not the builder types, not the `any` bodies, not
`requireMember`.

**`convex/signIn.ts` still uses raw `action` / `internalAction`, and I did not migrate it.**
That file is not mine this phase. The migration is now a two-line rename —
`requestSignInCode`'s `action` → `publicAction` and `deliverSignInCode`'s `internalAction` →
`systemAction`, changing the import from `./_generated/server` to `./gates` — plus deleting
the header block in `signIn.ts` that explains the deviation and the §8 note in
`phase-2-gate.md`. Until it happens, "every function routes through `gates.ts`" has exactly
two exceptions and they are both in `signIn.ts`.

---

## Verification

**Not typechecked, and the reason is Phase 0's, not this phase's.** `convex codegen` cannot
run in this repo (it contacts the deployment and has no offline flag), so the committed
`_generated/api.d.ts` still holds `fullApi = { release }` and no `internal.*` reference
resolves.

**The reference sites this phase adds — 7, all of which need codegen:**

| File | Line (approx.) | Reference |
|---|---|---|
| `crons.ts` | in `pruneSignInChallenges` | `internal.crons.pruneSignInChallenges` (self-continuation) |
| `crons.ts` | in `pruneSignInAttempts` | `internal.crons.pruneSignInAttempts` (self-continuation) |
| `crons.ts` | in `pruneAuthRateLimits` | `internal.crons.pruneAuthRateLimits` (self-continuation) |
| `crons.ts` | schedule block | `internal.crons.pruneSignInChallenges` |
| `crons.ts` | schedule block | `internal.crons.pruneSignInAttempts` |
| `crons.ts` | schedule block | `internal.crons.pruneAuthRateLimits` |
| `memberRemoval.ts` | in `revokeMemberAccess` | `internal.registration.setMemberActive` |

That is on top of the 7 pre-existing sites (`otpRedeem.ts` ×1, `signIn.ts` ×6), so a
`pnpm typecheck` run against this tree should show failures at **14 reference sites and
nowhere else**. Anything outside that list is a real finding.

**No workaround was taken for it:** nothing under `_generated/` was hand-edited, no `as`
assertion, no `any`, no weakened type, no reference written in a shape that "happens to
compile". Both new modules annotate their handler return types explicitly — not decoration,
but the same self-reference cut `otpRedeem.ts` documents: a module that names `internal`
feeds the generated `internal` type, so inferring its exports from its handlers is circular.

**What I did run:** every file was parsed as TypeScript (esbuild `transformSync`, syntax
only) — `crons.ts`, `memberRemoval.ts` and `gates.ts` all parse clean. That is a syntax
check and nothing more; it says nothing about types.

**Read-for-correctness, against the installed 0.0.94 rather than from memory:** the insert
inventory behind the enumeration, `rateLimit.js:45-48`'s decay and the `identifier !== undefined`
guard at `verifyCodeAndSignIn.js:22,33-34`, `handleCredentials` (`signIn.js:102-116`) touching
no rate limit at all, `callVerifier`'s single call site, `verifierSignature` patching rather
than inserting, `sessions.js:19-28`, `refreshTokens.js:9`, `refreshSession.js:13-21`, and
`invalidateSessions`' action-ctx signature (`implementation/index.d.ts:345-348`). Every index
used exists — checked against `schema.ts` and against the library's `authTables`
(`implementation/types.js:30-121`).

**Cannot be verified here at all, and is not claimed to be:** that the crons actually
register and fire, that a continuation chain drains as intended, and that an erase run
deletes what the counts say. All three need a deployment, which this repo does not have.

---

## Cross-phase notes

1. **`signInGate.ATTEMPT_RETENTION_MS`'s docstring is now stale in the good direction** — it
   says "**Nothing enforces this yet.** The prune cron is Phase 5b's … Until that cron exists
   the retention is a promise the code does not keep". It exists. That paragraph should be cut
   to a pointer at `crons.pruneSignInAttempts`. I did not edit the file because it is not mine
   this phase.
2. **`signIn.ts`'s two raw builders can now be migrated** — see §3. Two-line rename plus the
   deletion of the header block that explains the deviation.
3. **`auth.ts` deserves one cross-reference.** Its "`maxFailedAttempsPerHour` is deliberately
   not set" comment is now load-bearing for a second file: if a copier sets it, they should
   read `crons.RATE_LIMIT_FULL_RECOVERY_MS` before assuming nothing else depends on the
   library's rate-limit accounting. (With the hour test shipped, nothing breaks if they miss
   it — that is the point of the max-independent form — but the pointer is cheap.)
4. **Phase 6 gains three assertions from this phase**, and one of them is high value:
   - `crons.ts` registers a prune for each of `signInChallenges`, `signInAttempts` and
     `authRateLimits` — the enumeration's claim is only enforced if the three entries exist;
   - `eraseMember` reaches **both** key spaces: register a person, write a challenge and an
     attempt row for their address, erase, assert every one of the six tables is empty for
     them. This is the assertion that would have caught the security review's Medium;
   - no module under `convex/` imports a builder from `./_generated/server` — which is
     `gates.ts`'s stated purpose and is currently false in exactly one file (§3).
5. **Phase 8b documents:** the erase path's two keys and the `_scheduled_functions`
   residual (a copier's privacy policy has to name it); the retention table above; that the
   two session tables are named-not-swept and what a copier adds if they accumulate; and
   `memberRemoval:eraseAddress` as the erasure path for somebody who was never a member,
   which is the request this backend will actually receive.
6. **The release queue** (`next-release-queue.md`, which does not exist yet — Phase 8's) gets
   a row for the crons: they begin running the moment the deployment picks up `crons.ts`, and
   the first `pruneSignInAttempts` run on a long-lived deployment deletes everything older
   than thirty days in one drain. That is intended, and it is the kind of first-run that should
   be read back rather than discovered.

---

## Questions

Each has a default and each is reversible in a few lines.

1. **The `authRateLimits` test: the hour, or ikomm's recomputation?**
   *Default (shipped): the max-independent hour test*, for the desynchronisation reason
   above. Reversing it is ~6 lines: restore `LIBRARY_MAX_FAILED_SIGN_INS_PER_HOUR = 10` with
   its `rateLimit.js:1` citation and the `attemptsLeft + restored < max` skip.
2. **Module name: `memberRemoval.ts`, or `erasure.ts` with the revocation action elsewhere?**
   *Default (shipped): `memberRemoval.ts`*, holding both removals. The alternative is
   `erasure.ts` plus putting `revokeMemberAccess` in `registration.ts` beside
   `setMemberActive` — which reads well, and which I did not do because `registration.ts` is
   not mine this phase and its own header says the erase path is not there.
3. **Should the prunes self-continue at all?** *Default (shipped): yes*, 256 rows per
   transaction with an immediate reschedule. The simpler alternative is ikomm's one-page-per-run,
   which cannot keep up with an unauthenticated writer. Dropping the continuation is three
   lines per function.
4. **Should `eraseMember` be reachable by address as well as by id?** *Default (shipped): no* —
   `eraseAddress` refuses when a `users` row holds the address rather than erasing the member,
   so an operator with only an address runs `registration`-side lookup first. Adding an
   `email` overload would make the two functions' refusal semantics overlap, which is where a
   half-erase hides.
