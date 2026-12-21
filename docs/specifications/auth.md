# auth

Sign-in ships in two halves, both copied source you own outright:

- **the client seam**, in `src/auth/` — the `AuthProvider` contract, the Convex Auth
  default that satisfies it, and the family's sign-in screens (`@kesteinbakk/my-kit/auth`)
  wired to this backend, which the harness hosts at `/login` and `/account`;
- **the sign-in backend**, in `convex/` — a live, closed-membership sign-in on
  `@convex-dev/auth`: a mailed one-time code redeemed through a credentials provider, a
  passkey through a second one (`convex/passkeys/`), plus registration, gates, prunes and
  erasure.

The backend implements [`sign-in-identity.md`](sign-in-identity.md).
The specification is the contract; this guide is what a project copied from here has to
know to run, change and deploy what shipped. The long form of every reason below is in
the code comments of the file each section names.

## What ships

| Module | Holds |
|---|---|
| `src/auth/seam.ts` | `AuthProvider` / `AuthProviderProps` — the client contract ([below](#the-client-seam)) |
| `src/auth/convex-auth.tsx` | `ConvexAuthDefaultProvider` — the client provider for `@convex-dev/auth` |
| `src/auth/passkeys.ts` | the passkey hint and «this device» stores, created once; `refusalCode`; `signOutOf` (a shared device also clears the hint) |
| `src/auth/usePasskeyBackends.ts` | the passkey sign-in's and the enrolment's server calls, in the shape the kit's hooks take |
| `src/auth/PasskeyOffer.tsx` · `AccountPasskeys.tsx` | the offer after a code sign-in; the passkey list and sign-out of the account's settings |
| `src/routes/login.tsx` · `src/routes/_app/account.tsx` | the harness routes: the kit's `SignInForm` over this backend, then the offer; the account's sign-in settings |
| `convex/auth.ts` | `convexAuth({ providers: [OtpRedeem, PasskeyCredentials] })` and a `createOrUpdateUser` that always throws. The library addresses this module and its five exports (`auth`, `signIn`, `signOut`, `store`, `isAuthenticated`) by string — renaming either breaks sign-in with nothing failing to compile |
| `convex/auth.config.ts` | accepts the tokens this deployment signs: issuer `CONVEX_SITE_URL`, audience `'convex'` |
| `convex/http.ts` | `auth.addHttpRoutes` — the two public `.well-known` routes and nothing else |
| `convex/schema.ts` | `...authTables` **first**, then `users` restated with `email`, `isActive` and `isAdmin` required; `signInChallenges`; `signInAttempts`; `signInRequests`; `signInIpCounters` |
| `convex/authGate.ts` | `normalizeEmail` + `isValidEmail` — the one normaliser every path shares. Pure and import-free, because the form imports it too |
| `convex/signInChallengeCore.ts` | the code: eight digits from `crypto.getRandomValues` by rejection sampling, SHA-256 at rest, a ten-minute life (`SIGN_IN_CODE_TTL_MS`) |
| `convex/signInGate.ts` | the request decision, the attempt record, the per-address budget, the deployment ceiling, the per-IP ceiling's number, the challenge write, the request row's retention |
| `convex/signIn.ts` | `requestSignInCode` — the one unauthenticated endpoint — the `sendCode` seam, and the scheduled functions that decide a request and mint and mail the code |
| `convex/requestIp.ts` | `requestIp` — the one reader of the caller's IP (`ctx.meta.getRequestMetadata().ip`), in its own module so a test can replace it |
| `convex/signInIpGuard.ts` | the per-IP ceiling on the request path: `ipKey` (IPv4 as is, IPv6 by its /64) and `admitRequestFromIp`, the one decision made before a request is queued |
| `convex/otpRedeem.ts` | the `otp-redeem` credentials provider, and `consumeSignInChallenge`, the whole redemption in one transaction |
| `convex/registration.ts` | `registerMember` — the only `users` insert — `setMemberActive`, `setMemberAdmin`, and `findMemberByEmail`, the one address-to-person lookup |
| `convex/gates.ts` | the builder vocabulary every function is defined with |
| `convex/passkeys/` | the passkey door ([below](#passkeys)): `signIn.ts` and `provider.ts` (sign-in), `enrol.ts` (add), `manage.ts` (list, rename, remove, the offer), `challenges.ts`, `ceremonyOrigin.ts`, `limits.ts`, `store.ts`, `erase.ts` (a person's passkey rows, for `eraseMember`), `retention.ts` (the challenge prune), `verify.ts` (the one module that imports `@simplewebauthn/server`), `tables.ts` |
| `convex/memberRemoval.ts` | `revokeMemberAccess`, `eraseMember` (passkeys included), `eraseAddress` |
| `convex/crons.ts` | the schedule of the six prunes (the passkey one lives in `passkeys/retention.ts`), and the enumeration of every table deliberately left unpruned |

**`users` is the only people table.** A row is a registered person and nothing else;
there is no registry beside it, so everything user-keyed keys on `users._id` and erasure
starts there.

## How a sign-in runs

1. **Request.** The form validates the address — the browser's own check, since it
   carries no `noValidate`, then the server's `isValidEmail` — and calls
   `requestSignInCode({ email })`. The action reads the caller's IP; unless that IP has
   used up its hourly ceiling, it records the request as one `signInRequests` row and
   schedules its decision with the row's id. Either way it returns `null` — for every
   input, before anything about the address is decided, and without ever throwing. The
   scheduled decision deletes the row and decides — shape, registry, `isActive`,
   per-address budget, deployment ceiling, in that order — writing one attempt row. On
   a send it schedules an action with the id of the `sent` attempt row; that action
   mints the code, stores its hash against the address it reads back from the row
   (replacing any earlier challenge for the address) and hands the code to `sendCode`.
2. **Redeem.** The form calls `useAuthActions().signIn('otp-redeem', { email, code })`.
   `authorize` hashes the code and calls `consumeSignInChallenge` exactly once: read,
   expiry, compare, failure count, delete, and the membership check again, in one
   transaction. Every refusal, whatever caused it, is the same `ConvexError` with
   `code: 'otp_redeem_refused'`. On success the library mints the session.
3. **Every call after.** Each gated function re-reads the caller's `users` row and
   requires `isActive === true`, so deactivating someone takes effect on their next call,
   not when their access token expires.

The client's side of that contract: move to the code screen when `requestSignInCode`
*returns* — there is no verdict to read. Render one message for `otp_redeem_refused`.
Sign out on `not_signed_in` or `not_active` from a gated call: a deactivated or erased
person's access token stays valid for up to an hour, and nothing should leave them in a
shell where every call fails.

## Defining functions: `convex/gates.ts`

Every function is defined with a builder from `gates.ts`, never a raw `query`, `mutation`
or `action` — choosing the builder is how a function declares who may call it.

| Builder | Audience |
|---|---|
| `memberMutation` | a signed-in, active person, writing; `ctx.user` is their row, read on this call |
| `memberQuery` | a signed-in, active person, reading their own data; `ctx.user` as above |
| `adminQuery` | an active admin, reading |
| `systemMutation` · `systemAction` | no client at all: crons, scheduled work, the CLI |
| `publicAction` | unauthenticated — three: `signIn.requestSignInCode`, `passkeys/signIn.begin` (the passkey sign-in's challenge) and `passkeys/enrol.beginRegistration` (an action only to draw randomness; it refuses a caller with no identity and the mutation behind it runs `requireMember`) |
| `publicQuery` | unauthenticated read — exactly one: `release.getCurrentVersion` |

`getAuthUserId(ctx) !== null` is not a gate: the library refreshes tokens from the
session row alone for thirty days and never consults `users`, so a check on the id alone
lets a deactivated person carry on indefinitely. `requireMember` reads the row on every
call; every gated builder goes through it. An admin write (`adminMutation`) is not defined
yet — one line over `requireAdmin` when the first function needs it.

A builder answers *who*, never *which row*: scope per-person data on `ctx.user._id` in
the handler. No query under any builder returns a `signInChallenges` row — its hash is
equivalent to the code — or a `signInRequests` row, and `signInAttempts` is read only
through `adminQuery`. The unauthenticated set is pinned in `convex/gates.test.ts`
(`PINNED_UNAUTHENTICATED`), action builders included: a new public endpoint is an entry
there, with its argument.

## The provider list is load-bearing

`convex/auth.ts` registers two providers, `OtpRedeem` and `PasskeyCredentials` — both
`ConvexCredentials`, each deciding everything in an internal mutation of this app's. No
e-mail, phone or OAuth provider. Four properties of this backend rest on that one fact:

1. **`authVerificationCodes` and `authVerifiers` cannot grow.** Every library writer of
   either sits behind an e-mail, phone or OAuth provider — `crons.ts` enumerates the
   insert sites — which is why neither has a prune.
2. **The library's bare-`?code=` route is inert.** `auth:signIn({ params: { code } })`
   with no provider reaches the library's own `verifyCodeAndSignIn` whatever the app
   does, and finds nothing because `authVerificationCodes` is empty.
3. **`createOrUpdateUser` never runs.** For a credentials provider the library calls it
   only from `createAccount`, which nothing here calls — and with it, the library has no
   path that inserts into `users` or `authAccounts`.
4. **No ticket is needed.** The specification's `signInTickets` exists to close the
   second code-request front door `auth:signIn` becomes once the library's e-mail or
   phone provider is registered. Here that door is not built.

**Registering any e-mail or phone provider — the usual `ResendOTP` among them — flips
all four at once**, silently, in one line; an OAuth provider flips the first three and
brings its own rule in place of the fourth. Real mail does not need any of them: delivery
goes in [`sendCode`](#first-deploy). A project that does register one makes these changes
in the same change:

- **An e-mail or phone provider makes the ticket mandatory**, on the request and the
  redemption step ([The ticket](sign-in-identity.md#the-ticket)). An
  OAuth provider brings [its own rule](#adding-an-oauth-provider) instead.
- `createOrUpdateUser` becomes live: rewrite it to the specification's closed set
  ([The callback's contract is a closed
  set](sign-in-identity.md#the-callbacks-contract-is-a-closed-set)) —
  never a bare lookup.
- `authVerificationCodes` and `authVerifiers` get prunes, and `authVerifiers` is restated
  in `schema.ts` with a `sessionId` index so `eraseMember` can walk it.
- `signIn.maxFailedAttempsPerHour` gets set, tight. It is unset today because it
  configures a counter this path never enters.
- `SITE_URL` becomes required, and an OAuth provider mounts `/api/auth/signin/*` and
  `/api/auth/callback/*` on the HTTP router.
- For OAuth, `users.email` goes back to optional — a provider profile may carry no address.

`convex/signInInvariants.test.ts` pins the list, and its failure message names the
changes above. A copier who registers a provider edits that test in the same change.

## Passkeys

Sign-in is the family's standard ([`my-kit` `auth.md`](../../../my-kit/docs/specifications/auth.md)):
a mailed code first, then a passkey on the person's own device, and from then on the passkey
prompt opens by itself. The screens are the kit's (`SignInForm`, `PasskeyOfferDialog`,
`PasskeyList`) and the browser half is the kit's (`usePasskeySignIn`, `usePasskeyEnrol`,
`createPasskeyHint`); this section is the backend and the wiring to it.

**The door.** `signIn('passkey', { challengeId, response })` goes through the `passkey`
credentials provider (`convex/passkeys/provider.ts`), thin glue that calls ONE internal
mutation, `passkeys/signIn.verifySignIn`:

1. the caller's key and its failure budget (`passkeys/limits.ts`) — 30 failures an hour from
   one key and nothing verifies until the hour turns; 300 challenges an hour. They refuse,
   never ban, and count on `signInIpCounters` under a prefix so the existing per-IP prune
   covers them;
2. the challenge is **burnt before anything is verified** — single use, two minutes, stored
   only as its SHA-256 — and must be a live `sign_in` row of that id whose origin the
   deployment still admits;
3. the passkey is found by credential id (none → the one distinguishable refusal,
   `passkey_unknown`, which lets the browser forget a stale credential); the returned user
   handle must be the stored one, or absent when the challenge named exactly this passkey;
4. the assertion is verified for real by `@simplewebauthn/server`: user verification required,
   ES256 and RS256 only, challenge, origin and rpID as stored, and a counter that does not
   advance is refused (a synced passkey that always reports 0 passes);
5. the membership gate `signInGateVerdict` — the same one the code door runs;
6. only then the `authSessions` row is inserted, linked to the passkey in `passkeySessions`.

A refusal is a **returned** verdict, never a throw, so the burn and the failure count commit;
the provider turns every one into `passkey_refused`. No second step: user verification is the
second factor.

**Enrolment** (`passkeys/enrol.ts`): `beginRegistration` (an action, because the challenge is
drawn outside a mutation) and `startRegistration` (`requireMember`, the session from the
token) mint creation options excluding the person's passkeys; `finishRegistration` burns,
checks the row against the person and session, verifies (attestation `none` only, decided
before the library sees the response) and stores. **A sign-in older than 15 minutes** (a
session row's `_creationTime`; `FRESH_SIGN_IN_MS`) must sign in again before adding or
removing a passkey — the kit's `failure.error` carries `passkey_fresh_sign_in_required` and
`src/auth/passkeyText.tsx` says what to do. At most ten passkeys a person.

**Management** (`passkeys/manage.ts`): `myPasskeys` (and which one the current session signed
in with, for «This device»), `myPasskeyOffer` (a stored «Don't ask again» and the caller's passkey ids), `renamePasskey`, `removePasskey` (ends the
sessions that passkey signed in, sparing the caller's own), `answerPasskeyOffer` («Don't ask again»,
stored on the server so it follows the person; «Not now» stores nothing). Every row touched is the caller's own. Erasing
a member deletes their passkeys and links (`memberRemoval.eraseMember`).

**Origins.** No Convex function sees an `Origin` header, so the browser names its origin and
`ceremonyOrigin.ts` admits it only from `PASSKEY_ORIGINS` (exact strings), answering the rpID
from `PASSKEY_RP_ID`. Unset, nothing is admitted. A passkey is bound to its rpID for good.

**Wiring in the app.**

- `/login` (`src/routes/login.tsx`) is the kit's `SignInForm` with
  `usePasskeySignIn({ backend, hint: passkeyHint, rpId })` as its `passkey` prop,
  `requestSignInCode` as `onRequestCode` and `signIn('otp-redeem', …)` as `onRedeemCode`.
- After a **code** sign-in `PasskeyOffer` shows `PasskeyOfferDialog` per device — on a browser
  that does passkeys, when none of the person's passkeys is marked in `thisDevice`, unless the
  person answered «Don't ask again» (`passkeyOfferDue`) — then moves on. A passkey sign-in goes
  straight on. (Owner decision, 2026-12-21.)
- `/account` (`AccountPasskeys`) holds `PasskeyList` (rename, remove, «Add passkey») and
  sign-out. **Sign-out on a shared device** calls `passkeyHint.clear()` (`signOutOf`).
- `ToastProvider` is mounted in `AppProviders` and the harness root: the list edits names in
  place and reports them with a toast.
- A copied project renames the hint's storage keys in `src/auth/passkeys.ts`, gives the hint a
  `domain` when its hosts share a parent domain, sets `PASSKEY_ORIGINS` / `PASSKEY_RP_ID` per
  deployment, and moves the screens' English literals into its message catalog.

**Pins.** `convex/passkeys/importGraph.test.ts` keeps `@simplewebauthn/server` out of
`auth.ts`'s import graph (`auth.ts` runs on every refresh) and `verify.ts` its only importer;
`signInInvariants.test.ts` pins the provider list to exactly the two credentials providers.
The tests follow OffAnsk's `convex/identity/passkeys/`: `verify.test.ts` (the wrappers
against the real library), `signIn.test.ts` (every refusal of the door), `enrol.test.ts`
(enrolment, the person's own passkeys, retention). `convex/test.authenticator.ts` is a
software authenticator that answers in the browser's JSON, so the real verify accepts it.

## Closed membership, and switching to open

Closed membership is the default because it fails closed: a project that never made the
membership decision cannot have strangers signing themselves up. A `users` row is created
only by `registration.registerMember`, an operator's act on the deployment's admin key.
Sign-in finds a row; it cannot create one. The decision runs twice — in the request
decision (`signInGate.decideSignInRequest`: exactly one row, `isActive === true`) and
again inside the redemption transaction, so someone deactivated between the mail and the
redemption gets no session.

**Switching to open sign-up is an enumerated change list, not a one-function swap:**

1. **The decision stops consulting registration state.** In `decideSignInRequest`,
   delete the registry step (`findMemberByEmail` and its `ambiguous` / `null` branches)
   and the `signInGateVerdict` step, leaving shape → budget → ceiling → send. Under open
   sign-up *this address already has an account here* is still a fact — the ordinary
   account-enumeration leak — so no read of it goes back in, not even one to mail
   *welcome back* instead of a plain code. Behind the scheduler such a read is off the
   caller's clock; it is an oracle again the moment the decision runs where a caller can
   time it, and the specification lets open sign-up relax constant latency only while the
   request path never reads registration state.
2. **The attempt outcomes narrow.** Delete `not-registered` and `inactive` from
   `signInOutcome` in `schema.ts`. They are closed-membership outcomes, and step 1
   removes their only writers.
3. **Redemption becomes find-or-create.** In `consumeSignInChallenge`'s membership block,
   after the code matches: one row → the existing `isActive === true` check stays
   (deactivation still revokes); no row → create it here, at the first moment control of
   the address is proved; two rows → still refuse. The insert is a new function in
   `registration.ts` beside `registerMemberRow` (normalised address, `isActive: true`,
   `isAdmin: false`), so `registration.ts` stays the one module that writes `users`. Keep
   it inside this mutation: the indexed `findMemberByEmail` read in the same transaction
   is what makes a concurrent redemption of the same address retry instead of inserting a
   second row.
4. **The deployment ceiling comes within a stranger's reach.** Under closed membership it
   is checked last, so only registered, active, in-budget members can reach it, and that
   is why it logs on every refusal. Without the registry step in front of it, anyone with
   enough distinct addresses can trip it, and the per-refusal log line becomes a flood
   anyone can cause. Log it once per window, and add the specification's operator alert
   at half the ceiling, which is also the trigger for a bot gate ([What bounds the
   tables](sign-in-identity.md#what-bounds-the-tables)). Under open
   sign-up the send budgets are the whole bound on how many `users` rows strangers can
   create.
5. **Mail deliverability becomes a security property.** The send now reaches addresses
   nobody vouched for. Consume the mail provider's bounce and complaint webhook into a
   suppression table the request decision checks before `send`. The webhook is an
   `httpAction` in `http.ts` that checks a shared secret before anything else — `gates.ts`
   has no unauthenticated write builder, by design. A suppressed address is refused like
   every other branch, inside the scheduled decision: the request path still reads
   nothing about the address, and the caller gets the same `null`. The table holds addresses, so it gets a
   retention, a prune and a place in `memberRemoval`'s address walk. Send from
   `no-reply@<domain>`, and send nothing but the code ([Mail
   deliverability](sign-in-identity.md#mail-deliverability-is-a-security-property)).
6. **`users` needs a dormancy rule.** A self-registered row is a verified person and is
   never swept as junk. State how long a dormant account is kept and what warning precedes
   deletion, and delete through `eraseMember`. `users` has no activity timestamp today,
   so the rule needs one.

What stays: constant shape on every branch; the request path that decides nothing
about the address — the per-IP ceiling, the `signInRequests` row, its prune and its
erase walk included — because open sign-up
may drop constant latency only for branches it lacks, and it still has the throttle and
the suppression check, which that path keeps off the caller's clock by construction; the
per-address budget and cooldown; the attempt record; and `registerMember` as the
operator's lane.

## `createOrUpdateUser`

- **It is mutually exclusive with `afterUserCreatedOrUpdated`**: the library calls the
  after-hook only when `createOrUpdateUser` is undefined. A project that wants the
  after-hook for its own stamping cannot have the callback, and here the callback is
  holding a library default shut — do the stamping in `registration.ts` or in the
  redemption transaction instead.
- **In this shape it is an unconditional throw** (`auth_callback_unreachable`) that never
  runs. It exists only because defining it keeps the library's default user handling
  unreachable — the handler that, for an OAuth provider, links a sign-in to an existing
  `users` row by e-mail address. If the provider list grows, the throw fails loudly at the
  exact line that has to be rewritten. Do not turn it into a membership lookup: code there
  never executes, so it would gate nothing. The membership decision lives in
  `consumeSignInChallenge`.
- `callbacks.beforeSessionCreation` is deliberately not wired: it adds nothing the
  redemption transaction has not already checked, and it does not run on token refresh.

## `users`, and a registry beside it

The table name `users` is fixed by the library — `getAuthUserId`, `authSessions.userId`
and `authAccounts.userId` are all typed `Id<"users">`, and every session references a
`users` row. What a row *means* is the app's. A project that wants a separate people
registry (an `appUsers`, a profile table) keeps `users` as the identity, keys the
registry on `users._id`, and never lets it hold an address `users` does not.

`schema.ts` restates the library's `users` columns and both of its indexes (named
`email` and `phone`, the library's names) after `...authTables`. The spread has to come
first: the other order silently reverts to the library's `users`, and still typechecks.

## Adding an OAuth provider

Nothing OAuth ships. A project that adds Google, Facebook or any OAuth or OIDC provider
needs **both** of these:

- `allowDangerousEmailAccountLinking: false` on every OAuth and OIDC provider; **and**
- a `createOrUpdateUser` that keys the account on `(provider, providerAccountId)` — the
  library has already done that lookup and passes the result as `existingUserId`.

Out of the box the library links a new provider account to an existing `users` row **on
an unverified address**: the flag defaults to allowing it, and Google's and Facebook's
profiles reach the library with their verification claim stripped. Each half alone
leaves a door open. The flag alone removes the fallback that manufactures the
verification claim, but leaves the library's default user handling deciding what to link
and when to insert — and it inserts a `users` row for anyone who completes the
provider's flow, which is exactly what closed membership forbids. The callback alone
holds only while it remains the whole story: in this library version the flag is read by
nothing but the default handler, so it is what keeps the provider definition safe the
day the callback is removed, falls through to the default, or the provider is copied
into a project without one.

Under closed membership the provider's address is the eligibility key, so a provider may
sign someone in only if the app's own `profile()` passes through a verification claim
the provider actually makes — Google's `email_verified` — and the sign-in is refused when
it is false or absent. Adopting an existing row on a matching address needs proof on both
sides, and the callback re-stamps the profile on every sign-in, not only on insert. The
specification works all of it out: [The account-takeover
default](sign-in-identity.md#the-account-takeover-default).

## Limits

**The guessing bound is, per address, a product of two constants:**
`MAX_REDEEM_ATTEMPTS_PER_CHALLENGE` (5, `otpRedeem.ts`) ×
`MAX_SENDS_PER_ADDRESS_PER_WINDOW` (5, `signInGate.ts`). Each new code carries a fresh
failure cap, so one address faces at most 25 wrong guesses an hour against 10⁸ codes.
The fifth wrong guess deletes the challenge, as do expiry, a correct redemption and a
re-issue. Raising either constant relaxes the bound, so neither is raised without reading
the other. **Across the deployment the third factor is the send ceiling:** at most
`DEPLOYMENT_MAX_SENDS_PER_WINDOW` (300) codes an hour across all members, each with the
same cap — 1,500 wrong guesses an hour in total. That is the number that moves when the
ceiling is raised. `signIn.maxFailedAttempsPerHour` is deliberately unset: it configures
a library counter this redemption path never enters, and would bound nothing.

**Sends:** a 60-second cooldown and five codes per address per hour, and a deployment
ceiling of 300 sends an hour (`DEPLOYMENT_MAX_SENDS_PER_WINDOW`). The ceiling counts
*sends*, not requests, and is checked last, so only a registered, active, in-budget
member can reach it. Tripping it stops every sign-in until the window rolls and writes
an alert line to the log ([First deploy](#first-deploy) wires the alert). The `sent` row
is written before the mail leaves, so a broken `sendCode` spends a member's budget for
mail that never went: it throttles rather than opens, and locks that member out for the
window.

**Constant shape and latency:** `requestSignInCode` returns `null` on every branch, and
returns it before anything about the address has been decided. It reads the caller's IP
and makes one call, `enqueueSignInRequest`, which checks the per-IP ceiling, then inserts
one `signInRequests` row and schedules the decision with the row's id. That path reads
nothing keyed on the address — no `users` row, no attempt record, no earlier request — so
its work is the same whatever was typed and there is no branch on it to time. Its one
read is the caller's own counter row, which tells a caller only how many requests *they*
made this hour. The row is always inserted, never upserted: an upsert reads first, and *a
row for this address already exists* is a fact about somebody else.
`convex/signInInvariants.test.ts` pins both handlers' use of `ctx` to exactly those
calls, and the ceiling to its own table. The action's `email` argument is
`v.optional(v.any())` on purpose — a narrower validator answers a malformed address with
a validation error and a well-formed one with `null`, which is an oracle. Do not add a
read to the request path "to check first", and do not trade the hand-off for a fixed
delay: padding every request to a floor equalises the branches only while each one
finishes inside it, and the sleep holds one of the deployment's concurrent-action
permits for its whole length — 64 on Convex Free and Starter, shared with HTTP actions
and with `auth:signIn`, through which every client refreshes its session.

**Per IP:** 60 requests an hour per caller key (`MAX_REQUESTS_PER_IP_PER_WINDOW`). The
public action reads the caller's IP from `ctx.meta.getRequestMetadata().ip` — only there:
scheduled work reads `null`, and a function reached through `runMutation` inherits its
caller's — and hands it to `enqueueSignInRequest`, which refuses a key past the ceiling
before its request row or its job exists. IPv4 is keyed as is, IPv6 by its /64 (one host
normally holds a whole /64), and an IPv4-mapped address as its IPv4. A request with no IP,
or one that is not an address, is refused the same way. Every refusal answers `null`.

IP is a coarse backstop, never the key a budget is kept on: an office, a campus or a
mobile carrier's NAT is one address for hundreds of people, so the number is set for a
script, not a person, and the per-address budget and the deployment ceiling stay
underneath it. They bound what is mailed; it bounds what one caller can queue. The
ceiling's decision is the one the request path may hold, because it reads only the
caller's own counter and is never handed the address.

**A flood spread across many keys still has a cost, and it sits in the scheduler.** One
key puts at most 60 jobs an hour into the queue; a botnet, or a caller holding many IPv6
/64s, puts 60 per key:

1. **A request holds an action permit for one mutation round trip** — what `auth:signIn`
   holds for its own `auth:store` call — and no longer. A refused one too.
2. **Every admitted request is one scheduled job until it is decided**, and the scheduler
   runs at most the plan's concurrent-scheduled-job limit at once: 8 on Convex Free and
   Starter, 256 on Pro. On Free and Starter a flood across enough keys can outpace it.
3. **The queue is first in, first out.** A legitimate code waits behind the backlog
   twice — once for its decision, once for its send — and the wait lasts until the queue
   drains, not until the flood stops.
4. **At 1,000,000 outstanding scheduled functions Convex refuses more**, and every
   mutation in the deployment that schedules then fails: sign-in (the caller still gets
   `null`, and the request is lost), the prunes' continuations, and any scheduled work
   the project adds.
5. **The tables a stranger grows grow at the admitted rate.** `signInAttempts` (30-day
   retention) grows with every decision, and every admitted request leaves a completed
   `_scheduled_functions` row — ids only — which Convex keeps for 7 days.
   `signInRequests` holds the backlog, bounded by its prune, and `signInIpCounters` one
   row per key per hour, pruned when the hour ends.
6. **To recover from a backlog**, cancel the pending `signIn:processSignInRequest` runs
   in the dashboard's Schedules view; their request rows then fall to the prune.

The mail limits hold exactly under a flood: every code follows a `sent` row written by a
decision that read the address's and the deployment's send ledger in the same
transaction, so the cooldown, the per-address budget and the ceiling still bound what
leaves.

## Operating it

Every command below reaches a `systemMutation` or `systemAction`, so only the
deployment's admin key can run it — through the CLI or the dashboard. Add `--prod` for
production.

| To | Run |
|---|---|
| Register a person | `pnpm exec convex run registration:registerMember '{"email":"…","isAdmin":false,"name":"…"}'` — refuses `invalid_email` and `email_taken` |
| Revoke access (reversible) | `pnpm exec convex run memberRemoval:revokeMemberAccess '{"userId":"…"}'` — flips `isActive`, then ends their sessions |
| Re-admit | `pnpm exec convex run registration:setMemberActive '{"userId":"…","isActive":true}'` |
| Grant or remove admin | `pnpm exec convex run registration:setMemberAdmin '{"userId":"…","isAdmin":true}'` |
| Erase a member | `pnpm exec convex run memberRemoval:eraseMember '{"userId":"…"}'` |
| Erase an address nobody registered | `pnpm exec convex run memberRemoval:eraseAddress '{"email":"…"}'` — refuses `member_exists` |

**A person has two keys.** `users._id` reaches their sessions, refresh tokens and
accounts; their normalised address reaches `signInChallenges`, `signInAttempts`,
`signInRequests` and `authRateLimits`, which hold what was typed and which no `users._id`
join can see. `eraseMember` walks both. `signInIpCounters` holds neither key — an IP key
and a count, linked to no address and no person — so no erasure reaches it, and its
one-hour retention is what bounds it. `_scheduled_functions`, where Convex keeps each
finished job for 7 days and no app code can delete a row, is handed no address: every
call this backend schedules carries ids (the request row's, then the `sent` attempt
row's), and each scheduled function reads the address back from its row. Erasing the
rows also stops a sign-in already under way: the decision or the deliver finds its row
gone, and writes and mails nothing — unless the erase lands after the challenge is
stored, when the mail still goes with a code that no longer redeems. A copied project
that schedules its own work keeps to ids for the same reason.

**Retention:** `signInChallenges` until the code expires, pruned every 15 minutes;
`signInAttempts` for 30 days (`ATTEMPT_RETENTION_MS`), pruned hourly; `signInRequests`
for at most an hour from the request (`SIGN_IN_REQUEST_RETENTION_MS`), pruned every 15
minutes — the decision deletes each row within seconds, and the prune deletes a row by
age whatever became of it, so a request still queued after an hour is dropped;
`signInIpCounters` until the hour it counts has ended, pruned hourly at five past;
`authRateLimits` until a row has fully recovered, an hour after its last failure, pruned
hourly.
`authSessions` and `authRefreshTokens` grow per member and are not swept, because
neither indexes its expiry; `crons.ts` says what to add if they accumulate, and
enumerates every other table it leaves alone and why.

## Environment

No `.env*` file ships. Everything below lives in the Convex deployment's own
environment, set per deployment.

| Variable | Set by | Needed | What it does |
|---|---|---|---|
| `CONVEX_SITE_URL` | Convex, on every deployment | yes | the token issuer and the base of the JWKS URL. Nobody provisions it |
| `JWT_PRIVATE_KEY` | you | yes | the RS256 signing key. Absent, no sign-in completes |
| `JWKS` | you | yes | the public half, served at `/.well-known/jwks.json`. Absent, no token validates |
| `SIGN_IN_CODE_LOG_ENABLED` | you, on dev only | **never on production** | exactly `true` makes the shipped `sendCode` write each code to the Convex log instead of mailing it. Absent or any other value, `sendCode` throws, every code that would have gone out is recorded as `send-failed`, and nobody signs in |
| `PASSKEY_ORIGINS` | you | for passkeys | comma-separated EXACT origins the app is served from, e.g. `https://app.example.com`. `http://localhost` (no port) admits any port of it, for dev. Unset or empty, no passkey ceremony runs |
| `PASSKEY_RP_ID` | you | for passkeys, off localhost | the relying-party id: the host of the origin, or a parent domain of it that sister hosts share. A localhost origin uses its own hostname. A passkey is bound to it for good — choose it once |
| `VITE_PASSKEY_RP_ID` | you, in the build | optional | the same id, read by the browser only to tell it to forget a passkey the server no longer knows |
| `SITE_URL` | the setup CLI ([First deploy](#first-deploy), step 1) | not in this shape | read only on the e-mail and phone code path and the OAuth callback route; a credentials sign-in never reaches it |

`JWT_PRIVATE_KEY` and `JWKS` are a matched pair: generate them together, per deployment,
and never copy another project's.

**`SITE_URL` is not required here**, although the library's setup documentation lists it
as required and its setup CLI asks for it. It becomes required the moment an e-mail,
phone or OAuth provider is registered.

To sign in on a dev deployment before real mail works, set the flag there — never with
`--prod` — and register yourself there, since an unregistered address is refused
silently and no code is ever minted for it:

```bash
pnpm exec convex env set SIGN_IN_CODE_LOG_ENABLED true
pnpm exec convex run registration:registerMember '{"email":"you@example.com","isAdmin":true}'
```

Each code then appears in the dev deployment's log under `[sign-in] DEVELOPMENT SENDER`.
That line is a live credential for a named person; remove the flag once staging mail
works.

## TypeScript and codegen

- `convex/tsconfig.json` is a composite project, referenced from the root
  `tsconfig.json`, which puts `convex/` in the TypeScript solution `pnpm typecheck`
  (`tsc -b`) builds. Without the file and its `references` entry, nothing under
  `convex/` is typechecked at all.
- `convex/_generated/api.d.ts` is committed and lists every module. `internal.*` and
  `api.*` references resolve only against it, so adding a module means regenerating it —
  the running `convex dev` does so on save — and committing the result. Until then every
  new `internal.<module>` reference fails typecheck.

## First deploy

Four things a copied project does by hand before sign-in works in production. Each is a
row in its `next-release-queue.md` ([`new-projects.md`](new-projects.md#sign-in)), with
the timing given here.

1. **Provision the signing keys** — *before deploy*. `pnpm exec auth --prod` runs
   `@convex-dev/auth`'s setup CLI at the pinned version; it generates `JWT_PRIVATE_KEY`
   and `JWKS` together and sets both. It asks for `SITE_URL` first: give it the
   production site's URL — nothing in this shape reads it, and it is the right value if a
   provider is ever added. It then checks `auth.config.ts`, `auth.ts` and `http.ts`; all
   three exist, so it prints its own template and asks to continue. Continue, and do not
   paste its templates over the shipped files. *Check:*
   `pnpm exec convex env list --prod | cut -d= -f1` lists `JWT_PRIVATE_KEY` and `JWKS`,
   and does not list `SIGN_IN_CODE_LOG_ENABLED`.
2. **Wire real mail into `sendCode`** — *before deploy*. Replace the `sendCode` constant
   in `convex/signIn.ts` with a real transport. The transport's package is the project's
   own dependency choice, and its API key goes in the deployment's environment — checked,
   never defaulted. The contract: deliver the code or throw; never make the function
   optional; never log the code. The specification's mail rules apply: name the context
   in the message, send from `no-reply@<domain>` rather than a mailbox anyone answers, and
   send nothing but the code to an address nobody has proved. Without this step every
   code that would have gone out is recorded as `send-failed`, and nobody can sign in.
3. **Register the first admin** — *after deploy*, once the function is live:

   ```bash
   pnpm exec convex run --prod registration:registerMember '{"email":"you@example.com","isAdmin":true,"name":"Your Name"}'
   ```

   `email` and `isAdmin` are required, `name` is optional, and the command prints the new
   `users._id`. There is no first-run path in the app: the deploy key is the root of
   trust, and the same command is the way back if the last admin is ever deactivated or
   erased. *Check:* sign in on production with that address — the code arrives, redeems,
   and `useConvexAuth().isAuthenticated` turns true. That last part is the proof that the
   deployment validates its own tokens: without the JWKS route or the trust config, the
   code redeems and a session is minted while every gated call is refused. A code that
   arrives is also the proof that production reports the caller's IP; if none arrives
   and the log shows `[sign-in] request refused: no usable caller IP`, the per-IP ceiling
   is refusing every request.
4. **Alert on the lines that mean nobody can sign in** — *after deploy*. Add a Convex
   log stream (or exception reporting) with rules matching these exact strings:
   - `[sign-in] DEPLOYMENT SEND CEILING TRIPPED` — the ceiling refused a member, and
     every sign-in has stopped until the window rolls;
   - `[sign-in] the code could not be sent` — `sendCode` threw; a run of these is a mail
     outage;
   - `[sign-in] request refused: no usable caller IP` — a request arrived with no IP, or
     one that is not an address. No caller can cause it, so any of these is a platform
     change, and while it lasts it refuses every sign-in request.

   Worth matching too: `[sign-in] PER-IP REQUEST CEILING REACHED` — a caller key used up
   its hourly ceiling, logged once per key per hour, so a run of them is a flood from many
   keys or a shared address (a NAT) whose people are being refused; the key is on the
   `signInIpCounters` row with `refusedAt` set, until the prune — `[sign-in] request not
   enqueued` — a request could not be recorded or scheduled, which at the scheduler's
   outstanding-job cap is every request — and `[sign-in] the code did not redeem` — the
   redemption could not run at all. A
   decision that throws writes no `[sign-in]` line: it shows as a failed
   `signIn:processSignInRequest` run in the dashboard. Then update the paragraph above
   `withinDeploymentSendCeiling` in `convex/signInGate.ts`, which says the log line is not
   yet an alert, to name where the rule lives. *Check:* the rules are live on the
   production stream.

## Moving an existing project onto this shape

For a project that already wired sign-in another way — typically the library's own
e-mail provider, with the gate in the send callback or the after-hook, sometimes with a
sweep behind it. The order matters: the new gates refuse every `users` row that does not
satisfy the new schema, from the first call.

1. **Answer the membership question first**, then read the current `convex/auth.ts`
   against it. This shape is closed; for open sign-up, take [the change
   list](#closed-membership-and-switching-to-open) in the same migration.
2. **Make `users` hold people only.** Rows the old shape inserted when a code was
   *requested*, for addresses nobody proved, are not people. Pick them out by "never
   verified" — no verification stamp on the row or its accounts, no session, no code in
   flight — and never by "not in the registry", which also matches a colleague whose
   access was revoked. Delete each together with the `authAccounts` and
   `authVerificationCodes` rows keyed on it.
3. **Backfill before tightening.** The shipped `users` requires a normalised `email`,
   `isActive` and `isAdmin`, and Convex refuses to deploy a schema existing rows violate:
   add the fields as optional, backfill (`isActive: true` for everyone who keeps access —
   the gates refuse anything else), then make them required. Normalise addresses with
   `authGate.normalizeEmail` and resolve duplicates first: the lookup refuses a pair,
   which locks that person out. A row with no address cannot sign in under this shape;
   decide about each one explicitly.
4. **Fold any registry beside `users` into the rule** — keyed on `users._id`, never
   holding an address `users` lacks — or merge it in. Stamping the old after-hook did
   moves into `registration.ts` or the redemption transaction.
5. **Swap the backend.** Bring over the modules in [What ships](#what-ships), merging
   where the project already has one: `crons.ts` (one per deployment — add the five
   prunes), `http.ts` (keep `auth.addHttpRoutes`), `schema.ts` (the spread stays first),
   `gates.ts` (one vocabulary; reconcile rather than run two). Remove the old provider,
   the ticket and sweep that guarded it, and the old request action. The old provider's
   mail sending moves into `sendCode`, and its API key stays.
6. **Keep the signing keys.** Sessions are rows keyed on `users._id` and refresh without
   consulting the provider, so members stay signed in across the switch — provided step 3
   left them active.
7. **Ship the client in the same release**: `requestSignInCode({ email })`, then
   `signIn('otp-redeem', { email, code })`. A tab still on the old build cannot sign in
   until it reloads.
8. **Clean up what the old shape left**: `authVerificationCodes` rows from the removed
   provider, which nothing writes or prunes any more, and any table of the old design (a
   ticket table, a send log).

Every data operation here takes an `apply` argument and defaults to a dry run, and each
production run is a row in `next-release-queue.md` beside the [First
deploy](#first-deploy) rows that apply.

## The client seam

```ts
// src/auth/seam.ts
import type { ComponentType, ReactNode } from 'react'
import type { ConvexReactClient } from 'convex/react'

export interface AuthProviderProps {
  /** The Convex client the auth provider wires its session into. */
  client: ConvexReactClient
  children: ReactNode
}

export type AuthProvider = ComponentType<AuthProviderProps>
```

Any component matching `AuthProvider` is a valid provider: it takes the Convex client
and children, attaches its authentication context, and renders the children. Pass one to
`<AppProviders>` and it replaces the plain `<ConvexProvider>`, because it supplies the
Convex context itself:

```tsx
import { AppProviders } from './providers'
import { ConvexAuthDefaultProvider } from './auth/convex-auth'

function Root({ children }: { children: React.ReactNode }) {
  return (
    <AppProviders authProvider={ConvexAuthDefaultProvider}>
      {children}
    </AppProviders>
  )
}
```

Paths are relative to `src/`. Omit `authProvider` for a plain, unauthenticated Convex
app — and then delete the sign-in backend with it.

### Bring your own

A project needing Better Auth (`@convex-dev/better-auth`, crossDomain, Convex ≥ 1.25),
SSO or MFA implements `AuthProvider` and passes it to `<AppProviders>`; the rest of the
client wiring is unchanged.

```tsx
import { AppProviders, type AuthProviderProps } from './providers'
import { MyAuthProvider as BackingProvider } from './my-auth'

function MyAuth({ client, children }: AuthProviderProps) {
  return <BackingProvider client={client}>{children}</BackingProvider>
}

<AppProviders authProvider={MyAuth}>{…}</AppProviders>
```

The backend is Convex Auth too, so replacing auth replaces both halves:
`src/auth/convex-auth.tsx` and the sign-in screens' wiring (`src/auth/usePasskeyBackends.ts`,
`PasskeyOffer.tsx`, `AccountPasskeys.tsx`, and the `/login` route that hosts them), and every `convex/` module built on `@convex-dev/auth` — `auth.ts`,
`auth.config.ts`, `http.ts`, `otpRedeem.ts`, `passkeys/provider.ts`, the `authTables` spread in `schema.ts`,
`getAuthUserId` and `invalidateSessions` in `gates.ts`, the library tables
`memberRemoval.ts` walks, and the `authRateLimits` prune in `crons.ts`. The
specification's invariants still bind whatever takes their place.
