---
title: Sign-in identity
summary: >
  A one-time-code sign-in with Convex Auth in which `users` holds registered
  people only: a login field can write a challenge and an attempt record, never
  an identity, and neither path can be used to learn who is registered.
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

Five projects copied from this scaffold wired sign-in five ways, two with no
mitigation at all, because the scaffold shipped the client seam and no backend
contract. This is the contract.

## How it works

### Three records, three tables

| Record | What it is | Table | Written by | Lives |
|---|---|---|---|---|
| **Identity** | a real person of the app | `users` | registration | until erased |
| **Challenge** | the one-time code a registered person asked for | `authAccounts` + `authVerificationCodes` (the library's) | the code request, for a registered address only | the code's lifetime; deleted on redemption |
| **Attempt** | what somebody typed into a sign-in field, and what became of it | `signInAttempts` | every code request | a fixed retention, pruned by a cron |

### A code request

1. **The form validates the address** — no `noValidate` on the form, so the
   browser's e-mail check runs — and the server normalises (trim, lowercase)
   and validates the shape again.
2. **The client calls the app's own request action** (`requestSignInCode`) for
   the request step — never `auth:signIn`. It is public and unauthenticated by
   nature, and allowlisted as such wherever the project pins its
   unauthenticated set.
3. **The action decides, silently.** It records the attempt, then refuses —
   returning exactly what a success returns — when the address is malformed,
   registered to nobody, registered to an inactive person, or over its send
   budget. Only on a hit does it issue a **one-shot ticket** for that address
   (a short-lived row, consumed once) and call the library's `signIn`.
4. **The library asks the app for the user; the app only looks one up.**
   `callbacks.createOrUpdateUser` replaces the library's user handling entirely
   — with it defined, the library never inserts into `users`. On a code request
   (`type` is `email` or `phone`) the callback consumes the ticket — no ticket,
   a generic throw, identical for every address — finds the `users` row by
   normalised address and returns its id. On redemption (`type` is
   `verification`) it returns the row the account names and stamps
   `emailVerificationTime`. It never inserts.
5. **Code entry is unchanged**: the client calls `auth:signIn` with the code;
   the code is the proof, a wrong one fails identically for everyone, and the
   library's failed-attempt limiter bounds it.

The library calls the callback *before* it inserts the account and the code,
inside one mutation, so a throw leaves nothing behind.

### What it guarantees

- **No row from a visitor**, in `users` or `authAccounts`. Nothing to sweep.
- **One person, one row.** Registration refuses an address another row holds;
  the callback keys on the normalised address; a second provider links a second
  account to the *same* row.
- **No enumeration oracle on either path.** The request action answers
  identically whatever the address. A direct `auth:signIn` code request holds no
  ticket and is refused identically whether or not the address is registered.
- **Bounded on its own terms**: a per-address send budget *and* a
  deployment-wide ceiling on sends per window — a per-address limit alone
  bounds nothing when the attacker picks the addresses. Per-IP limiting needs an
  HTTP action and is optional.
- **Erasure is one path**: delete the `users` row and every library row keyed on
  it (accounts, sessions, refresh tokens, codes) and the person's preferences.

### Registration is where `users` is written

The `users` row is the person's registration: normalised address, name, and
their standing in the app — role, active flag, and whatever the app's principal
model needs (a company link for an external contact, an admin flag for staff).
The authorization wrappers resolve a principal from that row. An app that keeps
a separate registry table beside `users` keeps it keyed on `users._id` and never
lets it hold an address `users` does not.

### The attempt record

One row per request: normalised `email`, the `outcome` (`sent` ·
`invalid-address` · `not-registered` · `inactive` · `throttled` ·
`send-failed`), `requestedAt`; `verifiedAt` patched onto the `sent` row on
redemption. Admin-only to read — a typed address is personal data. Retention is
declared with the table and enforced by a cron; the per-address send budget
counts `sent` rows in the window, so no second send-log table exists.

### What the library fixes, and what stays yours

- The table name `users` is the library's — `getAuthUserId`, `authSessions.userId`
  and `authAccounts.userId` are typed `Id<"users">`, and the insert is
  hard-coded. Its *meaning* is the app's.
- `createOrUpdateUser` and `afterUserCreatedOrUpdated` are **mutually
  exclusive**: the after-hook runs only when the callback is absent. Any stamping
  an app did in the after-hook moves into the callback.
- The library writes `authAccounts` and `authVerificationCodes` itself; the app
  only decides whether it may. Never write those tables' rows yourself.
- **A structural test pins the contract** in every project: a code request
  through the library's `store` mutation for an unregistered address leaves
  `users`, `authAccounts` and `authVerificationCodes` at their prior counts, and
  `auth.ts` defines no `afterUserCreatedOrUpdated`.

### Anti-patterns this replaces

- An eligibility check inside `sendVerificationRequest` — runs after the writes.
- A `throw` in `afterUserCreatedOrUpdated` as the gate — aborts the write, but
  the client sees the error, so the login page becomes an enumeration oracle.
- A cron that deletes never-verified `users` rows — treats the symptom; the rows
  are visible to every reader until the sweep, and the write is still possible.
- `noValidate` on a login form with no server-side shape check.
- A directory built by reading the `users` table and deduplicating by address.

## Key code

| Symbol | Module | Role |
|--------|--------|------|
| `createOrUpdateUser` | `convex/auth.ts` | Lookup-only user resolution; consumes the ticket; never inserts |
| `requestSignInCode` | `convex/signIn.ts` | The public request action: validate, record, gate, ticket, forward |
| `signInAttempts` | `convex/schema.ts` | The attempt record with its retention |
| `signInTickets` | `convex/schema.ts` | One-shot proof that a code request came through the front door |

## Related

- [`../guides/auth.md`](../guides/auth.md) — the client seam this contract sits under
- `mini-competitions/docs/specifications/sign-in-identity.md` — the same model in a running app's terms
