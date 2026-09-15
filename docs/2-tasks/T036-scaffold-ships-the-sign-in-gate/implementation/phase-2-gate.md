# Phase 2 — the gate, the request action, the send seam

**Status:** done — not typecheckable in this repo (see *What codegen has to resolve*).

**Files:** `convex/signInGate.ts` (new), `convex/signIn.ts` (new). Nothing else was touched —
not `schema.ts`, `authGate.ts`, `signInChallengeCore.ts`, `gates.ts` or `registration.ts`, and
nothing under `src/`.

**Not in this phase:** redemption, `auth.ts`, `auth.config.ts`, `http.ts` (Phase 4); the prune
crons and the erase path (Phase 5b); the login form (Phase 7).

---

## What shipped

### `convex/signInGate.ts` — the decision, as plain transaction functions

| Export | What it is |
|---|---|
| `ATTEMPT_WINDOW_MS` · `ATTEMPT_RETENTION_MS` | the counter bucket (1 h) and the declared retention (30 d) |
| `SEND_COOLDOWN_MS` · `MAX_SENDS_PER_ADDRESS_PER_WINDOW` | 60 s between codes; 5 codes per address per window |
| `DEPLOYMENT_MAX_SENDS_PER_WINDOW` | 300 — **sends**, not requests |
| `SignInVerdict` · `signInGateVerdict(user)` | the membership decision, and the one function a copied project widens |
| `attemptWindowStart` · `recordSignInAttempt` | the attempt record |
| `addressSendRecord` · `withinAddressSendBudget` · `deploymentSendCount` · `withinDeploymentSendCeiling` | the two budgets |
| `replaceSignInChallenge` · `discardSignInChallenge` | the challenge write and its cleanup |
| `decideSignInRequest` | the whole request decision, in order, returning `{ send }` |

No Convex function definitions and no `_generated/api` import, so the module cannot close an
import cycle and the decision reads as a decision rather than as a request handler.

### `convex/signIn.ts` — the plumbing and the seam

| Export | Kind | What it is |
|---|---|---|
| `SignInCodeMail` · `SendSignInCode` | types | the send contract — **required**, never optional |
| `SIGN_IN_CODE_LOG_ENV_VAR` | const | `SIGN_IN_CODE_LOG_ENABLED`, the positive allow-signal |
| `SignInSendErrorCode` | type | `'send_not_configured'` |
| `sendCode` | `SendSignInCode` | **the one thing a copier fills in.** Dev logger on `=== 'true'`; throws otherwise |
| `openSignInAttempt` | `systemMutation` | the decision, returning `{ send }` and nothing else |
| `recordAttempt` | `systemMutation` | the action-side attempt writer |
| `storeSignInChallenge` | `systemMutation` | hash in, `expiresAt` out |
| `dropSignInChallenge` | `systemMutation` | retire a challenge whose code never went |
| `deliverSignInCode` | `internalAction` | mint → hash → store → send; scheduled, never awaited |
| `SIGN_IN_REQUEST_FLOOR_MS` | const | 1 000 ms — the latency floor |
| `requestSignInCode` | `action` | **the one public, unauthenticated endpoint in this backend** |

File-local: `logSignInCodeToConvexLog`, `padToRequestFloor`.

---

## 1. Constant shape

One internal mutation returns `{ send: boolean }` — no reason, no verdict, no normalised
address echoed back. The action returns `null` on every path. Everything thrown behind the
boundary becomes a `send-failed` attempt row.

**The two conditions the reviews pinned, and how each is met.**

**The argument validator cannot refuse where the handler would not.** `email` is
`v.optional(v.any())`, not `v.optional(v.string())`. The looser spelling is deliberate and is
the line in the file most likely to be "tidied" into `v.string()` — so it carries a docstring
saying don't. `v.optional(v.string())` closes only half the hole: a *missing* argument stops
being distinguishable, but a *wrong-typed* one (`email: 123`) still returns a validation error
where a well-formed address returns `null`. The brief names both. `v.any()` plus a coercion in
the handler (`typeof submitted === 'string' ? submitted : ''`) sends every unusable input down
the same `invalid-address` branch as a mistyped address.

The property that actually holds is narrower than "the validator never refuses", and the
docstring states it in that form: **the validator cannot refuse on the basis of the address.**
It still refuses an unknown extra argument — which leaks nothing, because the caller chose that
shape and learns only what they already knew. `v.any()` adds no storage risk either: a caller
could always have sent a megabyte *string*, and `authGate.capStoredEmail` is what bounds what
is written.

**A throw escaping the boundary is impossible, not unlikely.** Every statement that can fail is
inside the `try`; `email` is hoisted above it so the `catch` can still file the attempt; the
`catch` body's own mutation is wrapped in a second `try` whose handler is empty on purpose;
`padToRequestFloor` cannot throw by construction; and the handler's last statement is
`return null`.

---

## 2. Constant latency — the precondition was verified first

**The mechanism is option (a): pad to a fixed floor.** `Date.now()` at handler entry,
`padToRequestFloor` sleeps the remainder of `SIGN_IN_REQUEST_FLOOR_MS` (1 000 ms) on the way
out, on every path including the one that caught.

**The precondition the task doc required the implementer to verify — a timer being actually
available in the Convex action runtime — holds, and here is the evidence rather than an
assumption.**

1. `setTimeout` / `setInterval` are implemented in Convex's shared UDF runtime
   (`npm-packages/udf-runtime/src/02_timers.ts` in `get-convex/convex-backend`) on top of
   `performAsyncOp("sleep", …)`.
2. That async op is handled in the **action** environment of the isolate:
   `crates/isolate/src/environment/action/task_executor.rs` dispatches
   `AsyncOpRequest::Sleep { until, … }` to a `run_sleep` implementation. Queries and mutations
   are the deterministic environment and have no such op — a second, independent reason the pad
   lives in the action and not in the decision mutation.
3. Empirically, `offansk` runs `await new Promise((r) => setTimeout(r, SEND_PACING_MS))` inside
   ordinary (non-`"use node"`) Convex actions in production to pace mail sends
   (`convex/notificationSend.ts:1292`, `convex/contactMessages.ts:644`,
   `convex/invitationMail.ts:564`; only `convex/videoBlob.ts` in that backend carries
   `"use node"`).

Convex's public runtime docs list supported globals and do **not** name the timers either way,
which is why (1)–(3) are cited rather than the docs.

**So the fallback was not needed.** Option (b) — always write the challenge and always schedule
— was not taken, and must not be taken without the user's yes: it makes `signInChallenges`
stranger-growable, holding addresses nobody registered, which is new personal data with its own
retention. Option (c), documenting the leak, is what this falls back to if the floor is ever
removed.

**The residual, stated so the floor is not read as a guarantee.** Padding equalises the branches
only while every branch finishes *inside* the floor. A branch that overruns is measured at its
own length, and the branch most likely to overrun is `sent` — the one doing the most work and
the one worth hiding. Hence: the floor sits far above the slowest branch (one indexed `users`
read, two indexed `signInAttempts` reads, one attempt write, one scheduler hand-off); it may be
raised freely; **lowering it toward measured request time gives the oracle back, quietly.** A
deployment whose p99 approaches it has lost the property. A global slowdown is not hidden and
does not need to be — it moves every branch together.

**If the timer ever disappears, shape wins over latency.** The `setTimeout` call sits inside a
`try` that resolves the promise on failure. A rejection there would escape the constant boundary
and become the one response shape that tells a caller something — so the code trades away
constant *latency* (the weaker property, conditional on the membership model) rather than
constant *shape* (which holds in both models and also closes the budget probe and the
suppression-list oracle).

---

## 3. The send seam

`sendCode` is a **required** `SendSignInCode`. There is no `sendCode?:` and no `await
config.sendCode?.(…)` anywhere in this backend, because an optional function invoked with `?.`
silently succeeds when absent — the same defect as a dev logger reaching production, in a
different costume.

The gate is a **positive allow-signal compared to a literal**: the development logger is
selected only when `process.env.SIGN_IN_CODE_LOG_ENABLED === 'true'`, matching the house
pattern at `offansk/convex/auth.ts` and `kons-ev/convex/auth.ts` (where a dev-only sign-in path
is selected by exactly this shape and is an empty array for every other value). **With the flag
absent — the state every deployment starts in — `sendCode` throws.** The throw is caught by
`deliverSignInCode`, becomes a `send-failed` attempt row, and costs the enumeration guarantee
nothing: the caller was answered `null` a second earlier by an action that never awaited it.

The docstring names the three implicit gates an implementer reaches for and why each fails
**open** — `NODE_ENV !== 'production'` is `undefined !== 'production'` → true on prod; a
deployment-name or `CONVEX_SITE_URL` substring allowlist grants on a string it does not
recognise; `import.meta.env.DEV` is a client-bundle notion this repo already records as
unreliable in a consumed dist.

**One deviation from the house pattern, deliberate:** the flag is read *per call* rather than at
module load. Both are fail-closed. Per call means unsetting the variable takes effect on the
next send rather than on the next isolate, and there is no module-evaluation order to reason
about. The house pattern reads it at module level because it selects a *provider array*, which
`convexAuth()` must be handed at definition time; a function seam has no such constraint.

---

## 4. The deployment ceiling counts sends, and tripping it alerts

`DEPLOYMENT_MAX_SENDS_PER_WINDOW = 300` — the word `SENDS` is in the name and the first
paragraph of its comment says why. `deploymentSendCount` counts `sent` rows only.

**The ceiling check runs LAST**, after the shape check, the registry lookup, the eligibility
gate and the per-address budget. That ordering is what makes the ceiling attacker-proof and it
is written down at both ends: reaching the check requires the caller to already hold that many
registered, active, in-budget addresses (≥ 60 at 5 each), so a stranger looping the public
action is refused as `not-registered` several checks earlier and can neither consume the
deployment budget nor reach its log line.

**It also bounds its own read**, which is why a `.collect()` is acceptable there: each `sent`
row carries a count of at least one, so at most `DEPLOYMENT_MAX_SENDS_PER_WINDOW` rows exist per
window and the check reads at most two windows' worth. A copier raising the ceiling to five
figures has also turned that read into a five-figure scan — said in the comment.

**The alert, stated honestly because the half-measure is the thing the spec forbids.** A Convex
backend with no dependencies has one outbound channel, so `withinDeploymentSendCeiling` writes a
distinctive, greppable line — `[sign-in] DEPLOYMENT SEND CEILING TRIPPED` — with the count, the
ceiling and the window, and **no address** (who was refused is not the operator's signal; how
many sends the deployment made is). The comment says in as many words that **a line in a log
nobody reads is not an alert** and that what turns it into one is a Convex log-stream or
exception-reporting rule matching that exact string, wired by the copier in the same change that
provisions mail. That is a row for the release queue (Phase 8) and a residual gap until then —
see *Residual gaps*.

It logs on *every* refusal rather than once, which is safe only because of the ordering above:
the only callers who can produce the line are real members being locked out, so the volume is
the size of the incident.

---

## 5. A re-issued code replaces the prior challenge

`replaceSignInChallenge` deletes every row for the address before inserting. Two live codes per
address would multiply the guessing surface by the send budget — an attacker would face not one
8-digit code with one failure cap but five of them at once, each with a cap of its own. It is
also what a person clicking "send it again" expects: the older mail stops working.

The delete is a loop rather than a `.first()`: the table is written in exactly one place, so a
second row should be impossible, and an impossible row that survives is a live code nobody can
see.

`discardSignInChallenge` (the failed-send cleanup) matches on the **hash**, not merely the
address. A blind delete-by-address would let a failing send retire a *newer* challenge a later
request had already replaced it with — a member locked out by somebody else's failure.

---

## 6. The note beside the budget constant

`MAX_SENDS_PER_ADDRESS_PER_WINDOW`'s docstring carries both halves the brief and the reviews
asked for:

- **The `sent` attempt row is written before the send** (inside the decision mutation, while the
  mail leaves from a scheduled action afterwards). A `sendCode` seam that throws therefore
  consumes the budget for a mail that never went. That is the right direction — it throttles
  rather than opens — and the cost is stated plainly: a broken mail seam does not degrade, it
  **locks a member out for the rest of the window**.
- **It is half of the brute-force bound.** The library's `signIn.maxFailedAttempsPerHour` never
  enters the redemption path in this provider shape and bounds nothing; the app's per-challenge
  failure cap is the only counter, and each new code is a fresh cap. The real bound on guessing
  one address is **the per-challenge cap × this budget**, so neither may be raised without
  reading the other. Phase 4 owns the cap and must repeat the product at its end.

---

## 7. Per-IP limiting — dropped deliberately, in writing

Not built, per the task's *Assumptions taken*. The module header of `signIn.ts` records it as
dropped with the reasoning rather than omitting it: a Convex action ctx carries no client IP
(only an `httpAction` does), so building one means moving this endpoint onto the HTTP router and
changing the login surface's shape; and Convex's own guidance rejects IP as the key a budget is
kept on, because real users share virtual IPs. The header also says explicitly that the
per-address budget and the deployment ceiling **are not that limit and do not stand in for it**.

---

## 8. The builder vocabulary — one deliberate deviation, named

`requestSignInCode` is a raw `action` and `deliverSignInCode` is a raw `internalAction`. Every
**mutation** in this phase goes through `gates.systemMutation`.

`gates.ts` ships three names and this module needs two audiences it does not have —
**unauthenticated public action** (there is exactly one in this backend) and **system action**
(the scheduled deliver). Both are already named as missing in `gates.ts`'s own notes and in the
task's follow-up list. **I did not add them, because the brief scopes this phase to
`signInGate.ts` and `signIn.ts` and forbids editing the committed files**, and defining the
missing builders locally in `signIn.ts` would be worse than a raw builder: a vocabulary defined
in two files is two vocabularies.

So the deviation is documented at the point of use, in a header block naming the exact
additions `gates.ts` should grow:

- `publicAction` — an alias of `action` carrying the "unauthenticated by design; allowlist it
  wherever the project pins its unauthenticated set, and make the pin match the *action* builder
  and not only query and mutation builders" comment;
- `systemAction` — an alias of `internalAction`, matching `systemMutation`.

When they land, the two builders in `signIn.ts` change name and nothing else. **Until then, "one
vocabulary" has two exceptions and they are both in this file.** Phase 5b already owns `gates.ts`
for the `invalidateSessions` action, so it is the natural place.

---

## Decisions taken inside the phase

**The code is minted in the scheduled deliver action, not in the request action.** This is a
refinement of `signInChallengeCore.generateSignInCode`'s docstring, which says "the request
action mints the code and hands it to the mutation that stores it". Two constraints meet and
only this shape satisfies both:

- the mint must run in an **action** runtime (`crypto.getRandomValues` in Convex's deterministic
  query/mutation runtime is a question a credential is the wrong place to answer, because the
  failure would be silent — the codes would still look random; `crypto.subtle.digest` is
  likewise action-side), **and**
- a code must never be passed through `ctx.scheduler`, because **scheduler arguments are
  persisted** in the `_scheduled_functions` system table, which this app neither gates nor
  prunes and whose retention it does not control. Minting in the request action and handing the
  code to a scheduled one would put a live credential in a table that outlives the ten-minute
  challenge by days.

`internalAction` *is* the action runtime, so the docstring's constraint is satisfied; only the
identity of the action changed. The whole reasoning is in `deliverSignInCode`'s docstring so it
is not re-derived.

**`signInGateVerdict` is synchronous and takes no ctx.** There is one people table and one flag,
so there is nothing to read. A copied project whose eligibility spans more rows makes it
`async (ctx, user)` — and forgetting the `await` at the one call site is a compile error, because
`Promise<SignInVerdict> !== 'ok'` does not typecheck.

**`findMemberByEmail` is imported from `registration.ts`**, per Phase 3's cross-phase note 1. No
second `users`-by-address lookup exists.

**An `ambiguous` registry pair is recorded as `inactive`, not `not-registered`.** Two rows on one
address is a broken registration invariant, and the fail-closed answer to a broken invariant is
to refuse rather than to pick one. The caller cannot tell the two apart either way; the record
files it as an eligibility refusal, which is what it is.

**`decideSignInRequest` re-normalises its own input** even though the action already did.
`normalizeEmail` is idempotent, so the second call costs nothing, and the mutation is then
correct for whoever calls it next rather than trusting a caller's discipline. `recordSignInAttempt`
does the same, and also caps.

**`deliverSignInCode` swallows rather than re-throws.** A throwing scheduled function would show
as a failed run in the dashboard, which is a second operator signal — but the `console.error`
already carries the reason and the `send-failed` row carries the fact, and swallowing keeps the
failure path identical to the one the constant boundary relies on. Reversible in one line if the
dashboard signal is wanted.

**`stampAttemptVerified` is not in this phase.** `signInAttempts.verifiedAt` is stamped on
redemption, which is Phase 4's. It belongs beside `recordSignInAttempt` in `signInGate.ts` when
Phase 4 lands — writing it now would be an unused export, and there must not end up being two
attempt-record writers.

---

## What codegen has to resolve

`convex/signInGate.ts` references no generated API at all and should typecheck as-is.

`convex/signIn.ts` carries **five `internal.*` references**, all to functions defined in the same
module, and none will resolve until `convex codegen` runs — `_generated/api.d.ts` is committed
with `fullApi = { release }`:

| Reference | Site |
|---|---|
| `internal.signIn.openSignInAttempt` | `requestSignInCode` |
| `internal.signIn.deliverSignInCode` | `requestSignInCode` (`ctx.scheduler.runAfter`) |
| `internal.signIn.recordAttempt` | `requestSignInCode` catch, `deliverSignInCode` catch |
| `internal.signIn.storeSignInChallenge` | `deliverSignInCode` |
| `internal.signIn.dropSignInChallenge` | `deliverSignInCode` catch |

They are written correctly for a post-codegen world. No workaround was invented, nothing under
`_generated/` was hand-edited, and no type was weakened to make a stale reference compile — the
`await ctx.runMutation(...)` results carry explicit annotations (`{ send: boolean }`, `number`)
so that when codegen does run, a mismatch surfaces at the call site rather than being inferred
away.

**Verification actually performed:** both files were parsed with the repo's local `esbuild`
(transpile only, no type checking) to rule out syntax errors. That is not a typecheck and proves
nothing about types. `pnpm typecheck`, `pnpm build`, the test scripts and every `convex`
command were not run, per the brief.

---

## Residual gaps

1. **The ceiling alert is a log line, not an alert.** Wiring a log-stream or
   exception-reporting rule on `[sign-in] DEPLOYMENT SEND CEILING TRIPPED` is a copier's
   provisioning step and belongs in `next-release-queue.md` (Phase 8). Until it exists, this
   control degrades to "the app is down and the reason is discoverable afterwards" — which is
   the state the spec's *alert a human* requirement exists to prevent.
2. **`_scheduled_functions` holds the address, and the erase path cannot reach it.** The
   scheduler hand-off persists `{ email }` in a Convex system table the app neither gates nor
   prunes and whose retention it does not control. This is a **fourth** location keyed on a
   person's address, alongside `signInAttempts`, `signInChallenges` and `authRateLimits` — and
   unlike those three, Phase 5b's normalised-address walk cannot delete it. It is unavoidable
   for any scheduler hand-off (the deliver action needs somewhere to send to) and it is why no
   *code* crosses that boundary. **New information for Phase 5b's erase path and for Phase 8's
   retention prose**: the erase path should say what it cannot reach as precisely as what it can.
3. **`ATTEMPT_RETENTION_MS` is declared and not yet enforced.** It is the number Phase 5b's
   prune must range on, declared beside the table's model rather than invented at the cron. Its
   docstring says in as many words that until that cron exists the retention is a promise the
   code does not keep.
4. **Nothing pins any of this.** Phase 6 is still blocked on the test-runner dependency. Every
   property above is currently held by review and by comments.

---

## Cross-phase notes

1. **Phase 4 must state its per-challenge failure cap *and* the product** — cap ×
   `MAX_SENDS_PER_ADDRESS_PER_WINDOW` (5) is the whole brute-force bound on one address, and
   `signInGate.ts` already says so from this side. Neither constant may be raised without
   reading the other.
2. **Phase 4 adds `stampAttemptVerified` to `signInGate.ts`**, beside `recordSignInAttempt`, and
   calls it from the redemption mutation. It must not grow a second attempt-record writer.
3. **Phase 4's redemption must not add an address-match comparison.** `signInGate.replaceSignInChallenge`
   writes the row keyed on the normalised address and `by_email` is the only index — so the
   structural property the security review described holds here as written.
4. **Phase 5b owns `gates.ts`** and should add `publicAction` and `systemAction` there (shapes
   in §8 above), then rename the two raw builders in `signIn.ts`.
5. **Phase 5b's prune** covers `signInChallenges` (`by_expires`), `signInAttempts` (`by_window`,
   ranged on `ATTEMPT_RETENTION_MS`) and `authRateLimits`. The retention numbers for the first
   two are in `signInGate.ts`.
6. **Phase 6's highest-value assertion is unchanged** — pin the provider list to
   credentials-only. `signInGate.ts`'s header states the four properties contingent on it, one
   of which (no ticket) is this phase's.
7. **Phase 7's login form** must not carry `noValidate` and must validate before calling
   `requestSignInCode`; `authGate.isValidEmail` is importable by the client (pure, no ctx). The
   form gets one screen for both the request and the code entry, and the request answer is
   always `null`, so the screen must advance on *return*, never on a verdict.
8. **Phase 8 documents** the env var `SIGN_IN_CODE_LOG_ENABLED` (dev only, never on production),
   the `sendCode` seam as the one file a copier edits, the per-IP drop, the ceiling-alert rule,
   and the four-not-three address-keyed locations from *Residual gaps* item 2.

---

## Questions

Each has a default, and each is reversible in a few lines.

1. **Should the send seam live in its own `convex/sendCode.ts`?** *Default (shipped): it stays
   at the top of `signIn.ts`, under a banner.* The brief scopes this phase to two files. The
   argument for moving it is that it is the ONE thing a copier must edit and `signIn.ts` is
   long; the argument against is one more module in a scaffold. ~30 lines either way.
2. **Is `SIGN_IN_REQUEST_FLOOR_MS = 1 000` the right floor?** *Default (shipped): one second.*
   It charges every real sign-in a second to hide the branch differences. Lower is cheaper and
   less safe; higher is safer and more annoying. The constant is read in one place.
3. **Should `deliverSignInCode` re-throw after recording `send-failed`,** so a broken mail seam
   also shows as a failed scheduled function in the Convex dashboard? *Default (shipped): no —
   the log line and the attempt row carry it.* One line to change.
4. **`MAX_SENDS_PER_ADDRESS_PER_WINDOW = 5` with a 60 s cooldown** (offansk uses 6 / 30 s).
   *Default (shipped): 5 / 60 s.* Both are defensible; the pairing matters more than either
   number, and Phase 4's cap multiplies against the first.
