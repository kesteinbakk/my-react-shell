---
title: Sign-in identity
summary: >
  Sign-in with Convex Auth in which a login field writes a challenge keyed on the
  address and never an identity, neither path can be used to learn who has an
  account, and a code cannot be brute-forced — and what changes when the proof of
  control comes from an OAuth provider instead of a mailed code.
status: approved-pending
area: auth
applies_to: >
  Any app whose sign-in runs on `@convex-dev/auth`, across two axes: the membership
  model (**open** or **closed**) and the sign-in mechanism (a **one-time code**, an
  **OAuth / social provider**, or both). The invariants under *The one question this
  spec does not answer* hold on every combination; everything else is a narrowing and
  says so in bold where it starts. Sections marked **Closed membership only** describe
  the answer where a person is created by an operator rather than by signing up.
  *OAuth and social providers* is the mechanism narrowing: most of the one-time-code
  machinery drops out there, and a live account-takeover default takes its place.
last_updated: 2026-09-25
---

# Sign-in identity

## Summary

**A login field writes a challenge, never an identity.** What somebody types into a
public sign-in box is an unproven claim. The record it may create is a short-lived
challenge keyed on the address string — the identifier as typed, a hashed single-use
secret, an expiry — and a row in the table that decides authorization appears only
once control of that address has been proved. Neither the request path nor the
redemption path can be used to learn who has an account, and a code cannot be
brute-forced. That much holds whatever the app's membership model is.

This has to be stated because `@convex-dev/auth` does the opposite by default. For
an e-mail or phone provider, `signIn` runs `createVerificationCode`, which **inserts
a `users` row, an `authAccounts` row and the code before it calls the provider's
`sendVerificationRequest`**. An eligibility check placed in the send callback — the
intuitive place — stops the mail and nothing else: the rows are already committed,
one per (login page × address) ever typed, with no state that says the person never
proved anything. The industry standard (Auth.js, Clerk, Firebase, Auth0, Okta) is no
identity row before proof, and where a record exists earlier it is a *challenge*
keyed on the address, never a user.

A second library property has to be stated too: **its failed-attempt limiter does
not bound code guessing.** It counts only failures that name an e-mail, and only on
the paths that return rather than throw — so a guess posted with no e-mail is never
counted and never consumes the code. Redemption has to go through the app as well.

This is the contract, and it exists so that no project meets those two defaults on its
own: a project that wires sign-in from the library alone closes them its own way, or not
at all, and nothing in the library says they are open. This scaffold's `convex/`
implements it — the credentials-only shape, described in
[`auth.md`](../guides/auth.md) — so a project copied from here starts with it in place.

**Closed membership only — see the next section.** `users` holds real users of the
app and nothing else. One row per person, created by **registration** — an admin's
deliberate act on a registry screen, or an operator's from the CLI — and never by
anything typed into a sign-in field. Sign-in *finds* a row; it cannot create one.

## The one question this spec does not answer

**Is membership open or closed?** That is a product decision, and this specification
does not make it. Answer it before writing a line of `convex/auth.ts`, because the
two answers put the `users` insert in different places:

- **Closed** — a person exists in the app before they can sign in, created by an
  operator or an admin on a registry screen. Redemption **finds** a row; an address
  nobody registered never gets a code. Every section below marked *Closed membership
  only* is this answer worked out.
- **Open** — anyone may sign up. Redemption **creates** the row, at the moment the
  code matches and not one step earlier. The request step still writes nothing but a
  challenge.

What does **not** change with the answer:

- **No identity row before proof of control of the address.** The insert happens at
  redemption or later, never at request.
- **The pre-proof record is a challenge keyed on the address string** — not a user,
  not a user-shaped row with a flag on it.
- **Every table the login surface can grow is named**, each with a retention rule
  and a prune written in the same change that introduces it. "Nothing to sweep" is
  an enumerated claim, not an assumption.
- **The unauthenticated send endpoint is rate-limited on its own terms.** A
  per-address budget alone bounds nothing — the attacker picks the addresses.
- **The request endpoint returns one information-free result on every branch.**
- **Authority comes from the app's own row, never from which provider signed the
  session in.** That is what makes cross-provider linking a convenience rather than
  an escalation.
- **Erasure is one path**: one delete that takes the row and everything keyed on it.

That list is the general rule in
[`../guides/read-by-all/code-craft.md`](../guides/read-by-all/code-craft.md)
§ *A login field writes a challenge, never an identity*, which is model-neutral and
is where this specification is derived from. Everything past it here is either the
`@convex-dev/auth` mechanics that rule runs into, or one of the two answers above —
and an answer is a narrowing, marked as one.

**Do not copy another project's `convex/auth.ts` without first checking which answer
it was written for.** The two files look alike and differ in the one line that
decides whether a stranger can become a user.

## How it works

### Six records, six tables — and the library's own

| Record | What it is | Table | Written by | Lives |
|---|---|---|---|---|
| **Identity** | a real person of the app | `users` | registration (closed) · redemption (open) | until erased |
| **Challenge** | the one-time code somebody asked for at an address | `authAccounts` + `authVerificationCodes` (the library's), or a table the app owns | the code request — for a registered address only, under closed membership | the code's lifetime; deleted on redemption |
| **Attempt** | what somebody typed into a sign-in field, and what became of it | `signInAttempts` | every request and every redemption | a fixed retention, pruned by a cron |
| **Request** | a code request waiting for its decision, handed to the scheduler by its id | `signInRequests` | every request, where the request path is branch-free and schedules by id ([Constant shape](#constant-shape-and-what-it-protects)) | seconds; deleted by its decision, pruned past a short retention whatever became of it |
| **Ticket** | proof that a request or a redemption came through the app's own action | `signInTickets` | the app's sign-in actions | seconds; consumed on use, pruned |
| **Caller count** | how many code requests one caller IP key made in a window — the per-IP ceiling | `signInIpCounters` | every request, before it is recorded or scheduled | its window; pruned once the window has passed |

Every table the login surface can grow is named, and each has a prune: the library
also writes `authRateLimits` (one row per identifier a failed redemption named) and
`authVerifiers`. `authRateLimits` deserves its own line — it is inserted on failure
and deleted only by a later success, so a stranger grows it and nothing prunes it by
itself. That prune is the app's, in every design. The request table is stranger-grown
too, and unlike the attempt record it is not aggregated — one row per call — so what
bounds it is its decision, which deletes the row, and a prune by age; like every table
keyed on what was typed, the erase path walks it by address.

### Sign-in goes through the app's two actions

The client calls `auth:signIn` for one thing only — the library's own silent token
refresh. Requesting a code and redeeming it both go through an action the app owns,
and the library is made to refuse either step when it did not.

**Requesting a code**

1. **The form validates the address** — no `noValidate` on the form, so the
   browser's e-mail check runs — and the server normalises (trim, lowercase)
   and validates the shape again.
2. **The client calls `requestSignInCode({ email, … })`**, a public,
   unauthenticated action, allowlisted as such wherever the project pins its
   unauthenticated set — and if that pin is a source scan, the scan must match
   the action builder, not only query and mutation builders.
3. **The request is decided in constant shape.** The decision records the attempt,
   then refuses when the address is malformed, over its send budget, or — under closed
   membership — registered to nobody or to an inactive person. On a hit it mints a
   ticket and **schedules** the send, so nothing the caller waits on awaits the mail
   provider. Where the decision runs is set by the latency mechanism in [Constant
   shape](#constant-shape-and-what-it-protects): behind the scheduler, handed over by
   an action that returns before anything is decided, or inside the action, awaited and
   padded to a fixed floor. Every branch returns the same information-free `null`, and
   nothing thrown behind the boundary becomes an error response: a send that fails is a
   `send-failed` attempt row, and a scheduled decision that throws is a failed job.
   A failure to mint the ticket is the one thing not swallowed into "proceed
   anyway": it refuses.
4. **The library asks the app for the user.** `callbacks.createOrUpdateUser`
   replaces the library's user handling entirely — with it defined, the library
   never inserts into `users` on its own. It is called before the account and code
   inserts, and all of it runs inside one `auth:store` mutation, so a throw leaves
   nothing behind — by atomicity, not by ordering. What the callback may *do* is
   where the models part: look a row up (closed), or refuse outright and keep the
   request out of the library altogether (see
   [Request without a library write](#request-without-a-library-write)).

**Redeeming a code**

5. **The client redeems through `useAuthActions().signIn`.** The callback runs again
   on redemption and demands the ticket there too, so a caller who posts a code
   straight at `auth:signIn` cannot mint a session even holding a valid code. Failed
   redemptions are counted in **the app's** layer, per address. Codes are at least
   eight digits. A redemption path shaped as an app action that returns tokens to
   the client cannot install a session by any supported means — the constraint, and
   what to do instead, is in
   [Request without a library write](#request-without-a-library-write).

### The callback's contract is a closed set

**Closed membership only.** The exactly-one-or-throw lookup below *is* the closed
contract; under open sign-up the request-time callback is an unconditional throw,
because the request step never asks the library for a user at all.

- `type` is `email` / `phone` → require and consume the ticket for the
  normalised identifier, or throw; then an **indexed** lookup of `users` on the
  normalised identifier, `.take(2)`, anything but exactly one row → throw;
  return its id.
- `type` is `verification` → require and consume the ticket, or throw; return
  `existingUserId`, throw when it is null; stamp the verification time; stamp
  the attempt row best-effort — a missing attempt row never fails a sign-in, a
  missing `users` row always does.
- **Every other `type` → throw.** No default branch, no insert.

The lookup must be exact because the library **re-points an existing account's
`userId`** to whatever the callback returns: an ambiguous match would move a
live account from one person to another. So the identifier column is stored
normalised, one normaliser serves the registration write and this read, and
registration refuses an identifier another row holds.

### The ticket

A `signInTickets` row keyed on the normalised identifier (and the side, in an app
with more than one login page), minted only by the app's own actions, single-use —
deleted inside the callback in the same transaction that consumes it — with a
lifetime of seconds and a prune. The check is positive: *no ticket → throw*, never
*if a ticket exists, delete it*.

**It is not an eligibility check, so it is not closed-model machinery.** What it
enforces is *the app's action ran*, which is orthogonal to who may become a user. It
is **required in either model whenever the library's own e-mail or phone provider is
registered**, because `auth:signIn` is then a second, fully functional front door to
the code-request flow: a caller who posts an address straight at it reaches
`createVerificationCode`, and gets the library's writes and the mail having passed
none of the app's gates. The ticket is what makes the library refuse a step the app
did not start.

It is **unnecessary — and the weaker mechanism — when the request step never enters
the library at all**. There is no second front door to close: with no e-mail or
phone provider registered, `auth:signIn` has no code-request path to reach. Guarding
a door is worse than not building it.

### What it guarantees

- **No row from a visitor** — nothing in `users` or `authAccounts` from an address
  nobody proved control of, on the UI path or the direct one. *Closed membership
  only in this form*: under open sign-up the equivalent guarantee is narrower and
  exact — no row **before** the code matches.
- **One person, one row.** Registration refuses an address another row holds;
  the callback keys on the normalised address; a second provider links a second
  account to the *same* row.
- **No enumeration oracle on either path** — the same information-free value on
  every branch, and a direct `auth:signIn` call holds no ticket and is refused
  identically whether or not the address is known. What that is protecting, and
  which half of it survives open sign-up, is below.
- **A code cannot be brute-forced.** Redemption without a ticket mints nothing;
  with one, failures are counted per address in the app's own record.
- **Authority comes from the `users` row, never from the provider.** Nothing
  keys a right on which provider signed the session in — that is what makes
  cross-provider linking a convenience and not an escalation.
- **Bounded on its own terms**: a per-address send budget, a deployment-wide
  ceiling on sends per window, *and* a per-IP ceiling on requests; the attempt
  record is bounded structurally (below). The caller's IP is on the action's own
  context (`ctx.meta.getRequestMetadata().ip`), so the per-IP ceiling needs no
  HTTP action — and an HTTP front end would not hold it, because the public
  action can be called around it.
- **Erasure is one path**: delete the `users` row and every library row keyed on
  it (accounts, sessions, refresh tokens, codes) and the person's preferences.

### Constant shape, and what it protects

Under closed membership the request endpoint is protecting a fact: *this address is
a member*. Both halves of the defence serve that one fact — the same return value on
every branch, and the same latency, so the branches cannot be timed apart.

**Constant latency never comes from balancing the branches.** Equalising the work
is not achievable: each refusal does strictly less than the next, the hit does
strictly more than all of them, and levelling them means running the registry lookup
against a garbage string and writing a challenge row for every probe — more surface,
and a stranger's address put into retention on refusal. Two mechanisms work, each
with a cost, and the code names the one it uses:

- **A branch-free action.** The public action reads nothing about the address and
  decides nothing about it: it hands the request to `ctx.scheduler.runAfter(0, …)` and
  returns, and the whole decision runs behind the scheduler. (The per-IP ceiling is the
  one check that may run before the hand-off: it reads only the caller's own counter,
  keyed on the caller's IP and never on the address, so all it can tell a caller is
  how many requests they made themselves.) Latency is independent of every branch **by
  construction**, and a later reader cannot erode it by adding a branch. What it
  costs depends on what the scheduler is handed, because the scheduler persists its
  arguments in `_scheduled_functions`, a system table whose retention the app does
  not control and its erase path cannot reach:
  - **Scheduled by address**, **every** address anybody types — a stranger's
    included — lands in that table.
  - **Scheduled by an app-owned row id**, none does. The request path inserts a
    short-lived request row holding the address and schedules the decision with the
    row's id; the decision reads the row back and deletes it, and hands the send on
    the same way — as the id of the row that authorised it, never as the address. The
    price is that row: one more table the login surface grows, with its own
    retention, prune and place in the erase path's address walk. It is inserted on
    every request and never upserted, because an upsert reads first, and *a row for
    this address already exists* is a fact about somebody else.

  Either way, what remains under a flood is the scheduler queue, not an action
  permit. The action holds its permit only for the hand-off, but every request is one
  scheduled job until it is decided, and the platform runs a fixed number of those at
  once — 8 on Convex Free and Starter. A flood that outpaces that builds a first-in,
  first-out backlog: every legitimate code waits behind it, the wait outlasts the
  flood, and, sustained, the backlog reaches the deployment's cap on outstanding
  scheduled functions, after which nothing in the deployment can schedule. What
  bounds it is the per-IP ceiling, checked before the hand-off so a refused request
  never becomes a job — not a return to deciding on the request path. A flood spread
  across many caller keys is the residual.
- **A fixed floor.** The action awaits its decision and then sleeps out the rest of
  a fixed deadline before returning. Nothing new is stored. The property holds
  **only while every branch finishes inside the floor**: the branch that overruns it
  — most likely the hit, which does the most work — is timeable again, and lowering
  the floor toward measured request time gives the oracle back quietly. Every real
  sign-in pays the floor. **And the sleeping action holds a concurrent-action permit
  for the whole floor.** That pool is deployment-wide — 64 on Convex Free and Starter
  — and shared with HTTP actions and with the library's `auth:signIn`, through which
  every client refreshes its session. A few dozen requests a second keep it full, and
  sign-in and session refresh then stop across the deployment; without the floor the
  same starvation would take 10–20× the call rate.

**Open sign-up narrows the fact; it does not remove one.** *This address already has
an account here* is still a fact, and it is the ordinary account-enumeration leak
that mature open-signup products answer uniformly for too. What makes the relaxation
safe is narrower and exact: **the open request path never consults registration
state.** Registration happens at redemption — which is why `not-registered` and
`inactive` are marked closed-only in [the attempt record](#the-attempt-record) — so
there is no lookup, no branch, and nothing to time. The relaxation is therefore
conditional, and this is its whole extent: **constant latency may be dropped for the
branches the open path does not have, and must be kept across the branches it does
have.** `throttled` is one it has. Dropping the latency there reopens the budget
probe with a stopwatch — `throttled → short-circuit, return` against `not throttled →
write the challenge, hand off to the scheduler, return` are the same response and
measurably different work — and suppression has the identical structure. In both
models the send stays behind the scheduler, which keeps the mail provider's latency
off the request path, and whichever latency mechanism above is in use stays in
force across the branches that remain.

**An open request path that starts reading registration state gives the relaxation
back.** Somebody will want to send *welcome back* rather than *confirm your address*.
That read is the oracle, restored in an app whose contract says timing does not
matter here — so either the path does not read, or constant latency returns in the
same change.

**Constant shape stays**, in both models, for a different reason, and the reason has
to be stated or it gets dropped along with the latency. A differentiated response
turns the endpoint into a **budget probe** — *am I throttled yet?*, answered for
free — and into a **suppression-list oracle**: a distinct "this address is blocked"
reply is how a decision made about a person leaks to that person, and to anyone else
who types their address. Every branch returns the same result, including the branches
that exist only in the open model.

### Registration is where `users` is written

**Closed membership only.** The `users` row is the person's registration: normalised
address, name, and their standing in the app — role, active flag, and whatever the
app's principal model needs (a company link for an external contact, an admin flag
for staff). The authorization wrappers resolve a principal from that row. An app
that keeps a separate registry table beside `users` keeps it keyed on `users._id`
and never lets it hold an address `users` does not. A dev-only sign-in provider
obeys the same rule: it looks a registered person up and provisions nothing, because
dev is where the structural tests run.

### The attempt record

Keyed on (normalised identifier, outcome, window) with a `count`, so a flood of
one string is one row growing a counter; the stored identifier is capped in
length. Outcomes: `sent` · `invalid-address` · `not-registered` · `inactive` ·
`throttled` · `send-failed` · `redeem-failed` — `not-registered` and `inactive` are
closed-membership outcomes and have no open-model equivalent. A verification stamp
is patched onto the `sent` row on redemption. Admin-only to read — a typed address
is personal data. Retention is declared with the table and enforced by a cron; the
per-address send budget counts `sent` rows in the window, so no second send-log
table exists.

### What the library fixes, and what stays yours

- The table name `users` is the library's — `getAuthUserId`, `authSessions.userId`
  and `authAccounts.userId` are typed `Id<"users">`, and the insert is
  hard-coded. Its *meaning* is the app's.
- `createOrUpdateUser` and `afterUserCreatedOrUpdated` are **mutually
  exclusive**: the after-hook runs only when the callback is absent. Any stamping
  an app did in the after-hook moves into the callback.
- **`callbacks.beforeSessionCreation` is the seam that runs inside the transaction
  that writes the session**, and this contract does not wire it. It is called at
  `dist/server/implementation/sessions.js:41`, immediately before the
  `ctx.db.insert("authSessions", …)` on `:46`, it refuses by throwing, and it is
  **not** mutually exclusive with `createOrUpdateUser`
  (`dist/server/types.d.ts:201-206`; its own docstring offers a banned-user check as
  the example). On a pure-`ConvexCredentials` shape it is also the only one of the
  library's four callbacks a sign-in reaches at all — `handleCredentials`
  (`dist/server/implementation/signIn.js:102`) calls `authorize` and then `callSignIn`
  and nothing else — which is exactly what makes it tempting as the membership gate.
  It is still not one. It adds nothing `authorize` has already checked; it does not
  run on token refresh, which reuses the session row and re-enters no callback
  (`dist/server/implementation/mutations/refreshSession.js` calls
  `generateTokensForSession`, never `createSession`); and a second refusal point
  duplicating the first reads as load-bearing when it is not. Liveness on every call
  is the authorization wrapper's job, checked against the `users` row, not a
  sign-in-time check's.
- The library writes `authAccounts`, `authVerificationCodes`, `authRateLimits`
  and `authVerifiers` itself; the app decides only whether it may, and prunes
  what it leaves. Never write those tables' rows yourself.
- **The structural tests use the input that would succeed if the gate were
  missing**, and they reach the library through the test harness rather than through a
  client. Under closed membership that input is a *registered* address with no ticket,
  driven at the library's `store` mutation: it throws and leaves `users`,
  `authAccounts` and `authVerificationCodes` at their prior counts; a *valid* code
  with no ticket mints no session; `auth.ts` contains no `afterUserCreatedOrUpdated`
  and no `ctx.db.insert("users"`. A test with an *unregistered* address proves
  nothing — it passes with the ticket check missing. Under open sign-up the same
  discipline picks a different input: an address that *would* become a user, driven
  at the library directly, must leave `users` unchanged until a matching code is
  redeemed.
- **`store` is not a public front door, and the test above is not a claim that it
  is.** It is `internalMutationGeneric`
  (`dist/server/implementation/index.js:300`), so nothing a browser can send reaches
  it; `convex-test` can call it, which is what makes the assertion writable at all.
  What it pins is that the callback refuses — not that a stranger could have asked.
  The surface `convexAuth` and `auth.addHttpRoutes` actually expose is exactly
  `auth:signIn` (`index.js:253`), `auth:signOut` (`:290`), `auth:isAuthenticated`
  (`:310`) and the two `.well-known` routes (`:114`, `:131`), with
  `/api/auth/signin/*` and `/api/auth/callback/*` added only when an OAuth or OIDC
  provider is registered (`:144`). Every test about what an attacker can do is
  written against those, from the arguments a caller may pass.

### Anti-patterns this replaces

- An eligibility check inside `sendVerificationRequest` — runs after the writes.
- A `throw` in `afterUserCreatedOrUpdated` as the gate — aborts the write, but
  the client sees the error, so the login page becomes an enumeration oracle.
- **A cron that deletes never-verified `users` rows.** The objection is not that
  sweeping is wrong — it is that a design needing a sweep has already put a
  non-person into the table that decides authorization. Every reader now has to
  carry a "verified" filter, and one missed filter is a live account for an address
  nobody proved. Open sign-up makes it worse, not better: there is no separate
  registry to fall back on, so a false positive deletes a real person's account and
  everything keyed on it, rather than an index row that can be rebuilt.
- **An index on the challenge's code hash.** It is what makes a bare `?code=`
  redeemable: with it, a redemption naming no address still finds a row. Key and index
  the challenge on the normalised address alone, and the lookup structurally requires
  the address — a code on its own has nothing to look up. Every implementation that
  has the index ends up defending it with a comment instead, and the comment is what
  the next reader simplifies away.
- Trusting `signIn.maxFailedAttempsPerHour` to bound code guessing.
- `noValidate` on a login form with no server-side shape check.
- A directory built by reading the `users` table and deduplicating by address.
- A ticket check written as *if there is a ticket, consume it*.

## Request without a library write

The library's shape is why the two models diverge at all, so it is worth stating
exactly. All of this is `@convex-dev/auth` **0.0.94**; paths are relative to the
installed package.

- **With an e-mail provider, a code cannot exist without a `users` row.**
  `createVerificationCodeImpl` calls `upsertUserAndAccount(...)` **unconditionally,
  before** `generateUniqueVerificationCode(ctx, accountId, …)` —
  `dist/server/implementation/mutations/createVerificationCode.js`. The code row is
  keyed on `accountId`, so the `users` + `authAccounts` pair exists first by
  construction, not by an ordering that could be rearranged.
- **The callback cannot decline politely.** `createOrUpdateUser` must return
  `Id<"users">` — no null, no sentinel union — `dist/server/types.d.ts`. Its only
  way to refuse is to throw, which aborts the whole `auth:store` mutation.
- **A sentinel row is possible, at a price.** At redemption `createOrUpdateAccount`
  re-points `authAccounts.userId` to whatever the callback returns —
  `dist/server/implementation/users.js` — so a design may hand back a placeholder at
  request time and the real row at redemption. The cost is one non-person row in
  `users` for the challenge's lifetime, plus an `authAccounts` sweep.
- **`ConvexCredentials` reaches a session without touching any of those tables.**
  `ConvexCredentials` → `handleCredentials` → `callSignIn` reaches `authSessions`
  **without touching `users`, `authAccounts` or `authVerificationCodes`** —
  `dist/providers/ConvexCredentials.d.ts`, `dist/server/implementation/signIn.js`,
  `dist/server/implementation/mutations/signIn.js`. The app owns the challenge table
  and checks the code inside `authorize`. This satisfies the invariant with no
  sentinel and no sweep — **and it serves the closed model too**: look the row up
  inside `authorize` and refuse there.

  **`createOrUpdateUser` is not called at all on this path** —
  `dist/server/types.d.ts:143-144`, verbatim: *"For 'credentials' providers, the
  callback is only called when `createAccount` is called."* So on a pure-credentials
  shape the membership decision belongs inside `authorize`, which is the only app code
  the sign-in runs; the callback stays defined solely to keep the library's default
  user handling — and the [account-takeover default](#the-account-takeover-default)
  inside it — unreachable if a provider is ever added. A membership gate written into
  the callback here gates nothing, and nothing says so: the file typechecks, sign-in
  works, and the check never executes. Read the library's call order before believing
  a gate is in force — in the e-mail shape the intuitive placement
  (`sendVerificationRequest`) runs after the writes, and here the intuitive placement
  (`createOrUpdateUser`) does not run.
- **Tokens can only be installed by the library's own client hook.**
  `useAuthActions().signIn` is the only exported way — `setToken` is not exported;
  `dist/react/index.js` exports `useAuthActions`, `useConvexAuth`, `useAuthToken`
  and `ConvexAuthProvider`, and nothing else. **So a `redeemSignInCode` shaped as an
  app action that returns tokens to the client has no supported way to hand the
  session over.** Projects that shipped that shape worked around it by writing the
  library's `localStorage` keys directly, which is coupling to library internals:
  undocumented, unversioned, and silent when it breaks. A redemption path either
  goes through `useAuthActions().signIn` — with a credentials provider whose
  `authorize` does the app's checking — or it does not install a session.
- **`authRateLimits` never prunes itself.** It is inserted by `recordFailedSignIn`
  and deleted only by `resetSignInRateLimit` on success —
  `dist/server/implementation/rateLimit.js`. One row per identifier a failed
  redemption named, and a stranger picks the identifiers, so it is stranger-growable
  in every design and never self-pruning. It gets a retention rule and a prune like
  every other table the login surface can grow.

## What bounds the tables

**Closed membership bounds itself.** An address nobody registered gets no code, no
mail and no row, so the send budget is a courtesy limit sitting on top of a gate
that already holds.

Open sign-up has no such gate. A `users` row there costs one delivered e-mail plus
one redemption, which means **the mail budget is the `users` budget** — whatever
bounds sending is what bounds the table, and nothing else does.

- **A per-address budget and a cooldown between sends** — a few sends per hour per
  address and a minimum interval, so one address cannot be used to mail-bomb a
  person who never asked.
- **A deployment-wide ceiling per window** — and say plainly what it is: a self-DoS
  lever. Once it trips, nobody can sign in. That is why tripping it has to alert a
  human rather than quietly refusing everybody until somebody notices.
- **An operator alert at half the daily ceiling.** Not decoration, and not optional:
  it is the whole early-warning system, and it is also the **trigger condition** for
  the bot gate below. Without it the first evidence of abuse is a member saying the
  code never came, by which point the budget is spent.
- **A sending identity that is not the mailbox the business answers on** —
  `no-reply@<domain>` at the domain already verified with the mail provider. The blast radius of a reputation problem on an open
  door is not sign-in — it is whatever address the business actually corresponds
  from, and bounces accrue against the identity, not the feature.
- **A bot gate — but not yet, and this is a decision rather than a deferral.** A
  server-verified, fail-closed challenge is the only measure that raises the
  attacker's cost *per distinct address*; everything above is per-address or
  per-deployment, and a script spreads across addresses. It is still the right
  answer to reach for **once the alert above fires**, and the wrong one to build
  before it, for three reasons that hold on every project of this size:

  1. **The deployment ceiling is already the bound, and the gate barely moves it.**
     At a ceiling of a few hundred sends a day, a challenge sized to cost a reader a
     fraction of a second costs an attacker a couple of minutes of CPU to exhaust the
     whole day. That is not a different order of magnitude from free.
  2. **Real bots drive real browsers**, and solve a browser challenge like anybody
     else. What a gate stops is the naive script, which the cooldown and the
     per-address caps already stop.
  3. **It is security code, and under a shared contract it is copied everywhere at
     once.** An unaudited gate in five repositories is a worse exposure than the
     traffic it was built for.

  When it does land: server-verified, because a client-side score is a suggestion;
  fail-closed, because a gate that admits the request when the verifier is
  unreachable is not a gate ([code-craft](../guides/read-by-all/code-craft.md) §
  *Auth and access checks fail closed*). A hosted challenge needs no npm package —
  its server half is one `fetch` — so **a bot gate is a decision, not a dependency**,
  and must not be queued behind an approval it does not need.
- **Retention on unredeemed challenges.** A challenge whose code has expired serves
  no further purpose and is an address a stranger typed. It is deleted on a schedule
  declared with the table.
- **A dormancy rule on `users`** — the one with no closed-model equivalent. A row
  created by open sign-up is a **real, verified person**: they proved control of the
  address. It can never be swept as junk, however long it has been idle and however
  obviously the account was a one-off; "delete the ones that never came back"
  deletes people. So the table needs a stated retention of its own — how long a
  dormant account is kept, what warning precedes deletion, and what goes with it.

Convex's own guidance
([`stack.convex.dev/rate-limiting`](https://stack.convex.dev/rate-limiting)) rejects
IP as the primary key for limits like these, because real users share virtual IPs. A
per-IP ceiling is a coarse backstop, never the key the budget is kept on.

## Mail deliverability is a security property

Under open sign-up the sign-in mail goes to addresses nobody vouched for, which puts
the mail system inside the attack surface. The failure that matters is not a bounced
message: it is **bounce or complaint rate crossing the provider's threshold and the
sending domain being suspended, so nobody can sign in at all.** An attacker who can
make the app send to a few thousand invalid or hostile addresses takes sign-in
offline without touching the app.

- **Consume the provider's bounce and complaint webhook.** Hard bounces and
  complaints land in a suppression table, and every send consults it first. Without
  that loop the app keeps mailing the very addresses that are destroying its
  reputation.
- **Send from `no-reply@<domain>`**, never the mailbox anyone answers from — one
  constant, no DNS. A dedicated subdomain with its own SPF, DKIM and DMARC is the
  upgrade once a door earns it (more members, a domain drawing attention): it stops a
  reputation hit on sign-in mail reaching the organisation's ordinary mail, and a
  provider bills it as a separate domain, which a small door's volume does not justify.
- **Name the context in the mail** — "someone asked for a sign-in code for this
  address at …; if that wasn't you, you can ignore this". Complaint rate is the
  metric that gets a domain suspended, and an unexplained code mail to somebody who
  did not ask is exactly what gets marked as spam.
- **Send nothing but the code to an unverified address.** No welcome mail, no
  confirmation, no opt-in. Until the code is redeemed the address is an unproven
  claim and the only legitimate message is the challenge itself; anything more turns
  the endpoint into a way to send arbitrary-looking mail to third parties from the
  app's own domain.

A closed allowlist needed none of this, because every address had already been
entered by an operator and the app never mailed a stranger.

## OAuth and social providers

**OAuth / social sign-in only.** This is the spec's other axis. Everything above
assumes the proof of control is a code the app mails; when it is a provider's
authorization response instead, most of that machinery drops out and one new defect
takes its place. The membership fork is orthogonal — both answers read this section,
except where a paragraph says otherwise. All of it is `@convex-dev/auth` **0.0.94**
with `@auth/core` **0.41.1**; paths are relative to the installed packages.

### The invariant holds by construction, and most of this spec drops out

The `users` row is written from
`dist/server/implementation/mutations/userOAuth.js:26`, and that line is reachable
only after `handleOAuth` has validated the authorization response, exchanged the code
at the provider's token endpoint and fetched the profile:
`dist/server/implementation/index.js:203-216` → `userOAuth.js:26` →
`dist/server/implementation/users.js:2-6`. The insert happens **at** proof of control,
not before it. Nothing is written about an address somebody typed, because nobody
types an address.

So, plainly: **the ticket, the attempt record, the challenge table, the bot gate and
the whole of [Mail deliverability is a security
property](#mail-deliverability-is-a-security-property) drop out.** They exist to buy
back a guarantee the mailed-code flow gives away at the request step; OAuth never
takes it away. An app offering both mechanisms needs all of it on the code path and
none of it on the OAuth path — not a single shared gate that half-applies to each.

The model-neutral list under [The one question this spec does not
answer](#the-one-question-this-spec-does-not-answer) still holds here, unchanged:
authority comes from the app's own `users` row and never from which provider signed
the session in, every table the login surface can grow is named with a retention rule
and a prune, and erasure is one path. The ones this mechanism changes the answer to
are worked out below.

### The account-takeover default

**This is the most important thing in this section.** Out of the box,
`@convex-dev/auth` links a new OAuth account to an existing `users` row **on an
unverified e-mail address**, for Google and Facebook alike —
`dist/server/implementation/users.js:21-27`:

```js
const emailVerified = profileEmailVerified ??
  ((provider.type === "oauth" || provider.type === "oidc") &&
   provider.allowDangerousEmailAccountLinking !== false);
const shouldLinkViaEmail = args.shouldLinkViaEmail || emailVerified || provider.type === "email";
```

Two steps make it fire. `allowDangerousEmailAccountLinking` is undefined unless the
app sets it, and `undefined !== false` is **true** — so the fallback resolves to
`true` for every `oauth`/`oidc` provider. And `profileEmailVerified` is never there to
override it: Google ships no `profile()` at all, so `normalizeOAuth` substitutes
`defaultProfile` (`dist/server/provider_utils.js:78-85`, installed at `:115`), which
keeps only `id` / `name` / `email` / `image`; Facebook ships its own `profile()`
(`@auth/core/providers/facebook.js`) returning those same four fields. Either way the
provider's `email_verified` claim is stripped before the callback sees it,
`profileEmailVerified` is `undefined`, and the fallback decides.

`shouldLinkViaEmail` then routes the sign-in through `uniqueUserWithVerifiedEmail`
(`users.js:30-32,90-97`) — an index lookup on `users.email`, filtered to rows carrying
an `emailVerificationTime`. The same fallback stocks that index: a row created through
Google was stamped `emailVerificationTime` at creation by this identical line
(`users.js:22-24,57`). One default both marks the victim's row as verified and
authorises the attacker's link to it.

**The attack.** The victim signs up with Google as `x@gmail.com`. An attacker creates
a Facebook account presenting `x@gmail.com`, signs in with it, and the new
`authAccounts` row is attached to the victim's `users` row — the attacker now holds a
session as the victim, with whatever authority that row carries. Facebook asserts
nothing about the address: its profile returns `id` / `name` / `email` / `image` from
`graph.facebook.com/me?fields=id,name,email,picture`, and its own docstring warns the
address may be absent entirely.

All of that is the library's *default* user handling (`users.js:7-89`), reached only
when `callbacks.createOrUpdateUser` is undefined (`users.js:14-20`). Defining the
callback replaces it wholesale — which is why the rule is a callback and not only a
provider flag.

**The rule: never key account linking on an address nobody has verified.** The defect
above is not that an address was used — it is that an address *no provider vouched for*
was trusted, because the library's fallback manufactures the verification claim it then
relies on. Both halves close it, together:

- Set `allowDangerousEmailAccountLinking: false` on every OAuth and OIDC provider.
  Alone this only removes the fallback — so it is necessary and not sufficient.
- **And** define `createOrUpdateUser`, which replaces the library's user handling
  wholesale and is therefore the only place the decision is actually yours. Key the
  account on `(provider, providerAccountId)`: the library has already done that lookup —
  `existingUserId` is derived from the `providerAndAccountId` index on `authAccounts`
  (`userOAuth.js:15-18` → `users.js:3,13`).

**Whether that callback may also adopt an existing row on a matching address is a
separate decision, and it is legitimate — under one condition.** Adoption requires proof
on **both** sides: the existing row carries an `emailVerificationTime` your own
`profile()` stamped from a claim the provider actually makes, *and* the incoming profile
carries the same. A provider that asserts nothing about the address (Facebook; Microsoft
Entra, which publishes no verification claim at all) can never satisfy it, which is
exactly the attack above, refused.

**Why the condition is not optional.** Adoption joins two `authAccounts` rows to one
`users` row, and **either door then opens that account**. So adopting on a matching
address alone lets an unverified claim planted *first* be absorbed by the real owner's
later, genuine sign-in — handing the planter a live door into the account the proof
belonged to. The claim never has to be true; it only has to be there first. Two proofs,
or no join.

**The cost, stated honestly, is now conditional rather than universal.** An app that
declines adoption — or one whose providers cannot verify — gives a person who uses two
buttons two accounts, with nothing joining them and no way to merge them. That remains
the right trade wherever the condition above cannot be met, because the alternative is
not "one account": it is an address anybody can claim being an escalation path into
somebody else's.

**Closed membership inherits a sharper version of this.** There the address the
provider asserts is the *eligibility* key, matched against the registry, so a provider
that does not verify it hands out access to a registered person's account rather than
creating a stray one. Under closed membership a provider is usable as the sole factor
only if the app's own `profile()` passes through a verification claim the provider
actually makes — Google's `email_verified` — and the sign-in is refused when that
claim is false or absent.

### Deliberate linking cannot be built on the callback in 0.0.94

**This is about the *other* answer to that cost, not the one above.** Adoption on two
verified addresses is available and is the ordinary way to avoid the second account.
What cannot be built here is the stronger, address-independent form — let a signed-in
person add a second provider from settings, proving both sides by session rather than by
address. It is the only route open to an app whose providers cannot verify an address,
and it cannot be built through the supported seam in this version. The library
does stash the signed-in session on the verifier
(`dist/server/implementation/mutations/verifier.js:3-6`) and read it back at
`userOAuth.js:26`, but it passes it on only as a parameter of the *default* handler
(`users.js:2-7`, which does not act on it either). **The custom callback's args do not
include it** — `dist/server/types.d.ts:146-179` carries `existingUserId`, `type`,
`provider`, `profile` and `shouldLink`, and nothing about the current session. A
callback therefore cannot tell "a signed-in person is adding a provider" from "a
stranger is signing in".

Building it anyway means re-pointing `authAccounts.userId` from app code — writing a
row in one of the library's own tables, which [What the library fixes, and what stays
yours](#what-the-library-fixes-and-what-stays-yours) forbids. So no settings screen is
designed around provider linking until the library hands the session to the callback.

### What the login surface grows here

The named-tables list shrinks to two. Both are still stranger-growable and neither
prunes itself, so both get a retention rule and a prune written in the same change
that registers the provider.

- **`authVerifiers`** — inserted on every `auth:signIn({ provider })` for an OAuth or
  OIDC provider, before the person has been anywhere near the provider
  (`dist/server/implementation/signIn.js:138` → `mutations/verifier.js:3`), and
  deleted only by a completed callback (`userOAuth.js:28`). `auth:signIn` is public,
  so these rows can be created at any rate with no OAuth involvement at all — and
  every abandoned flow, hostile or ordinary, leaks one.
- **`authVerificationCodes`** — the OAuth code, written at `userOAuth.js:36` with a
  two-minute expiry (`userOAuth.js:4`), deleted on redemption and when the same
  account restarts a flow (`userOAuth.js:29-35`). Closing the tab on the way back from
  the provider leaks one.
- **`authRateLimits`** — and this one is a trap, because the obvious reading of the
  source is wrong. It is tempting to conclude the table cannot be written when no
  e-mail, phone or credentials provider is registered: `rateLimit.js` is imported by
  only `mutations/verifyCodeAndSignIn.js` and
  `mutations/retrieveAccountWithCredentials.js`, and an OAuth redemption sends only
  `code`. **That reasoning is about what the app sends, not about what a caller can
  send, and it is false.** `auth:signIn` is a public action taking `params: v.any()`
  with `provider` optional, and `implementation/signIn.js:13` routes any call carrying
  `params.code` and no provider straight into `verifyCodeAndSignIn` — where
  `identifier = args.params.email ?? args.params.phone` (`:22`) is **caller-chosen**,
  and a code that does not verify reaches `recordFailedSignIn`, which inserts
  (`rateLimit.js:19`). So a stranger grows the table one row per identifier string
  they invent, on an OAuth-only deployment, with no OAuth involvement whatsoever.
  **Keep the prune.**

  The general lesson is worth more than the fact: reason about a public endpoint from
  the arguments an attacker may pass, never from the arguments your own client
  happens to pass. Every structural test here is written that way for the same reason.

**The `users` dormancy rule survives unchanged.** A row created by an OAuth sign-up is
a real, verified person — they proved control at the provider — so it can never be
swept as junk, however idle and however obviously the account was a one-off. It needs
the same stated retention, the same warning before deletion, and the same declared
cascade as in [What bounds the tables](#what-bounds-the-tables).

### Re-stamp the profile on every sign-in

The provider account id is stable; the e-mail address on it is not. People change the
address on a Google account, and Facebook may stop returning one. A `users` row whose
name, address and picture were written once at creation silently rots, and the app
then shows — and mails to — an address the person no longer holds.

So the callback patches the profile fields on **every** sign-in, not only on insert.
It is the same write either way; it gets stated because the natural shape of a
`(provider, providerAccountId)` callback is *find or create*, and that updates nothing
on the find.

### What OAuth does not give you

- **An address in the profile is not permission to send to it.** The person consented
  to share it with the app, which is a different act from agreeing to receive
  anything. Notification or marketing mail stays a separate, explicit opt-in with its
  own legal basis, recorded separately; the OAuth grant is not evidence of it. (The
  sign-in mechanics here send no mail at all, which is what takes [Mail
  deliverability](#mail-deliverability-is-a-security-property) off this path.)
- **There may be no address, or an unverified one.** Facebook's own documentation says
  the address may be missing, and a provider that returns one may not vouch for it. An
  app that needs a usable address decides deliberately which it does — refuse the
  sign-in and say why, or admit the person and ask for an address in-app, verified on
  the app's own terms. What it must not do is store whatever arrived and treat it as
  reachable and proven: an absent value is checked, never defaulted
  ([code-craft](../guides/read-by-all/code-craft.md) § *No silent defaults for absent
  values*).

## Key code

| Symbol | Module | Role |
|--------|--------|------|
| `createOrUpdateUser` | `convex/auth.ts` | The membership answer wherever the callback runs: lookup-only (closed) or an unconditional throw at request (open); consumes the ticket; never inserts at request time. Under OAuth it is also the one place linking is kept off the e-mail address — keyed on `(provider, providerAccountId)`. On a credentials-only shape it is not called at all and the answer lives in `authorize` — [Request without a library write](#request-without-a-library-write) |
| `requestSignInCode` | `convex/signIn.ts` | The public request action: return the same result on every branch. The decision — validate, record, gate, ticket, schedule the send — runs behind the scheduler or inside the action, per the [latency mechanism](#constant-shape-and-what-it-protects) |
| `redeemSignInCode` | `convex/signIn.ts` | The app's redemption path: ticket, count failures — the session is installed through `useAuthActions().signIn`, never by returning tokens to the client |
| `signInAttempts` | `convex/schema.ts` | The bounded attempt record with its retention |
| `signInRequests` | `convex/schema.ts` | The request row a branch-free request path hands to the scheduler by id — deleted by its decision, pruned by age, walked by erasure |
| `signInTickets` | `convex/schema.ts` | One-shot proof that a step came through the front door |
| `signInIpCounters` | `convex/schema.ts` | The per-IP ceiling's counter — one row per (caller IP key, window), keyed on no address and no person, pruned once its window has passed |

## Related

- [`../guides/read-by-all/code-craft.md`](../guides/read-by-all/code-craft.md)
  § *A login field writes a challenge, never an identity* — the model-neutral rule
  this specification is derived from
- [`../guides/auth.md`](../guides/auth.md) — the scaffold's implementation of this
  contract (the credentials-only shape) and the client seam above it
