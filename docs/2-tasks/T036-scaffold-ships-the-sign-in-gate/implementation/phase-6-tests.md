# Phase 6 — the test suite that enforces the sign-in contract

**Status:** written, uncommitted, **not run**. `pnpm test` and `pnpm typecheck` are the
task owner's to run. The scan logic behind the structural pins was exercised against the
real tree and against a deliberately broken copy in a scratch Node script. Each pin passes
on the real code and fails on its violation (see *Each pin was seen to fail*). The
`convex-test` suites have not executed.

**Dependencies:** none added. There is no `jsdom`, because nothing here renders.

**Files:**

| File | What it is |
|---|---|
| `vitest.config.ts` (new) | Separate from `vite.config.ts`, so a run never regenerates the route tree. Default environment `node`; `convex-test` inlined via `server.deps.inline`; includes `convex/**/*.test.ts` and `src/**/*.test.{ts,tsx}` |
| `package.json` | `"test": "vitest run"`, `"test:watch": "vitest"`. Scripts only |
| `convex/tsconfig.json` | `types` gains `vite/client`, for `import.meta.glob` in the harness |
| `tsconfig.app.json` | `exclude` gains `convex/**/test.*.ts`, so the two-dot support modules belong to the backend project alone, like the suites |
| `convex/test.sourceScan.ts` (new) | Node-only scan helpers: file walkers, a comment/literal masker, the masking canary, import parsing, and a restatement of Convex's codegen module rule |
| `convex/test.helpers.ts` (new) | The `convex-test` harness: module map, fake clock, `settle`, fixtures that go through the backend's own writers |
| `convex/test.probes.ts` (new) | `memberWrite` (`memberMutation`) and `adminRead` (`adminQuery`). Nothing in the backend uses either builder yet, so without these the builders' `{ ...ctx, user }` wrapper had no caller |
| `convex/signInInvariants.test.ts` (new, Node) | Structural pins 1, 2, 5, 6, 7, 8 and 9, the retention-cron pin, the masker's own tests and canary |
| `convex/gates.test.ts` (new, Node) | Structural pins 3 and 4: the gate vocabulary. This is the file T037's entries go in (`PINNED_UNAUTHENTICATED`, `PINNED_HTTP_ROUTES`) |
| `convex/otpRedeem.test.ts` (new, edge) | Redemption: the consume mutation, and `auth:signIn` as a public door |
| `convex/signIn.test.ts` (new, edge) | The request action, the scheduled deliver, and the whole chain |
| `convex/gatesBehaviour.test.ts` (new, edge) | The builders called through the probes, plus `revokeMemberAccess` |
| `convex/memberRemoval.test.ts` (new, edge) | `eraseMember` over both keys |
| `convex/crons.test.ts` (new, edge) | The challenge prune, and the `authRateLimits` prune's paging and cursor |

Not touched: every non-test source file, `task.md`, any `.env*`, every dependency entry.

---

## Layout, and the three constraints behind it

- **Two-dot support modules.** Convex's bundler and codegen skip any basename with more
  than one dot. That keeps `test.helpers.ts`, `test.probes.ts` and `test.sourceScan.ts`
  undeployed, and out of `_generated/api.d.ts`. Pin 7 applies the same rule, so adding
  them left that file correct. Vitest runs only `*.test.ts`, so they are never treated as
  suites.
- **Structural suites run in Node, behaviour suites in edge-runtime.** Every
  `convex-test` suite starts with `// @vitest-environment edge-runtime`. The two scan
  suites have no header, because they read files with `node:fs`. Paths come from
  `process.cwd()`, never `import.meta.url`. The first test in each scan suite asserts it
  found the files it is about, so a wrong root fails loudly rather than registering nothing.
  Vitest reads the environment directive **anywhere** in a test file's text
  (`content.match(/@(?:vitest|jest)-environment\s+…/)`). The Node suites' comments
  therefore never spell the directive out: a quote of it in a comment would silently
  move the suite to edge-runtime. T037 must keep this in mind when editing
  `gates.test.ts`.
- **Fixtures use the real writers where one exists.** People come from
  `registration.registerMember`, challenges from `signIn.storeSignInChallenge`, attempt
  rows from `signIn.recordAttempt`, and rate-limit rows from the library's own
  `auth:signIn`. Only rows nothing in this provider shape writes are inserted directly:
  sessions, refresh tokens, accounts and verification codes.

## The structural pins

Every pin masks comments first, so a docstring can neither satisfy nor break it. Every
failure message names what else has to change.

| # | Pin | How it reads the source |
|---|---|---|
| 1 | Credentials-only provider list | The `providers: [...]` array in `auth.ts` is exactly `['OtpRedeem']`. That entry is imported from `./otpRedeem`, where it is a `ConvexCredentials(...)` with `id: OTP_REDEEM_PROVIDER_ID`. `convexAuth(` is called once, in `auth.ts`. No module imports `@auth/core/providers/*` or any `@convex-dev/auth/providers/*` except `ConvexCredentials`, which catches `Password` too. No module names `createAccount` or `signInViaProvider`: the first is the one call that runs `createOrUpdateUser` on a credentials path, and the second re-enters sign-in through another provider. The message lists all four properties, and says the ticket becomes mandatory in the same change |
| 2 | Sign-in never inserts | The set of top-level declarations containing `.insert('users'` is exactly `registration.ts:registerMemberRow`. No runtime module names `afterUserCreatedOrUpdated`. `createOrUpdateUser` has exactly one definition, and the first statement of its body is `throw` |
| 3 | Every function through `gates.ts` | Only `gates.ts` imports a raw builder: a value import of `query`, `mutation`, `action`, `internal*`, `httpAction` or `*` from `_generated/server`, or any `*Generic` builder from `convex/server`. The test also checks it can see `gates.ts`'s own imports |
| 4 | No unauthenticated write | `gates.ts` never names `publicMutation`. The only `gates.ts` exports built on a raw public builder without calling `requireMember`/`requireAdmin` are exactly `{ publicAction: 'action', publicQuery: 'query' }`, so none is a write. The functions defined with them are exactly `signIn.requestSignInCode` and `release.getCurrentVersion`. Any other reference to either builder outside an import is a failure, which closes aliasing. Every pinned endpoint carries a written reason. Two additions: the app mounts no `http.route` of its own, and `auth.ts` exports exactly the five names `convexAuth` returns |
| 5 | One normaliser | `normalizeEmail` is defined once across `convex/` and `src/`, in `authGate.ts`. No sign-in-path module and not the form calls `.toLowerCase(`. Three paths import it from `./authGate` and call it before using the key: `registrationEmail` before the insert, `OtpRedeem.authorize` before `consumeSignInChallenge`, and `requestSignInCode` before `openSignInAttempt` |
| 6 | No code-hash index | Within the `signInChallenges` entry of `defineSchema({...})`, no `.index`, `.searchIndex` or `.vectorIndex` argument names `codeHash`. `codeHash` also appears exactly once in the schema's code: the field. `otpRedeem.test.ts` adds a runtime check of `schema.tables.signInChallenges[' indexes']()` |
| 7 | `api.d.ts` matches codegen | Restates Convex 1.41's `entryPoints` rule: entry-point extensions, recursive, skipping `_generated/`, dotfiles, `schema.*`, multi-dot names, paths with spaces, component directories, and `.ts` files without an import or export. It then requires the `import type * as` lines and the `fullApi` keys to equal codegen's output, **in codegen's order** |
| 8 | No `noValidate` | Case-insensitive `novalidate` in the comment-masked source of every `.ts`/`.tsx` under `src/` |
| 9 | No server code in the browser | Every non-`import type` reference from `src/` into `convex/` must target `_generated/api`, `authGate` or `signInChallengeCore`. `import { type X }` counts as a load, because under `verbatimModuleSyntax` it still emits `import {} from`. `authGate.ts` and `signInChallengeCore.ts` must import nothing, and `_generated/api.js` must import only `convex/server` |
| — | Retention is scheduled | `crons.ts` calls `crons.<interval\|hourly\|…>(…, internal.crons.<prune>, …)` for each of the three prunes. Phase 5b's doc asked for this |

**The masker is a left-to-right character walk.** It handles regex literals, and a quoted
string ends at a line break. Two-regex stripping silently empties files. A regex-blind walk
has a second failure, which this repo has: `authGate.ts`'s `/[:;,<>"\\]/` opens a
"string" that never closes. The canary checks that every file keeps its column-0 export
count and its length under both masks. Floors are 10 files and 60 markers for the
backend, and 10 files and 15 markers for `src/`; today's counts are 13/84 and 15/29.
Synthetic cases cover the shapes that are not in the corpus yet.

### Each pin was seen to fail

A scratch copy of `convex/` and `src/` was broken ten ways and scanned with the same
logic:

- `Resend({})` added to `providers`, with its import
- a `users` insert in `signInGate.ts`
- an `afterUserCreatedOrUpdated` hook, and a conditional before the callback's throw
- a raw `query` import and a second `publicQuery` endpoint in `release.ts`
- a `publicMutation` in `gates.ts`
- a `by_code_hash` index
- a new module missing from `api.d.ts`
- `noValidate` on the form
- a value import of `otpRedeem` into the form
- a second `normalizeEmail` in the form

Every pin flipped on its violation, and all were green on the untouched copy. This was
the scan logic run directly under Node, not a `vitest` run.

## The behaviour tests

| Suite | Test | The input that would succeed without the protection |
|---|---|---|
| `otpRedeem` | correct code → `{ userId }`, challenge gone | — |
| | same code again → `null` | the spent code |
| | clock set to exactly `expiresAt`, row still present → `null` and retired | the right code, unpruned row |
| | 4 wrong → `failedAttempts` 4; 5th destroys; right code after → `null` | the right code after the cap |
| | deactivated after the mail → `null`, still spent | the right code for a registered person |
| | challenge for an unregistered address → `null`, zero `users` rows | the right code, a mailbox proven |
| | nine refusal classes → all `null`; `users` holds registration's rows only | — |
| | `auth:signIn` otp-redeem, registered address, no challenge, six `params` shapes → the same `otp_redeem_refused`; no session, account or user | a registered address and a code |
| | `auth:signIn` with no provider → `{ tokens: null }`, **even with the live code of a real challenge**; the challenge is untouched and the app's door still redeems it; one `authRateLimits` row, keyed on the caller's string | the real code |
| | nine refusal classes through `auth:signIn` → identical `data` and `message`; nothing minted or inserted | — |
| `signIn` | registered and unregistered → both `null`; after scheduled functions, one challenge (the member's) and one mail | — |
| | `mailto:`, a path suffix, `42`, `{}` → `null`, no challenge, nothing scheduled, `invalid-address` rows | a wrong-typed argument (a narrow validator would throw) |
| | six branches (`sent`, `throttled`, `inactive`, `not-registered`, `invalid-address`, non-string) each answer `null` after **exactly** `SIGN_IN_REQUEST_FLOOR_MS` on the fake clock; the attempt record shows six different outcomes | — |
| | flag unset → no code logged, no challenge left, `sent` + `send-failed` rows | a deployment nobody configured |
| | the chain across three spellings: register → request → mail → a wrong code under a third casing spends one guess on the same row → the mailed code redeems; `sent` is stamped `verifiedAt` | — |
| `gatesBehaviour` | member passes; the handler's `ctx.db` reads and writes | — |
| | same session after `isActive: false` → `not_active`, nothing written | a still-valid token |
| | after `eraseMember` → `not_signed_in` | a still-valid token |
| | no identity → `not_signed_in` (both builders) | — |
| | `isAdmin: false` → `not_admin`; admin passes; deactivated admin → `not_active` | — |
| | `revokeMemberAccess` → flag false, sessions gone, both builders refuse | — |
| `memberRemoval` | one row of every table under both keys, for the member and a bystander. One attempt is typed `  MEMBER@EXAMPLE.TEST `. After erase, the receipt counts are exact and only the bystander's rows remain in all eight tables | — |
| `crons` | expired challenge pruned, live one kept | — |
| | 16 recovered rows → first page examines and deletes **15** (`AUTH_RATE_LIMIT_PRUNE_ROWS_PER_TRANSACTION`, asserted below the shared 256), the continuation drains the rest | — |
| | 16 rows created over an hour ago but failed a moment ago → 15 examined and 0 deleted, the continuation ends, all 16 kept | the full page of skipped rows that loops forever without the cursor |

### The one-second floor: fake timers

`useBackendClock()` fakes `setTimeout`, `clearTimeout` and `Date`, and leaves
`MessageChannel` and `setImmediate` real. `settle(promise)` pumps
`vi.runOnlyPendingTimers()` and then one real macrotask until the call settles. Only the
timers the call itself set fire, so the fake clock advances by exactly the pad. The test
can therefore assert every branch's latency as `=== SIGN_IN_REQUEST_FLOOR_MS` without a
real second per call. Scheduled functions then finish under
`t.finishAllScheduledFunctions(vi.runAllTimers)`. The mailed code is read from the
development sender's `console.info` payload, with `SIGN_IN_CODE_LOG_ENABLED` stubbed
`'true'`.

### Not tested: a successful `auth:signIn`

Minting the session signs a JWT with `JWT_PRIVATE_KEY`, which this repo lacks, so every
`auth:signIn` test is a refusal. The success path is proven at the consume mutation, where
every decision is made. `~/Developer/rsornaments/convex/emailOtpSignIn.test.ts:93-133`
generates a throwaway RS256 key in-test and sets `CONVEX_SITE_URL`. The same would run
sign-in end to end here, with no env file. It was not done because the brief said
refusal paths only.

---

## Findings

- **`task.md` → Plan → Phase 6 says `auth:signIn({ params: { code } })` with no provider
  throws. It does not.** At 0.0.94, `signIn.js:13-24` routes the call into
  `verifyCodeAndSignIn`, which returns `null`. The action then answers
  `{ tokens: null }` (`index.js`, the `signedIn` case). The test asserts what actually
  happens: `{ tokens: null }`, no `users` row, no session. The line in `task.md` needs
  correcting; the brief said not to edit `task.md`.
- **Two sentences in `docs/guides/auth.md` are stale now.** The brief scoped this phase
  to test files, so neither was edited:
  - Lines 131–133 say *"Nothing pins the list: this repo has no test runner. The first
    structural test a copied project should write asserts that the `providers` array…"*
    Suggested replacement: *"`convex/signInInvariants.test.ts` pins the list (pin 1), and
    its failure message names the changes above. A copier who registers a provider edits
    that test in the same change."*
  - Lines 88–90 say *"If the project pins its unauthenticated set in a test, the pin must
    cover action builders…"* A copy now inherits that pin. Suggested replacement: *"The
    unauthenticated set is pinned in `convex/gates.test.ts` (`PINNED_UNAUTHENTICATED`),
    action builders included; a new public endpoint is an entry there, with its
    argument."*
- **No defect found in the non-test code.** Whether the behaviour suites agree is known
  only once they run.

## If the run fails

The mechanics most likely to need adjusting, in order:

1. **`settle` / fake timers in `signIn.test.ts`.** If a branch's latency is not exactly
   the floor, or a call does not settle, the pump in `test.helpers.ts` is the place to
   look — not the action.
2. **The `test.probes:*` references.** They depend on `convex-test` resolving a two-dot
   module path from the `import.meta.glob` map.
3. **`auth:signIn`'s nested `ctx.runMutation("auth:store")`**, a string reference, under
   `convex-test`.
