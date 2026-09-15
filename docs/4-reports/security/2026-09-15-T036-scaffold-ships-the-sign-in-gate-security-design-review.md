# T036 — the scaffold ships the sign-in gate: security design review

**Type:** review
**Date:** 2026-09-15
**Agent:** review-security
**Scope:** Pre-implementation review of the T036 Plan (Phases 1–7), its Decisions log and contract-defect list, `baseline-review.md`, and `docs/specifications/sign-in-identity.md`. Library claims re-verified against the installed `@convex-dev/auth` **0.0.94**. No source was changed and nothing was run.

---

## Security Review

**Status:** Needs Attention — 5 High findings block implementation.

The Plan's *shape* is right: a pure-`ConvexCredentials` sign-in with an app-owned challenge table is the one design at 0.0.94 that satisfies *sign-in never inserts* without a sentinel row and without a sweep, and closed-by-default is the correct fail-closed posture for a scaffold. Every High below is the same class of defect: **the Plan names a control but not the mechanism that makes it true**, and in each case the mechanism that an implementer would reach for by default is the wrong one. That matters more here than in an app, because the phase docs are the only thing a copier will read.

### Findings

| Severity | Location | Issue | Consequence if exploited | Suggested fix |
|---|---|---|---|---|
| **High** | Plan Phase 3 — `convex/auth.ts` | `callbacks.createOrUpdateUser` is **unreachable** in the Plan's provider shape. It is only ever called from `upsertUserAndAccount` (`users.js:14-20`), whose four call sites are `createVerificationCode`, `verifyCodeAndSignIn`, `userOAuth` and `createAccountFromCredentials` — none of which runs when the only registered provider is `ConvexCredentials`. | The file that the scaffold presents as "the callback is the gate" gates nothing. Worse, it is a live trap: the first copier who registers `ResendOTP` (they need real mail anyway) silently turns on three dormant things at once — the callback, the library's second code-request front door (`createVerificationCode`, which inserts `users` + `authAccounts` **before** the send), and `authVerificationCodes`. That is precisely the defect T036 exists to remove, re-armed. | Do not ship a dead `createOrUpdateUser` that reads as a gate. Either (a) omit the callback and put the whole gate in `authorize`, with a header comment saying *why* the callback is absent and what registering an e-mail provider would require (the ticket, per the spec), or (b) ship it as an **unconditional throw** with that comment — a positive refusal that stays correct if a provider is ever added. (b) is the safer default for a scaffold. Either way, pin the provider list with a structural test (see *Structural recommendations*). |
| **High** | Plan Phase 2 — `convex/signIn.ts` | **Constant latency is asserted with no mechanism.** The Plan says "every refusal class returns the same value by the same path doing the same work … with the closed-model constant-latency half in force", but the branch set cannot deliver it by ordering, and the reference it is modelled on does not. `offansk/convex/signIn.ts:90-133` short-circuits every branch: `invalid-address` = 1 write; `not-registered` = 1 read + 1 write; `throttled` = 2 reads + 1 write; `sent` = 2 reads + 2 writes **plus** a `ctx.scheduler.runAfter` round-trip the refusal branches skip entirely (`:271-276`). | Under closed membership this is the one fact the endpoint exists to protect. An attacker times `requestSignInCode` per address and reads off *registered & active & under budget* — the membership roll of a closed app, for free, unauthenticated. The task's own contract-defect #2 (the `throttled` stopwatch probe) is correct and the Plan does not defeat it; the success-vs-refusal gap is the larger of the two. | Pick a mechanism and write the reason in the code. Three options, in order of preference: **(a) pad to a fixed deadline** in the request action (measure at entry, sleep the remainder before returning) — no new storage, no new personal data; verify `setTimeout` is available in the Convex action runtime before committing. **(b) Always write the challenge row and always `scheduler.runAfter`**, moving the send/no-send decision into the scheduled action — genuinely equal work, but it turns `signInChallenges` into a stranger-growable table holding addresses nobody registered, i.e. new personal data with its own retention (name that trade before choosing it). **(c) Drop the claim** and document the residual leak. What must not ship is the current text: a copied document asserting a property the code does not have is worse than no document, because the next reader stops checking. |
| **High** | Plan Phase 3 — `convex/otpRedeem.ts` | **Redemption is not atomic by default.** `ConvexCredentials.authorize` receives `GenericActionCtxWithAuthConfig` (`ConvexCredentials.d.ts:52`) — an **action** context. It cannot open a transaction, so the natural shape (`runQuery` the challenge → compare → `runMutation` to delete and count) spans two or three transactions. The library was doing all of this in one mutation for offansk (`verifyCodeAndSignIn.js:65-86`: hash → look up → `ctx.db.delete` → expiry, in one `auth:store` call); dropping the e-mail provider drops that atomicity with it. | Two named guarantees fail together. **Single use:** concurrent redemptions of one code each pass, each mint a session. **The failed-attempt cap:** N parallel guesses all read the counter at its pre-attempt value, so the cap bounds nothing under parallelism. That makes the cap load-bearing rather than defence-in-depth: with an 8-digit code (10⁸) and 6 sends/hour per address, a sustained parallel attack on one known member's address reaches ~50 % in days. Only an atomic counter closes it. | One `internalMutation` does read + compare + increment + delete, and `authorize` calls it exactly once and branches only on its return. Convex mutations are serializable, so both properties come free once the work is inside one. Stronger still: **cap the attempts on the challenge row and delete the row when the cap trips** — single-use and the cap then have the same enforcement point, and neither can be raced. |
| **High** | Plan Phase 2 / Decisions log — the `sendCode` seam | **The dev default that logs the code to the Convex log has no named gate.** The Decisions log says "a typed `sendCode` contract with a dev default that logs the code"; no phase says what makes it dev-only. There is no built-in dev/prod discriminator inside a Convex function, so every implicit gate an implementer would reach for fails **open**: `process.env.NODE_ENV !== "production"` is `undefined !== "production"` → `true` on prod; a deployment-name or `CONVEX_SITE_URL` substring allowlist is the fail-open shape code-craft names explicitly; and this repo already records that the client-side `import.meta.env.DEV` discriminator is unreliable in a consumed dist (`src/providers/convexClient.ts:27-29`). | A copier who forgets to wire Resend ships a production app that writes a live sign-in code for a named member into the Convex log on every request. Anyone who can read production logs — a contractor with dashboard access, a log stream forwarded to a third party, a retained log export — signs in as any member. Account takeover, no exploit skill required, and it is the *default* path for the forgetful copier. | Gate on a **positive env allow-signal that cannot exist in the protected environment**, matching the house pattern already in use (`kons-ev/convex/auth.ts:8`, `offansk/convex/auth.ts:64`): the dev logger is selected only when `<FLAG> === "true"`, and with the flag absent `sendCode` **throws**. The throw lands as a `send-failed` attempt row behind the constant boundary, so the endpoint stays information-free and no code is ever logged. Do not give the seam an optional signature invoked with `?.` — an absent function silently succeeding is the same defect in a different costume. |
| **High** | Plan Phase 4 — `convex/gates.ts` | **The gate builders' contract is unstated**, and the obvious implementation is fail-open. `memberMutation` keyed on `getAuthUserId(ctx) !== null` never reads `users`, and nothing downstream re-reads it either: the JWT lives 1 h (`tokens.js:4`), the session 30 d (`sessions.js:4`), and `refreshSessionImpl` (`mutations/refreshSession.js:8-60`) mints fresh tokens from the **session row alone** — it never consults `users`. | Deactivating a member (`isActive = false`) has **no effect at all**: their session keeps refreshing indefinitely and every gate keeps passing. Erasing a member leaves their JWT valid for up to an hour, during which they can still write rows referencing a `users` row that no longer exists. Revocation is the control that has to work on the worst day. | The gate builders load the `users` row on every call and require it to **exist** and to satisfy `isActive === true` — a present, positive allow-signal, never `!== false`. Make `isActive` a **required** `v.boolean()` in the schema (Phase 1) so the compiler forces every inserter to decide it, rather than `v.optional`, where absent silently means allowed. Deactivation should additionally call the library's exported `invalidateSessions`. `beforeSessionCreation` is **not** the answer here (see *Answers to the brief*, item 2). |
| **Medium** | Plan Phase 4 — the erase path | **The erase path does not reach everything keyed on a person.** The Plan walks `users` and "every library row keyed on it" — correct for `authSessions`, `authRefreshTokens`, `authAccounts`. But three tables hold the person's typed e-mail address keyed on the **address string**, not on `users._id`: `signInAttempts`, `signInChallenges` and `authRateLimits` (`identifier`, `types.js:110-117`). A `users._id` join cannot see any of them. | An erasure request leaves the person's address in `signInAttempts` for the full 30-day retention, plus whatever is live in the other two. Incomplete erasure of personal data under a path the scaffold advertises as "erasure is one path". The task doc anticipated this join problem but scoped it to "if a separate registry lands" — the address-keyed tables are the ones that actually break it. | The erase path takes **both** keys: the `users._id` walk **and** a normalised-address walk over `signInAttempts` / `signInChallenges` / `authRateLimits`, using the one shared normaliser from `authGate.ts`. ~15 lines, three index scans. State in the function header that the person has two keys and why. |
| **Medium** | Plan Phase 2 — the deployment ceiling | "Deployment-wide ceiling" is unqualified. The spec says a ceiling **on sends per window** (which only registered addresses can consume, so a stranger cannot reach it) and requires that tripping it **alerts a human**. The Plan carries neither qualifier. | A ceiling counting *requests* is an unauthenticated global sign-in lockout: any stranger runs a loop against a public action and nobody can sign in until the window rolls. The spec calls this lever a self-DoS for a reason. A ceiling that refuses quietly also means nobody learns the app is down until a member complains. | Pin it to **sends**, in the constant's name and its comment, and make tripping it emit an alert rather than a silent refusal. Note the interaction with the constant-latency fix: option (b) above (always write, always schedule) makes a request-counting ceiling far more tempting — counting sends keeps it attacker-proof under either option. |
| **Medium** | Plan Phases 3/4/6 — missing files | **No phase creates `convex/auth.config.ts` or `convex/http.ts`**, and no phase states the env contract (`JWT_PRIVATE_KEY`, `JWKS`, `CONVEX_SITE_URL`, `SITE_URL`). Without the HTTP routes the deployment serves no OIDC discovery document and no JWKS (`index.js:114-142`, `requireEnv("JWKS")`), so no token validates and nobody can sign in. Separately, the **per-IP limit the task Scope explicitly requires** is silently absent from the Plan — and `http.ts` is the only place it could live, since an action ctx carries no client IP. | Fails closed (everything denies), so not a vulnerability — but it is the gap the copier improvises across, and unguided improvisation at the auth boundary is the exact failure mode T036 exists to end. The dropped per-IP limit is a scoped requirement leaving without a decision. | Add both files to a phase, with the env names and the `@convex-dev/auth` key-generation step documented in Phase 7. Either implement the per-IP ceiling in `http.ts` or record in the Plan that it is deliberately dropped and why (the spec's own position — IP is a coarse backstop, never the key the budget is kept on — supports dropping it; what it does not support is dropping it silently). |

**Deferred to `~/Developer/security-optimizations.md`:** 5 entries added — see file.

---

## Answers to the brief

### 1. The enumeration guarantee — is constant shape *and* constant latency deliverable?

**Constant shape: yes, and cheaply.** One `internalMutation` returns `{ send: boolean }` with no reason attached, the action returns `null` on every path, and everything thrown behind the boundary becomes a `send-failed` row. That is the offansk shape and it works. Two conditions the Plan should pin: the action's **argument validator must not be able to refuse** where the handler would not (a missing or wrong-typed arg produces a validation error, which is a distinguishable response — offansk handles this by typing optional args `v.optional` deliberately, `signIn.ts:240-244`), and a throw escaping the boundary must be impossible, not merely unlikely.

**Constant latency: not deliverable across the branch set as the Plan orders them.** Walking the seven branches by the work each does:

| Branch | Work on the request path |
|---|---|
| malformed address | normalise + shape check, 1 attempt write |
| unregistered | + 1 indexed `users` read |
| inactive | + 1 `users` read, + the verdict check |
| over per-address budget | + `users` read, + a `signInAttempts` count over the window |
| inside cooldown | + `users` read, + a `signInAttempts` read for the last `sent` |
| over deployment ceiling | + `users` read, + a window-wide count |
| **sent** | all of the above **+ code generation + hash + challenge insert + a `scheduler.runAfter` round-trip** |
| send failure | not on the request path at all (it happens in the scheduled action) — correctly invisible |

Each refusal does strictly less work than the one below it, and the success branch does strictly more than all of them. `send-failed` is the only one that is genuinely free, because the scheduler hand-off already returned.

**The task doc's reasoning on the `throttled` short-circuit is correct** — `throttled → return` against `not throttled → write + schedule` is the same response and measurably different work — and the Plan does **not** defeat it; it only restates the requirement. The success-vs-refusal gap is the bigger one and is also undefeated: the attacker calibrates by putting a known-registered address into cooldown and timing the difference. Fix options are in the High finding above. Whichever is chosen, say in the code which one and why — this is the single most misread property in the whole contract.

### 2. Fail-closed

**Where it holds.** Closed membership with nothing configured is genuinely fail-closed: no registered users → `resolveIdentity` finds nothing → refuse; no `JWT_PRIVATE_KEY` → `requireEnv` throws at token generation; no `auth.config.ts` → `ctx.auth.getUserIdentity()` is always null → every gate denies. Nothing is granted by the absence of a signal on these paths.

**Where it does not.** Two gates in the Plan are keyed on something other than a present positive signal, both above as High findings: the gate builders (`getAuthUserId() !== null` grants without ever reading `users`; `isActive !== false` grants when the field is absent), and the `sendCode` dev default (no named allow-signal at all).

**Does an unimplemented or throwing `sendCode` fail open?** Not for *access* — a throw means no code is delivered, so nobody signs in, and the attempt row lands as `send-failed` behind the constant boundary. Two adjacent shapes do fail open, and both are one keystroke away:

- A **default implementation that logs the code** — the unimplemented seam then does not fail at all; it succeeds and discloses the secret. This is the whole of finding 4.
- An **optional seam invoked with `?.`** — `await config.sendCode?.(…)` on an absent function is a silent success. Type `sendCode` as required and let the absence be a compile error, or make the shipped default throw.

One thing worth pinning while you are here: the `sent` attempt row is written *before* the send (offansk `signIn.ts:130`), so a throwing seam consumes the per-address budget for a mail that never went. That is the right direction (it throttles rather than opens), but it means a broken mail seam locks a member out for the budget window rather than degrading. Say so beside the constant.

**`beforeSessionCreation` — the one library callback that actually runs here.** It is called from `createSession` (`sessions.js:41`), which the credentials path does reach. That makes it the mirror image of finding 1: the callback the Plan names never runs, and the one it does not name always does. It should still **not** be used — it adds nothing that `authorize` has not already checked, it does not run on refresh (which reuses the session), and a second refusal point that duplicates the first is the hazard of a redundant check reading as load-bearing. Record why it is unused; do not wire it.

### 3. The app now owns the challenge — the cryptographic surface

**Entropy and length.** ≥8 digits is ~26.6 bits and is adequate *only in combination with* single-use, a short expiry and a working per-address cap. Since the cap is the control that fails under finding 3, entropy is currently carrying more weight than the Plan assumes. Require `crypto.getRandomValues` explicitly (never `Math.random()`), and use rejection sampling rather than `byte % 10` (see the deferred entries).

**The hash choice.** SHA-256 of an 8-digit code is offline-invertible in microseconds — 10⁸ candidates. Hashing here buys **log and backup hygiene**, nothing more: it does not protect the code from anyone who can read the row. Two consequences to write into the code: no query reachable by a member or the public may ever return a `signInChallenges` row (the hash is equivalent to the code), and a reader must not conclude from "hashed" that the code is safe at rest. Expiry and single-use are what actually bound it.

**Constant-time comparison.** Correct to include, but it is **not** the guarantee and should not be commented as though it were. You compare hashes, not codes — grinding a timing difference on a hash comparison requires a partial preimage, which is strictly harder than guessing the code directly, and a Convex round trip swamps the signal anyway. Keep it (it is three lines), label it defence-in-depth.

**Single use and the concurrency race.** This is the sharpest item in the whole review and it is finding 3 above. The library was giving offansk atomicity for free — `verifyCodeAndSignIn.js:65-86` hashes, looks up, `ctx.db.delete`s and only then checks expiry and provider, all inside one `auth:store` mutation. `ConvexCredentials.authorize` runs in an **action** ctx, so the Plan gets none of that. A `runQuery`-then-`runMutation` shape loses both single-use and the cap. Everything — read, compare, increment, delete — goes in one `internalMutation`, called once.

**Expiry must be checked, not merely pruned.** If the only enforcement is the cron, an expired-but-unpruned challenge still redeems. Check `expiresAt` inside the same consume mutation.

**Can failure counting be bypassed by varying the identifier?** The library's own limiter can — `verifyCodeAndSignIn.js:23,33-35` guard both the check and the record on `if (identifier !== undefined)`, so a guess naming no address is never counted. The Plan's shape does not inherit that hole, because the challenge lookup key *is* the address: no address means no row to compare against. **One variant is live, though**, and it is easy to write by accident: if the counter is keyed on the raw `params.email` while the challenge is looked up on the normalised one, an attacker gets a fresh counter per casing/whitespace variant while hitting the same challenge row. Keep the counter **on the challenge row itself** — then it cannot be keyed on anything but the value the lookup used, and the shared normaliser from `authGate.ts` is enforced structurally rather than by discipline.

### 3b. The bare `?code=` redemption path — structural, not a check (coordinator's addition)

The six checks `verifyCodeAndSignIn` performed for offansk, and where each lands in the Plan's shape:

| Library check | In the Plan's shape |
|---|---|
| 1. per-identifier failed-attempt cap | **app owns it** — and it is the one that fails under the action-ctx race (finding 3) |
| 2. hash → look up → **delete in the same transaction** | **app owns it** — must be one mutation, per finding 3 |
| 3. expiry | **app owns it** — check it in the consume mutation, do not lean on the prune |
| 4. code issued by *that* provider | **drops out** — there is one provider |
| 5. `Email.authorize` — throws unless the redemption **names an address matching the account** (`Email.js:37-45`) | **structural, not a check** — see below |
| 6. session mint | still the library's (`mutations/signIn.js`) |

**Check 5 is structural in the Plan's shape, and an explicit comparison would be a tautology.** The challenge is fetched **by** the normalised address. A redemption naming no address has no lookup key and finds nothing; one naming the wrong address finds either no row or a different row whose stored hash will not match. Comparing `params.email` to `challenge.email` after fetching the row *by* `challenge.email` compares a value to itself. Do not add it — a redundant check that reads as load-bearing is exactly the hazard, and the next reader who has to decide whether it can be removed will assume it can't.

**State the structural property precisely, because it is narrower than it looks.** What closes the *library's* bare-`?code=` path — `auth:signIn({ params: { code } })` with no `provider`, which routes straight into `verifyCodeAndSignIn` (`signIn.js:13-24`) no matter what the app does — is **not** an address check at all. It is that `authVerificationCodes` is **always empty**: at 0.0.94 that table is written only by `createVerificationCode` (needs an e-mail/phone provider), `userOAuth` (needs OAuth) and `createAccountFromCredentials` (only if the app calls `createAccount`). None is reachable here. The path is closed by the table being empty, and it re-opens the moment a provider is registered — at which point `Email.authorize`'s address match becomes the thing holding it, and the spec's ticket becomes mandatory.

**Does the structural property survive the two cases from item 3?** Yes, with one condition each. *Concurrent redemption:* the address-keying is unaffected by the race — what the race breaks is single-use and the cap, not the address binding. *Identifier variation:* it survives **iff** one normaliser serves both the write and the read, which is Phase 1's `authGate.ts` and must be asserted by a test, not by convention.

**Phase 3's new requirement should therefore be reworded.** Requiring "the address match explicitly, with a comment saying what it closes" would ship a tautological line whose comment claims a guarantee it does not provide. What the comment should say instead, beside the challenge lookup: *the address is the lookup key, so a redemption that does not name it finds nothing — this is what closes the bare-code path, and it is structural. The library's own `?code=` route stays closed only while no e-mail, phone or OAuth provider is registered.* Pin that second sentence with a test (below).

### 4. What the login surface can grow, and its retention

Verified against `types.js:26-118` (the full `authTables` set at 0.0.94) and every write site in `dist/`.

| Table | Stranger-growable in the Plan's shape? | Evidence |
|---|---|---|
| `signInChallenges` (app) | under option (b) for constant latency, **yes**; otherwise only registered addresses | app-owned |
| `signInAttempts` (app) | **yes** — every request writes one | app-owned |
| `authRateLimits` | **yes** | `signIn.js:13-24` routes `params.code` + no `provider` into `verifyCodeAndSignIn`; `identifier = args.params.email ?? args.params.phone` (`:22`) is caller-chosen; a code that does not verify reaches `recordFailedSignIn`, which inserts (`rateLimit.js:19`). One row per invented string. |
| `authVerifiers` | **no** | inserted only by `verifierImpl` (`mutations/verifier.js:3`), reached only from `handleOAuthProvider` (`signIn.js:136`, requires a registered `oauth`/`oidc` provider) and the `/api/auth/signin/` route, which `index.js:144` registers only `if (hasOAuth)`. |
| `authVerificationCodes` | **no** | written only by `createVerificationCode.js:50`, `userOAuth.js:36`, `createAccountFromCredentials.js` — all unreachable here. |
| `users`, `authAccounts` | **no** | no insert path exists in this shape at all. |
| `authSessions`, `authRefreshTokens` | no — one per successful sign-in by a registered member | but neither is pruned; see the deferred entries. |

**So the Plan's list is complete** — `signInChallenges`, `signInAttempts`, `authRateLimits` is exactly the stranger-growable set, and omitting `authVerifiers` and `authVerificationCodes` is **correct at 0.0.94**. Two things must be written down rather than left as a silent conclusion:

1. The omission is **contingent on the provider list**, not on the library. Record the reason next to the prune ("nothing to sweep here is an enumerated claim") and pin it with the test below.
2. `authSessions` and `authRefreshTokens` have no prune and die only with the session. That is bounded per member, not stranger-growable — but the spec demands the claim be enumerated rather than assumed, so name them in the same comment with that reasoning.

**One correction to the contract, alongside the three already logged.** The spec's structural-test framing — "a *registered* address posted straight at the library's `store` mutation" — describes something a browser cannot do at 0.0.94: `store` is `internalMutationGeneric` (`index.js:300`), not public. The test is still worth writing (it runs fine under `convex-test`, which can call internal functions) and still proves the callback refuses, but the sentence around it overstates the public attack surface. The public front doors are exactly `auth:signIn`, `auth:signOut`, `auth:isAuthenticated`, plus the two `.well-known` HTTP routes. Fold this into the Phase 7 spec amendment as defect #4.

### 5. Personal data

**Retention is named for all three app-side/library tables** in Phase 4 ("each with its retention stated beside the table"), which is the right discipline. Two gaps:

- **The erase path misses the address-keyed tables** — the Medium finding above. `users._id` cannot reach `signInAttempts`, `signInChallenges` or `authRateLimits`, all three of which hold the person's address.
- **Reads are admin-gated vacuously.** No phase ships a read function for `signInAttempts`, so nothing over-shares today. Make that explicit rather than accidental: if a read is ever added it goes through `adminQuery`, and no query anywhere may return a `signInChallenges` row (the stored hash is equivalent to the code — see item 3).

The length cap on the stored identifier is right and should stay; note that it applies only to the app's own tables — the library's `authRateLimits.identifier` is attacker-chosen and uncapped (deferred entry).

### 6. The dev-mode `sendCode` default

See the High finding. In short: **yes, it can reach a deployment where it should not, and nothing in the Plan currently stops it.** There is no built-in dev/prod discriminator inside a Convex function, so every implicit gate an implementer reaches for — `NODE_ENV`, a deployment-name or URL-substring allowlist, an `isDev` helper — is fail-open in exactly the way code-craft § *Auth and access checks fail closed* describes. The positive signal must be an env flag compared to a literal (`=== "true"`) whose absence selects a **throwing** sender, matching `kons-ev/convex/auth.ts:8` and `offansk/convex/auth.ts:64`. The refusal then lands as `send-failed` behind the constant boundary, so the gate costs the enumeration guarantee nothing.

---

## Structural recommendations

- **One test pins the provider list to credentials-only.** Four separate properties of this design are contingent on "no e-mail, phone or OAuth provider is registered": `authVerificationCodes` and `authVerifiers` are unwritable, the library's bare-`?code=` route is inert, `createOrUpdateUser` never runs, and the spec's ticket is unnecessary. A copier who adds `ResendOTP` flips all four silently. A single structural assertion over `convex/auth.ts` — *the `providers` array contains only credentials providers* — converts that from a silent regression into a failing test with a message naming what else must change. This is the highest-value test in Phase 5.
- **Give each named control a mechanism line in its phase doc.** Every High above is the same shape: the Plan names the control (constant latency, single-use, the failure cap, dev-only logging, the gate builders) and leaves the mechanism to the implementer, who will pick the natural one — which in four of the five cases is the wrong one. The phase docs are the scaffold's real deliverable; a control named without its mechanism is how five projects reached three wrong shapes the first time.
- **Phase 5 is the only thing that makes any of this enforced, and it is the only phase that is blocked.** Phases 1–4, 6 and 7 can all ship while Phase 5 waits on a test-runner dependency approval. If they do, the scaffold ships a documented contract with nothing pinning it — the exact artefact the task's own *Why* section says failed. Either get the dependency approval before Phase 1 starts, or make Phase 5 a hard gate on committing Phases 1–4. The task doc already reaches this conclusion ("this phase is what makes the contract enforced rather than documented"); the phase ordering does not yet reflect it.
- **Two keys, one person.** `signInChallenges`, `signInAttempts` and `authRateLimits` are keyed on the address string while everything else is keyed on `users._id`. That is correct — a challenge must not be keyed on an identity that may not exist — but it means the erase path, the retention story and any future "everything about this person" query all need **both** keys. Say so once, in the erase path's header, rather than rediscovering it per table.

---

## Clarifying questions

None blocking. Two decisions belong to the task owner rather than to this review, and both are named in the findings above:

1. **Which constant-latency mechanism** — padding, always-write-and-schedule, or an explicit documented drop. Option (b) creates stranger-growable personal data; that trade should be ratified, not inherited. *Default if nobody decides: (a) padding, since it adds no personal data.*
2. **Whether the per-IP limit the Scope requires is implemented or deliberately dropped.** The spec's own position supports dropping it; the Scope asks for it. *Default: record the drop with the spec's reasoning rather than build it.*

---

## References

- `docs/2-tasks/T036-scaffold-ships-the-sign-in-gate/task.md` — the Plan, Decisions log, contract defects
- `docs/2-tasks/T036-scaffold-ships-the-sign-in-gate/baseline-review.md` — the 0.0.94 verification this review builds on
- `docs/specifications/sign-in-identity.md` — the contract; a fourth defect is recorded in item 4 above
- `docs/guides/read-by-all/code-craft.md` → *Auth and access checks fail closed*, *A login field writes a challenge, never an identity*, *No silent defaults for absent values*
- Installed `@convex-dev/auth` 0.0.94: `dist/providers/ConvexCredentials.d.ts:52`; `dist/providers/Email.js:37-45`; `dist/server/implementation/index.js:144`, `:253`, `:300`; `dist/server/implementation/signIn.js:13-24`, `:102-115`, `:136`; `dist/server/implementation/users.js:2-20`; `dist/server/implementation/sessions.js:4`, `:19-47`; `dist/server/implementation/tokens.js:4`; `dist/server/implementation/rateLimit.js:9-24`; `dist/server/implementation/mutations/verifyCodeAndSignIn.js:22-35`, `:65-86`; `dist/server/implementation/mutations/verifier.js:3`; `dist/server/implementation/mutations/refreshSession.js:8-60`; `dist/server/implementation/types.js:26-118`
- Reference implementations: `~/Developer/offansk/convex/signIn.ts:90-133`, `:240-291`; `~/Developer/offansk/convex/auth.ts:64`; `~/Developer/kons-ev/convex/auth.ts:8`
- `~/Developer/security-optimizations.md` — 5 deferred entries from this review
