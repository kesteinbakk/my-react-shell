---
title: Sign-in identity
summary: >
  A one-time-code sign-in with Convex Auth in which `users` holds registered
  people only: a login field can write a challenge and an attempt record, never
  an identity, neither path can be used to learn who is registered, and a code
  cannot be brute-forced.
status: approved-pending
area: auth
last_updated: 2026-09-11
---

# Sign-in identity

## Summary

**`users` holds real users of the app and nothing else.** One row per person,
created by **registration** — an admin's deliberate act on a registry screen, or
an operator's from the CLI — and never by anything typed into a sign-in field.
Sign-in *finds* a row; it cannot create one.

This has to be stated because `@convex-dev/auth` does the opposite by default.
For an e-mail or phone provider, `signIn` runs `createVerificationCode`, which
**inserts a `users` row, an `authAccounts` row and the code before it calls the
provider's `sendVerificationRequest`**. An eligibility check placed in the send
callback — the intuitive place — stops the mail and nothing else: the rows are
already committed, one per (login page × address) ever typed, with no state that
says the person never proved anything. The industry standard (Auth.js, Clerk,
Firebase, Auth0, Okta) is no identity row before proof, and where a record exists
earlier it is a *challenge* keyed on the address, never a user.

A second library property has to be stated too: **its failed-attempt limiter
does not bound code guessing.** It counts only failures that name an e-mail, and
only on the paths that return rather than throw — so a guess posted with no
e-mail is never counted and never consumes the code. Redemption has to go
through the app as well.

Five projects copied from this scaffold wired sign-in five ways, two with no
mitigation at all, because the scaffold shipped the client seam and no backend
contract. This is the contract.

## How it works

### Four records, four tables — and the library's own

| Record | What it is | Table | Written by | Lives |
|---|---|---|---|---|
| **Identity** | a real person of the app | `users` | registration | until erased |
| **Challenge** | the one-time code a registered person asked for | `authAccounts` + `authVerificationCodes` (the library's) | the code request, for a registered address only | the code's lifetime; deleted on redemption |
| **Attempt** | what somebody typed into a sign-in field, and what became of it | `signInAttempts` | every request and every redemption | a fixed retention, pruned by a cron |
| **Ticket** | proof that a request or a redemption came through the app's own action | `signInTickets` | the two app actions | seconds; consumed on use, pruned |

Every table the login surface can grow is named, and each has a prune: the
library also writes `authRateLimits` (one row per identifier a failed
redemption named) and `authVerifiers`. "Nothing to sweep" is an enumerated
claim.

### Sign-in goes through the app's two actions

The client calls `auth:signIn` for one thing only — the library's own silent
token refresh. Requesting a code and redeeming it both go through an action the
app owns, and the library is made to refuse either step when it did not.

**Requesting a code**

1. **The form validates the address** — no `noValidate` on the form, so the
   browser's e-mail check runs — and the server normalises (trim, lowercase)
   and validates the shape again.
2. **The client calls `requestSignInCode({ email, … })`**, a public,
   unauthenticated action, allowlisted as such wherever the project pins its
   unauthenticated set — and if that pin is a source scan, the scan must match
   the action builder, not only query and mutation builders.
3. **The action decides in constant shape.** It records the attempt, then
   refuses when the address is malformed, registered to nobody, registered to
   an inactive person, or over its send budget. On a hit it mints a ticket and
   **schedules** the library's `signIn` behind the scheduler; it never awaits
   the mutation chain or the mail provider. Every branch returns the same
   information-free `null` after the same work, and everything thrown behind
   the boundary becomes a `send-failed` attempt row, never an error response.
   A failure to mint the ticket is the one thing not swallowed into "proceed
   anyway": it refuses.
4. **The library asks the app for the user; the app only looks one up.**
   `callbacks.createOrUpdateUser` replaces the library's user handling entirely
   — with it defined, the library never inserts into `users`. It is called
   before the account and code inserts, and all of it runs inside one
   `auth:store` mutation, so a throw leaves nothing behind — by atomicity, not
   by ordering.

**Redeeming a code**

5. **The client calls `redeemSignInCode({ email, code, … })`**, which mints a
   ticket and forwards to the library's `signIn` with the code. The callback
   runs again on redemption and demands the ticket there too, so a caller who
   posts a code straight at `auth:signIn` cannot mint a session even holding a
   valid code. Failed redemptions are counted in **the app's** layer, per
   address. Codes are at least eight digits.

### The callback's contract is a closed set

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

A `signInTickets` row keyed on the normalised identifier (and the side, in an
app with more than one login page), minted only by the two app actions,
single-use — deleted inside the callback in the same transaction that consumes
it — with a lifetime of seconds and a prune. The check is positive: *no ticket →
throw*, never *if a ticket exists, delete it*.

### What it guarantees

- **No row from a visitor**, in `users` or `authAccounts`, on the UI path or
  the direct one.
- **One person, one row.** Registration refuses an address another row holds;
  the callback keys on the normalised address; a second provider links a second
  account to the *same* row.
- **No enumeration oracle on either path** — identical value, identical
  latency, no throw, whatever the address; a direct `auth:signIn` call holds no
  ticket and is refused identically whether or not the address is registered.
- **A code cannot be brute-forced.** Redemption without a ticket mints nothing;
  with one, failures are counted per address in the app's own record.
- **Authority comes from the `users` row, never from the provider.** Nothing
  keys a right on which provider signed the session in — that is what makes
  cross-provider linking a convenience and not an escalation.
- **Bounded on its own terms**: a per-address send budget *and* a
  deployment-wide ceiling on sends per window; the attempt record is bounded
  structurally (below). Per-IP limiting needs an HTTP action and is optional.
- **Erasure is one path**: delete the `users` row and every library row keyed on
  it (accounts, sessions, refresh tokens, codes) and the person's preferences.

### Registration is where `users` is written

The `users` row is the person's registration: normalised address, name, and
their standing in the app — role, active flag, and whatever the app's principal
model needs (a company link for an external contact, an admin flag for staff).
The authorization wrappers resolve a principal from that row. An app that keeps
a separate registry table beside `users` keeps it keyed on `users._id` and never
lets it hold an address `users` does not. A dev-only sign-in provider obeys the
same rule: it looks a registered person up and provisions nothing, because dev
is where the structural tests run.

### The attempt record

Keyed on (normalised identifier, outcome, window) with a `count`, so a flood of
one string is one row growing a counter; the stored identifier is capped in
length. Outcomes: `sent` · `invalid-address` · `not-registered` · `inactive` ·
`throttled` · `send-failed` · `redeem-failed`; a verification stamp is patched
onto the `sent` row on redemption. Admin-only to read — a typed address is
personal data. Retention is declared with the table and enforced by a cron; the
per-address send budget counts `sent` rows in the window, so no second send-log
table exists.

### What the library fixes, and what stays yours

- The table name `users` is the library's — `getAuthUserId`, `authSessions.userId`
  and `authAccounts.userId` are typed `Id<"users">`, and the insert is
  hard-coded. Its *meaning* is the app's.
- `createOrUpdateUser` and `afterUserCreatedOrUpdated` are **mutually
  exclusive**: the after-hook runs only when the callback is absent. Any stamping
  an app did in the after-hook moves into the callback.
- The library writes `authAccounts`, `authVerificationCodes`, `authRateLimits`
  and `authVerifiers` itself; the app decides only whether it may, and prunes
  what it leaves. Never write those tables' rows yourself.
- **The structural tests use the input that would succeed if the gate were
  missing.** A *registered* address with no ticket, sent straight at the
  library's `store` mutation, throws and leaves `users`, `authAccounts` and
  `authVerificationCodes` at their prior counts; a *valid* code with no ticket
  mints no session; `auth.ts` contains no `afterUserCreatedOrUpdated` and no
  `ctx.db.insert("users"`. A test with an *unregistered* address proves nothing
  — it passes with the ticket check missing.

### Anti-patterns this replaces

- An eligibility check inside `sendVerificationRequest` — runs after the writes.
- A `throw` in `afterUserCreatedOrUpdated` as the gate — aborts the write, but
  the client sees the error, so the login page becomes an enumeration oracle.
- A cron that deletes never-verified `users` rows — treats the symptom; the rows
  are visible to every reader until the sweep, and the write is still possible.
- Trusting `signIn.maxFailedAttempsPerHour` to bound code guessing.
- `noValidate` on a login form with no server-side shape check.
- A directory built by reading the `users` table and deduplicating by address.
- A ticket check written as *if there is a ticket, consume it*.

## Key code

| Symbol | Module | Role |
|--------|--------|------|
| `createOrUpdateUser` | `convex/auth.ts` | Lookup-only user resolution; consumes the ticket on request and on redemption; never inserts |
| `requestSignInCode` | `convex/signIn.ts` | The public request action: validate, record, gate, ticket, schedule the send, return `null` |
| `redeemSignInCode` | `convex/signIn.ts` | The public redemption action: ticket, forward the code, count failures |
| `signInAttempts` | `convex/schema.ts` | The bounded attempt record with its retention |
| `signInTickets` | `convex/schema.ts` | One-shot proof that a step came through the front door |

## Related

- [`../guides/auth.md`](../guides/auth.md) — the client seam this contract sits under
- `mini-competitions/docs/specifications/sign-in-identity.md` — the same model in a running app's terms, and the security design review behind it (`docs/4-reports/security/2026-09-11-sign-in-identity-security-design-review.md` there)
