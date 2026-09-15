# T036 — baseline review

Current-state inventory only. No plan, no recommendations. Paths relative to
`~/Developer/my-shell` unless prefixed with another repo.

---

## 1. What the scaffold has today

### `convex/` — 7 files, 2 of them source

| Path | Declares |
|---|---|
| `convex/schema.ts:4-19` | `defineSchema({ releaseMeta })` — one table, `version: v.string()`, `commit: v.optional(v.string())`. No indexes. No `...authTables`. |
| `convex/release.ts:25-32` | `getCurrentVersion` — public `query`, unauthenticated by design (docstring `:17-24`). |
| `convex/release.ts:35-46` | `setCurrentVersion` — `internalMutation`, CLI/deploy-key only. |
| `convex/_generated/api.d.ts:19-21` | `fullApi` = `{ release }` — the only module in the API surface. |
| `convex/_generated/{api.js,dataModel.d.ts,server.d.ts,server.js}` | Stock codegen. `dataModel.d.ts:18` imports `../schema.js`, so `TableNames` = `"releaseMeta"` only. |

All 7 are tracked (`git ls-files convex`). The whole directory arrived in one
commit, `4537081 feat: the scaffold ships the version footer and its release record`;
`git log --diff-filter=D -- 'convex/*'` is empty — **no `auth.ts` has ever existed here.**

**Absent from `convex/`:** `auth.ts` · `auth.config.ts` · `http.ts` · `crons.ts` ·
any provider module (`ResendOTP.ts` / credentials / OAuth) · any `signIn.ts` /
`signInGate.ts` · any sweep or prune · any test file · `convex.json` ·
`convex/tsconfig.json`.

### `src/auth/` — 2 files, both client-side, both types-and-wiring only

- `src/auth/seam.ts:5-9` — `interface AuthProviderProps { client: ConvexReactClient; children: ReactNode }`.
- `src/auth/seam.ts:19` — `export type AuthProvider = ComponentType<AuthProviderProps>`.
- `src/auth/convex-auth.tsx:21-23` — `ConvexAuthDefaultProvider({ client, children })` returns
  `<ConvexAuthProvider client={client}>{children}</ConvexAuthProvider>`. `:1` is the repo's only
  `@convex-dev/auth` import (`@convex-dev/auth/react`); `:8-10` states that invariant.

Nothing in `src/auth/` touches a backend function, a session, a user row, or a form.

### `src/providers/`

- `src/providers/AppProviders.tsx:41-65` — `ThemeProvider` → optional `I18nProvider` → (`Auth` ? `<Auth client>` : `<ConvexProvider>`). `authProvider` is optional (`:20`).
- `src/providers/ConvexClientProvider.tsx:18-21` — plain no-auth Convex provider.
- `src/providers/convexClient.ts:10-35` — `createConvexClient()`; throws on absent/empty `VITE_CONVEX_URL` (`:13-18`) and on a trailing slash (`:19-24`); `unsavedChangesWarning: false` (`:33-35`).
- `src/providers/index.ts:12-20` — re-exports the three providers + the seam **types**; `:8-10` states the default provider is deliberately not exported here.

### `src/routes/**` — no auth surface at all

- `src/routes/__root.tsx:5-19` — root route = `<ThemeProvider><Outlet/>` + dev devtools. **No `AppProviders`, no Convex, no auth.**
- `src/routes/index.tsx:4-6,13` — `/` renders `ThemeSmokeTest`, a `useTheme()` control panel.
- `src/main.tsx:19-48` — boots `RouterProvider` directly with a `defaultNotFoundComponent`. **`AppProviders` is never mounted in the harness**, so no Convex client is ever created here.

**Absent:** any `/login` route, any sign-in form, any `useAuthActions()` call, any
`<Authenticated>` / `<Unauthenticated>` usage. `grep -rn "useAuthActions\|signIn(" src/` → no hits.

### Dependencies (`package.json:23-36`)

```
"@auth/core": "0.41.1"          (exact pin, :24)
"@convex-dev/auth": "0.0.94"    (exact pin, :25)
"convex": "^1.41.0"             (:28)
```

Both auth pins are exact and deliberate — `docs/2-tasks/T035-scaffold-drift/task.md:90-91`
records that `@convex-dev/auth` is version-coupled to `@auth/core` and widening was out of
that task's scope. No `resend`, no `@convex-dev/resend`, no rate-limit component, no test runner.

### Env / deployment expectations

- **No `.env`, `.env.local`, `.env.example` or any `.env*` file exists** (`ls .env*` → no matches). `.gitignore:5-7` ignores `.env` / `.env.*` with an `!.env.example` exception that matches nothing.
- **No `convex/auth.config.ts`.** The library's own env requirements, from the installed source: `JWT_PRIVATE_KEY` (`dist/server/implementation/tokens.js:7`), `JWKS` (`dist/server/implementation/index.js:135`), `CONVEX_SITE_URL` (`tokens.js:28`, `index.js:119-121`), `SITE_URL` (`dist/server/implementation/redirects.js:38`). Optional: `CUSTOM_AUTH_SITE_URL`, `AUTH_SESSION_INACTIVE_DURATION_MS`, `AUTH_SESSION_TOTAL_DURATION_MS`, `AUTH_LOG_LEVEL`, `AUTH_LOG_SECRETS`.
- The only env var the scaffold's own code reads is `VITE_CONVEX_URL` (`src/providers/convexClient.ts:11`).

### `docs/guides/auth.md` (123 lines)

- `:3-13` — frames the module as seam + default + BYO, and states the default "lives behind the sub-path **`my-shell/auth/convex`** so `@convex-dev/auth` stays an *optional* peer", with `import … from 'my-shell/auth/convex'` / `'my-shell/providers'` examples. Both claims are already false today: there is no `my-shell` package (concept → *Distribution — there isn't one*), and `@convex-dev/auth` is a plain `dependencies` entry (`package.json:25`).
- `:28-29` — "It ships **no UI** — no sign-in form, no account menu."
- `:64-67` — the default "needs the Convex side of Convex Auth configured in your `convex/` backend … the seam covers only the React client wiring."
- `:69-96` — points at `docs/specifications/sign-in-identity.md`, names both axes (membership model, mechanism), and summarises the request-time-insert defect (`:75-79`) and the OAuth linking default (`:81-87`).
- `:98-100` — **"The scaffold ships the client seam only. `convex/auth.ts`, the retention crons, and — on the one-time-code path — the request action and the challenge table are written per project, from the specification."**

### What `docs/concept.md` says about auth

- `:57` (module table) — "**auth** — the auth seam + Convex-auth default" listed under the *shell* column.
- `:97-98` — "**auth** — a pluggable auth **seam** (a TypeScript contract) plus the Convex Auth default implementation, in `src/auth/`. Same deal: copied source, not a dependency."
- `:141-142` — auth is the canonical example of the "seam + default + bring-your-own" flavour.
- `:216-219` — "**Auth is project-owned:** the `auth` source ships the **Convex Auth (`@convex-dev/auth`) default** behind the seam; a project needing Better Auth … implements the seam itself."

No mention anywhere in `concept.md` of a backend contract, a `users` table, a gate, or a sweep.

### Other places auth is described

- `README.md:15`, `:40`, `:46` — seam description + `ConvexAuthDefaultProvider` usage.
- `docs/guides/providers.md:47,56,86-88` — same stale `my-shell/auth/convex` / `my-shell/providers` import paths; `:82-89` re-exports the seam types.
- `docs/guides/new-projects.md:33-46` — a *Sign-in* section instructing the copier to wire it from the spec, with both decisions restated; `:48-` a dev-only `beforeunload` workaround for `@convex-dev/auth`.
- `docs/specifications/README.md:9` — the spec's index row, `approved-pending`.
- `.claude/skills/react-framework/SKILL.md:33-53` — the non-negotiable, which names this repo's spec path as the authority.

---

## 2. Installed `@convex-dev/auth` — verified at 0.0.94

`node_modules/@convex-dev/auth/package.json` → **0.0.94**. `node_modules/@auth/core` → **0.41.1**.
`node_modules/convex` → **1.41.0**. Lockfile resolution: `pnpm-lock.yaml:16`
`0.0.94(@auth/core@0.41.1)(convex@1.41.0(react@19.2.7))(react@19.2.7)`.
**No drift from the spec's stated 0.0.94 / 0.41.1.** Peer ranges (`package.json`):
`@auth/core ^0.41.1`, `convex ^1.17.0`, `react ^18.2.0 || ^19.0.0-0`.

Paths below are relative to `node_modules/@convex-dev/auth/`.

### *Request without a library write* — every assertion re-verified

| Spec claim | Installed evidence | Holds |
|---|---|---|
| `createVerificationCodeImpl` calls `upsertUserAndAccount` unconditionally **before** `generateUniqueVerificationCode` | `dist/server/implementation/mutations/createVerificationCode.js:26` then `:31` | yes |
| The code row is keyed on `accountId` | `createVerificationCode.js:50-57` (`insert("authVerificationCodes", { accountId, … })`) | yes |
| `createOrUpdateUser` must return `Id<"users">` — no null, no sentinel | `dist/server/types.d.ts:146` … `:179` `=> Promise<GenericId<"users">>` | yes |
| `createOrUpdateAccount` re-points `authAccounts.userId` to whatever the callback returns | `dist/server/implementation/users.js:117-120` (`if ("existingAccount" in account && account.existingAccount.userId !== userId) patch`), with the comment at `:115-116` naming custom `createOrUpdateUser` as the reason | yes |
| `ConvexCredentials` → `handleCredentials` → `callSignIn` reaches `authSessions` without touching `users` / `authAccounts` / `authVerificationCodes` | `dist/providers/ConvexCredentials.d.ts:44-55`; `dist/server/implementation/signIn.js:102-115`; `dist/server/implementation/mutations/signIn.js:9-15` (session + tokens only). Note `signInArgs.userId: v.id("users")` at `mutations/signIn.js:5` — an existing row is still required, it is just not written here | yes |
| `dist/react/index.js` exports only `useAuthActions`, `useConvexAuth`, `useAuthToken`, `ConvexAuthProvider`; `setToken` is not exported | `dist/react/index.js:12,25,43,89`; `setToken` is a `useCallback` local to `dist/react/client.js:30` | yes |
| `authRateLimits` is inserted by `recordFailedSignIn` and deleted only by `resetSignInRateLimit` | `dist/server/implementation/rateLimit.js:19` (insert) / `:26-34` (delete) | yes |
| `signIn.js:13` routes any call with `params.code` and no provider into `verifyCodeAndSignIn`; `identifier = args.params.email ?? args.params.phone` is caller-chosen | `dist/server/implementation/signIn.js:13-24`; `dist/server/implementation/mutations/verifyCodeAndSignIn.js:22`, failure → `recordFailedSignIn` at `:34` | yes |
| `authVerifiers` inserted at `signIn.js:138` → `mutations/verifier.js:3`, deleted at `userOAuth.js:28` | all three lines verified verbatim | yes |
| The library's failed-attempt limiter counts only failures naming an e-mail, on the return path | `verifyCodeAndSignIn.js:23,33-35` — both guards are `if (identifier !== undefined)` | yes |

### *The account-takeover default* — every assertion re-verified

| Spec claim | Installed evidence | Holds |
|---|---|---|
| `users.js:21-27` is the linking fallback, verbatim as quoted | `dist/server/implementation/users.js:21-27` matches the spec's code block character-for-character | yes |
| The default handler is reached only when `callbacks.createOrUpdateUser` is undefined | `users.js:14-20` — early `return` before `:21` | yes |
| `afterUserCreatedOrUpdated` only runs inside the default handler | `users.js:76-87`, after the `:14-20` early return. Doc confirms at `types.d.ts:214-216`: "**This callback is only called if `createOrUpdateUser` is not specified.**" | yes |
| `uniqueUserWithVerifiedEmail` = index lookup on `users.email`, filtered on `emailVerificationTime`, `.take(2)` | `users.js:30-32` (call) / `:90-97` (body) | yes |
| The same fallback stamps `emailVerificationTime` at creation | `users.js:22-24` → `:57` (`...(emailVerified ? { emailVerificationTime: Date.now() } : null)`) → `:74` insert | yes |
| Google ships no `profile()`; `normalizeOAuth` substitutes `defaultProfile` keeping only `id`/`name`/`email`/`image` | `@auth/core/providers/google.js` has no `profile` implementation (only doc comments at `:71,79,81`); `dist/server/provider_utils.js:78-85` (`defaultProfile`) installed at `:115` (`profile: c.profile ?? defaultProfile`) | yes |
| Facebook's own `profile()` returns those same four fields from `graph.facebook.com/me?fields=id,name,email,picture` | `@auth/core/providers/facebook.js:75,82,86` | yes |
| `users` row written from `userOAuth.js:26` only after `handleOAuth` | `dist/server/implementation/index.js:203-216` → `mutations/userOAuth.js:26` → `users.js:2-6`; OAuth code at `userOAuth.js:36` with `OAUTH_SIGN_IN_EXPIRATION_MS` at `:4` | yes |
| The custom callback's args carry no session | `types.d.ts:146-179` — `existingUserId`, `type`, `provider`, `profile`, `shouldLink`, and nothing else | yes |

### One library surface the spec does not mention

`callbacks.beforeSessionCreation?(ctx, { userId })` exists at this version —
`dist/server/types.d.ts:201-206`, called at `dist/server/implementation/sessions.js:41`
(`await config.callbacks?.beforeSessionCreation?.(ctx, { userId })`). It runs on **every**
sign-in flow immediately before the session row is persisted and rejects by throwing; its
own docstring (`types.d.ts:186-199`) gives a banned-user check as the example. It is
**not** mutually exclusive with `createOrUpdateUser`.

Server barrel exports (`dist/server/index.d.ts:12`): `authTables`, `convexAuth`,
`getAuthUserId`, `getAuthSessionId`, `createAccount`, `retrieveAccount`,
`signInViaProvider`, `invalidateSessions`, `modifyAccountCredentials`, `Tokens`, `Doc`,
`SignInAction`, `SignOutAction`, `IsAuthenticatedQuery`. Sub-path exports: `./server`,
`./providers/*`, `./react`, `./nextjs`, `./nextjs/server`. A CLI ships at `dist/bin.cjs`.

---

## 3. Reference implementations

### `~/Developer/ikomm-aksjer` — the sweep reference

`convex/authSweep.ts`, 307 lines, one `internalMutation`.

- `:11-61` — the WHY block: the request branch returns silently, the library has already written the `users` + `authAccounts` + `authVerificationCodes` triple, and the discriminator is stated in a boxed heading at `:26-28`: **"THE DISCRIMINATOR IS 'NEVER VERIFIED', NOT 'NOT IN `appUsers`'"**, because `users.remove` deliberately leaves the identity row behind when access is revoked (`:29-34`).
- Constants: `UNVERIFIED_MAX_AGE_MS = 24 h` (`:67`), `SWEEP_PAGE_SIZE = 200` (`:74`), `OTP_SENDS_PRUNE_PER_RUN = 200` (`:77`), `AUTH_RATE_LIMITS_PRUNE_PER_RUN = 200` (`:80`).
- `sweepIdentity` (`:111-169`) — every check is a reason to KEEP: `emailVerificationTime`/`phoneVerificationTime` on the user (`:118-119`), `emailVerified`/`phoneVerified` on any account plus account age (`:124-129`), a live session (`:134-135`), a code in flight or requested inside the window (`:142-149`). Deletion order: codes → accounts → refresh tokens → sessions → user (`:151-167`).
- `pruneOtpSends` (`:182-196`) — ranges on `_creationTime`, decides on `sentAt`.
- `pruneAuthRateLimits` (`:224-245`) — recomputes the library's linear decay from the app's own constants and deletes only fully-recovered rows; `:198-223` documents exactly why that is behaviour-preserving.
- `sweep` (`:257-307`) — `internalMutation`, `after` cursor over `by_creation_time`, per-run housekeeping on the first page only (`:271-275`), self-continuation via `ctx.scheduler.runAfter(0, internal.authSweep.sweep, { after })` (`:292-297`), returns `{ examined, deleted, otpSendsPruned, authRateLimitsPruned, isDone }`.

`convex/crons.ts:24-29` — `crons.hourly("sweep never-verified auth rows", { minuteUTC: 20 }, internal.authSweep.sweep, {})`; `:12-23` documents hourly-not-daily.

`convex/authSweep.test.ts`, 599 lines, 23 cases in four `describe` blocks: *what must survive the sweep* (`:152`, 10 cases incl. a revoked colleague `:179` and an account-only verification mark `:213`), *what the sweep removes* (`:382`, 5 cases incl. page continuation `:438`), *otpSends pruning* (`:473`), *authRateLimits pruning* (`:524`).

One drift note: `authSweep.ts:38` cites `@convex-dev/auth` **v0.0.95** — that project's install, one patch ahead of this scaffold's 0.0.94.

### `~/Developer/mini-competitions` — origin of the contract, but not an implementation of it

`convex/auth.ts` is **76 lines and still on `afterUserCreatedOrUpdated`** (`:28-74`):
`convexAuth({ providers: [ResendOTP, ResendVendorOTP, ...devProviders], signIn: { maxFailedAttempsPerHour: 5 }, session: {…}, callbacks: { afterUserCreatedOrUpdated } })`. The
hook reads the created `users` row (`:30`), branches on `STAFF_DOMAIN` / `appUsers` /
`vendorBidHandlers` and patches `isBuyer` / `isVendor` / `name` — i.e. it stamps rows the
library already inserted. `convex/auth.config.ts:1-7` is the stock
`{ domain: process.env.CONVEX_SITE_URL, applicationID: "convex" }`.

**Absent there:** `convex/signIn.ts`, `signInAttempts`, `signInTickets`, any sweep.
`convex/schema.ts:73` has `otpSends` (the send ledger) and nothing else from the contract.
`convex/crons.ts` exists (96 lines) but carries no auth sweep.

`mini-competitions/docs/specifications/sign-in-identity.md:1-21` explicitly hands the model
off: *"**The model lives in offansk.** … the `signInTickets` ticket, the `signInAttempts`
record, the registration write `assertMayRegister` and the sign-in gate are all specified
once, in the hub's terms … **This app is not on that model, and will not be.**"*

**So the closest working implementation of this spec is `offansk`, not `mini-competitions`.**

### `~/Developer/offansk` — the working implementation of the contract

`convex/auth.ts`, 109 lines. `:96-108` — `callbacks: { async createOrUpdateUser(ctx, args) { return await resolveSignInUser(ctx as unknown as MutationCtx, args as unknown as SignInCallbackArgs) } }`. Providers at `:76`: `[ResendOTP, OtpRedeem, Handoff, ...devProviders]`. `signIn: { maxFailedAttempsPerHour: 5 }` at `:95`. Session lifetimes from a single constants module (`:81-84`). `:25-39` is the header block stating the callback-is-the-gate model and the mutual exclusivity with `afterUserCreatedOrUpdated`.

Modules:

| File | Lines | Holds |
|---|---|---|
| `convex/signInGate.ts` | 527 | The callback (`resolveSignInUser`, `:478`), the gate (`signInGateVerdict` `:193`, `assertSignInGate` `:218`), ticket mint (`mintSignInTicket` `:379`), attempt record (`recordSignInAttempt` `:251`, `stampAttemptVerified` `:290`), budgets (`addressSendBudget` `:315`, `deploymentSendCount` `:339`, `withinSendBudget` `:356`). Constants at `:37-73`: `TICKET_TTL_MS = 60_000`, `ATTEMPT_WINDOW_MS = 1 h`, `ATTEMPT_RETENTION_MS = 30 d`, `SEND_COOLDOWN_MS = 30_000`, `MAX_SENDS_PER_ADDRESS = 6`, `MAX_SENDS_PER_WINDOW = 300`, `MIN_FORM_FILL_MS = 2_000`, `MAX_STORED_EMAIL_LENGTH = 254`. `SignInVerdict = "ok" \| "not-registered" \| "inactive"` (`:89`). |
| `convex/signIn.ts` | 417 | `openSignInAttempt` (`:90`), `recordAttempt` (`:139`), `mintTicket` (`:154`), `discardTicket` (`:165`) — all `internalMutation`; `deliverSignInCode` `internalAction` (`:193`); `requestSignInCode` public `action` (`:249`); `pruneSignInTables` `internalMutation` (`:332`). |
| `convex/otpRedeem.ts` | 194 | `OtpRedeem` = `ConvexCredentials<DataModel>({…})` (`:128`), id `"otp-redeem"` (`:80`). This is the redemption path — it mints the ticket then hands the code to the library's own `verifyCodeAndSignIn`, because the client cannot install tokens itself. |
| `convex/authGate.ts` | 47 | `normalizeEmail` (`:31`), `isValidEmail` (`:44`) — the one normaliser. |
| `convex/ResendOTP.ts` | 206 | `ResendOTP = Email({…})` (`:199`) — the send half only. |
| `convex/handoff.ts` | 643 | Cross-origin session handoff; not a sign-in. |

Schema (`convex/schema.ts`): `signInAttempts` at `:480-498` — `{ email (normalised, length-capped), outcome, windowStart, count, firstAt, lastAt, verifiedAt? }` with three indexes (`by_email_outcome_window`, `by_outcome_window`, `by_window`); `signInTickets` at `:514-521` — `{ email, expiresAt, createdAt }` with `by_email` + `by_expires`. Both carry long comments on why they are global/unscoped and admin-read-only (`:470-479`, `:500-513`).

Crons: `convex/crons.ts:38-41` — `crons.daily(… internal.signIn.pruneSignInTables …)`.

Structural tests: `src/sign-in-invariants.test.ts` — the scans read the backend source
(`:95-108`), then assert `auth.ts` defines `createOrUpdateUser` and not
`afterUserCreatedOrUpdated` (`:113`), contains no `insert("users"` (`:122`), adds no export
beyond the library's five (`:126`); that `signInTickets` is inserted in exactly one helper
(`:297`) called only from the hub module (`:309`); and that the callback consumes the ticket
before reading anything about the address (`:323`).

Login form: `src/auth/SignIn.tsx` — `useAuthActions()` at `:58`, `useAction(api.signIn.requestSignInCode)` at `:59`, redemption `signIn('otp-redeem', { email, code })` at `:122`. **Both forms still carry `noValidate`** (`:179`, `:239`), as does the dev form (`:344`), with `type="email"` at `:189`/`:351` — matching the task's survey claim.

Drift from the task's table: the task says offansk "gates before `signIn`". At `HEAD` it gates
**inside** `callbacks.createOrUpdateUser`, on both the request and the redeem step, with the
ticket, the attempt record, the budgets and the structural tests in place.

### `~/Developer/kons-ev` — one or two lines

`convex/auth.ts:20-23` — `providers: [ResendMagicLink, ResendOTP, ...devProviders]`, `callbacks: { afterUserCreatedOrUpdated }`. The eligibility gate sits *before* the library call, in `convex/otp.ts`: `requestLoginCode` `publicAction` (`:76`) over `checkAndRecordOtpRequest` `internalMutation` (`:29`); the client then calls `signIn("resend-otp", { email, code })` (`src/SignIn.tsx:72`). **No `crons.ts`, no sweep.** Forms `noValidate` at `src/SignIn.tsx:109,158`.

### `~/Developer/keels-react` — one or two lines

`convex/auth.ts:22-25` — `providers: [ResendOTP, ...devProviders]`, `callbacks: { afterUserCreatedOrUpdated }` (the header at `:13` says the hook gates on the *verify* branch). `convex/` holds only `ResendOTP.ts`, `auth.config.ts`, `auth.ts` — **no gate module, no `crons.ts`, no sweep**. The form calls `signIn('resend-otp', { email })` directly at `src/auth/SignIn.tsx:37` and `:66`, redeems at `:53`; `noValidate` at `:102,140`. Its own `docs/3-bugs/B001-login-box-creates-unverified-users-rows` is open.

---

## 4. Supersession kill-list

Walked: every file under `convex/`, `src/auth/`, `src/providers/`, `src/routes/`, plus
every doc passage that describes auth (`grep -rn -i 'auth|sign-in|signin|login'` over
`README.md`, `docs/concept.md`, `docs/guides/*.md`, `docs/specifications/README.md`).

**No source file is superseded.** `src/auth/seam.ts`, `src/auth/convex-auth.tsx`,
`src/providers/*` and `convex/release.ts` are all the client-wiring half; the task adds a
backend half beside them. `convex/schema.ts:4-19` is extended (a second table plus
`...authTables`), not replaced. There is no login route, no form, no gate, no cron and no
`auth.ts` in this repo to retire — `git log --diff-filter=D -- 'convex/*'` is empty.

**Prose that becomes false the moment a backend contract ships here:**

| Location | Statement that would be superseded |
|---|---|
| `docs/guides/auth.md:98-100` | "The scaffold ships the client seam only. `convex/auth.ts`, the retention crons, and — on the one-time-code path — the request action and the challenge table are written per project, from the specification." |
| `docs/guides/auth.md:64-67` | "The default needs the Convex side of Convex Auth configured in your `convex/` backend … the seam covers only the React client wiring." |
| `docs/guides/auth.md:28-29` | "It ships **no UI** — no sign-in form, no account menu." (survives only if no harness login form ships) |
| `docs/guides/new-projects.md:33-46` | The whole *Sign-in* section, which instructs the copier to wire it from the spec rather than inherit it. |
| `docs/concept.md:97-98` | "**auth** — a pluggable auth **seam** (a TypeScript contract) plus the Convex Auth default implementation, in `src/auth/`." — silent on any backend. |
| `docs/concept.md:216-219` | "**Auth is project-owned:** the `auth` source ships the **Convex Auth default** behind the seam." |
| `docs/concept.md:57` | Module table row: "**auth** — the auth seam + Convex-auth default". |
| `README.md:15` | Same seam-only framing in the module list. |

**Stale already, independent of T036** (T035's territory, listed so nobody re-derives it):
`docs/guides/auth.md:5-13` ("sub-path **`my-shell/auth/convex`**", "`@convex-dev/auth` stays
an *optional* peer", `import … from 'my-shell/providers'`) and `docs/guides/providers.md:47,56,86-88`
— there is no `my-shell` package and `@convex-dev/auth` is a plain dependency
(`package.json:25`). `docs/1-proposals/scaffold-drift-from-my-shell.md:48-50` records the
same drift in `src/auth/convex-auth.tsx:12` and `src/auth/seam.ts:14-17`, which the source
has since been corrected for.

---

## 5. Constraints the plan will hit

1. **No harness route can host a login form today.** `src/routes/` is two files (`__root.tsx`, `index.tsx`); `src/routeTree.gen.ts` is generated and `.gitignore:23` ignores it. A `/login` route is genuinely new surface.
2. **The harness never mounts Convex.** `src/main.tsx:19,44-48` renders `RouterProvider` directly and `src/routes/__root.tsx:12-18` wraps only `<ThemeProvider>`. `AppProviders` — the one thing that creates a Convex client — is not in the harness tree. A working login form needs that wiring added first.
3. **No Convex deployment is wired here.** No `.env*` file of any kind, no `convex.json`, no `convex/tsconfig.json`. `convex/_generated/` is committed but was produced against a schema with one table. `~/Developer/scripts/projects.toml:556-576` gives `my-shell` **no `port`, no `run` flag and no Convex sidecar**, with the comment at `:558-559` "runs no dev server from here — no port, no Convex sidecar". `vite.config.ts` has no `server.port` block, so the agent-preview contract (`dev port + 500`) has nothing to bind to either.
4. **There is no test runner in this repo.** No `vitest`, no `convex-test`, no `@edge-runtime/vm` in `package.json` or `node_modules`; no `test` script (`package.json:16-22` has `dev`, `build`, `typecheck`, `preview`, `setup:hooks`); no `vitest.config.*`; zero `*.test.*` files anywhere. The spec's structural tests (§ *What the library fixes, and what stays yours*) and offansk's `src/sign-in-invariants.test.ts` pattern both need a runner that does not exist here — adding one is a dependency change (work-contract → *Mandatory User Approval*).
5. **`docs/4-reports/` exists** with `research/`, `reviews/`, `status/` and `_template.md` populated.
6. **`next-release-queue.md` does not exist, and neither does `docs/guides/release-runbook.md`** (`find docs -iname 'next-release-queue.md' -o -iname 'release-runbook.md'` → empty). `docs/guides/new-projects.md:30-31` lists both as things the *copy* creates, not things the scaffold carries. Anything in this task that production would need by hand has nowhere to be queued yet.
7. **`@auth/core` and `@convex-dev/auth` are exact pins** (`package.json:24-25`), deliberately, per `docs/2-tasks/T035-scaffold-drift/task.md:90-91`. The spec's line citations are valid only at 0.0.94.
8. **No mail transport is installed.** No `resend`, no `@convex-dev/resend`, no rate-limiter component in `package.json`. A one-time-code path needs at least one new dependency; an OAuth-only path needs none.
9. **T037 is blocked on this task** and will key its `clientErrors` table to whatever `users` shape T036 lands (`docs/2-tasks/_index/2026-09.md`, T037 row).

---

## Clarifying questions

1. **`offansk`, not `mini-competitions`, is the running implementation of this spec** — mini's own spec file says so at `mini-competitions/docs/specifications/sign-in-identity.md:1-21`, and its `convex/auth.ts` is still on `afterUserCreatedOrUpdated`. Should the plan treat `~/Developer/offansk/convex/{auth,signIn,signInGate,otpRedeem,authGate}.ts` as the primary reference? *Default: yes — inventoried above on that assumption.*
2. **The task's project-state table is stale for `offansk`** ("Gates before `signIn`; but consumes invitations at code-request time"): at HEAD it gates inside `createOrUpdateUser` with ticket + attempts + budgets + structural tests. Should `task.md`'s table be corrected? *Default: leave `task.md` alone — this file records the correction and TM decides.*
3. **`callbacks.beforeSessionCreation` exists at 0.0.94** (`types.d.ts:201-206` → `sessions.js:41`) and the spec never mentions it. Does the plan need to account for it? *Default: record it as a fact only; the spec's shape does not use it.*
4. **Verification inputs.** I ran no `pnpm typecheck` / `test` / convex command, per the brief. Is any command output wanted for the plan? *Default: none — nothing here changed source.*
