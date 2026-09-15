# Phase 1 — schema, normaliser, challenge core

**Status:** done — not verified in this repo (`pnpm typecheck` is the task owner's to run).

**Files:** `convex/schema.ts` (extended) · `convex/authGate.ts` (new) ·
`convex/signInChallengeCore.ts` (new). Nothing else under `convex/` and nothing under
`src/` was touched.

---

## What shipped

### `convex/schema.ts`

`...authTables` spread first, then an explicit `users` override, then the two app-owned
sign-in tables, then the unchanged `releaseMeta`. Plus one exported validator,
`signInOutcome` (and its `SignInOutcome` type), so the request and redemption paths share
one outcome vocabulary instead of each spelling its own literals.

| Table | Columns | Indexes |
|---|---|---|
| `users` (override) | the library's seven, restated verbatim except `email`, plus `isActive` and `isAdmin` | `email`, `phone` — the library's own names |
| `signInChallenges` | `email`, `codeHash`, `expiresAt`, `failedAttempts` | `by_email`, `by_expires` |
| `signInAttempts` | `email`, `outcome`, `windowStart`, `count`, `firstAt`, `lastAt`, `verifiedAt?` | `by_email_outcome_window`, `by_outcome_window`, `by_window` |

### `convex/authGate.ts`

`normalizeEmail` (trim + lowercase) · `isValidEmail` · `capStoredEmail` ·
`MAX_STORED_EMAIL_LENGTH = 254`. Pure string functions, no ctx, no database, so the query,
mutation and action runtimes can all reach them — and so the same shape check can run in
the browser before the form submits.

### `convex/signInChallengeCore.ts`

`SIGN_IN_CODE_DIGITS = 8` · `SIGN_IN_CODE_TTL_MS = 10 min` · `generateSignInCode` ·
`hashSignInCode` · `signInCodeHashesMatch`. Pure functions, no decisions about who may
sign in.

---

## The four load-bearing items, and where the mechanism lives

Each was found by a pre-implementation review, and each is commented in the source with
its *why* — the phase docs and the code together are what a copier actually reads.

**1 · Spread order.** `{ ...authTables, users: … }`. The comment above the spread states
the failure mode rather than the rule, because the rule alone is forgettable: the reverse
order is the same two keys the other way round, produces no error, typechecks cleanly, and
yields a `users` table with `email` optional and no `isActive` at all — at which point
every gate reads a field that does not exist and `Doc<"users">` agrees with them, because
it is derived from whichever definition won. The library's index names `email` and `phone`
are kept unprefixed (they are the library's, read by its own account lookups), and both of
the library's indexes plus all seven of its columns are restated, because an explicit key
*replaces* the library's definition wholesale rather than merging with it.

**2 · `isActive: v.boolean()`, required.** Commented with both halves of the reason. The
fail-closed half: optional would let `isActive !== false` pass for a row that never
decided, so the gates would be granting on the absence of a deny signal; required forces
every inserter to state an answer and lets the gates test `=== true`. The revocation half:
this flag is the only revocation this backend has, and the library refreshes tokens from
the session row alone without ever consulting `users`, so a gate that checks only "signed
in" would let a deactivated person keep working for the life of a 30-day session.

**3 · `signInChallenges` is keyed and indexed on the normalised address only, and there is
no index on `codeHash`.** The comment names the absence as the control, says what an index
on the hash would buy an attacker (a lookup key for a bare `?code=`, walkable against every
live challenge at once), states the resulting property structurally — the hash comparison
is a check performed *inside a row you could only find by naming the address* — and ends
with an explicit instruction not to add `.index('by_code_hash', …)` however convenient a
lookup by code later looks. It also separates this from the *library's* bare-`?code=`
route, which is closed by a different fact (`authVerificationCodes` is always empty because
every writer of it needs an e-mail, phone or OAuth provider) and re-opens the moment a
provider is registered. Keeping those two apart matters: they look like one mitigation and
have different lifetimes.

**4 · Challenge core.** `crypto.getRandomValues`, never `Math.random()`. Rejection
sampling: bytes ≥ 250 are discarded, because 256 is not a multiple of 10 and `byte % 10`
over the full range makes the digits 0–5 about 1.6 % likelier than 6–9 — a small bias, and
three lines to remove. Eight digits. The module header states plainly what hashing buys:
**log and backup hygiene only.** SHA-256 of an eight-digit code has 10⁸ candidates and
inverts offline in microseconds, so the stored hash is equivalent to the code for anybody
who can read the row. Two consequences are written into the same header — no query
reachable by the public or by a member may ever return a `signInChallenges` row, and no
reader may conclude from "hashed" that the code is safe at rest — together with the
statement that **expiry and single use are the real bounds**, and that the guessing bound
is the *product* of the per-challenge failure cap and the per-address send budget, so
neither constant can be relaxed without reading the other.

## The other three items the brief pinned

**The failure counter is on the challenge row** (`failedAttempts`, required), with the two
structural reasons in its comment: it puts single use and the cap behind one enforcement
point, so one mutation can read, compare, increment and delete atomically — and atomicity
*is* the cap under parallel guessing, where separate reads all see the pre-attempt value.
And it makes the counter impossible to key on anything but the value the challenge lookup
used, which closes the fresh-cap-per-casing-variant hole a separate counter table invites.

**`signInAttempts` follows the spec's attempt record**: keyed on (normalised identifier,
outcome, window) with a `count`, identifier length-capped, `verifiedAt` patched onto the
`sent` row best-effort. All seven outcomes ship, including the two that are
closed-membership-only; the `signInOutcome` docstring says which two an open-sign-up app
deletes, and that deleting the literals is the smaller half of that change — the registry
read that produces them has to go too, or the open request path is an oracle.

**One normaliser.** `normalizeEmail` is the single exported name, in `authGate.ts`, and the
logic is not duplicated anywhere. Its docstring states the sharing as the security property
rather than as tidiness, with both failure modes spelled out: a write that normalised and a
read that did not gives one mailbox two keys (a fresh failure counter per casing variant),
and a registration write that disagrees with the sign-in lookup means closed membership
admits nobody.

---

## Decisions taken inside the phase

Three the Plan left open. Each is one line to reverse; all three are in *Questions* below.

**`users.email` is required `v.string()`, where the library has it optional.** It is the
identifier the whole sign-in path keys on; a row without one describes somebody who can
never sign in, which is not a state closed membership has a use for, and the spec's own
*Registration is where `users` is written* says the row holds a normalised address. This is
safe only because no library path inserts into `users` in this provider shape. The comment
names the condition and the remedy: an app that registers an OAuth provider is handed
profiles that may carry no address at all, and must widen this back before that insert can
succeed.

**`users.isAdmin: v.boolean()`, required, shipped now.** Phase 5's `adminQuery` has nothing
to key on otherwise, and Phase 5 does not own `schema.ts`. Required for the same reason as
`isActive`, in the other direction — absent must not mean admin, and must not mean
"undecided" either. One boolean, no role union: the spec lists "role, active flag, and
whatever the app's principal model needs", and a scaffold should ship the smallest thing
the gate builders can be written against.

**`SIGN_IN_CODE_TTL_MS` lives in the challenge core, not in the request path.** The request
path stamps `expiresAt = now + TTL`, the redemption path refuses a row past it, and the
retention cron deletes after the fact — three readers, one constant. Ten minutes: long
enough for a mail to arrive and be read, short enough that a code in an unattended inbox is
not a standing credential.

Also decided, and smaller: `signInChallenges` carries no `createdAt` (a re-issue replaces
the row, and `_creationTime` covers what is left) and no `sentAt` (the cooldown reads the
last `sent` attempt row, which is what keeps a second send-log table from existing).

## A finding the phase produced

**`generateSignInCode` must be called from the action runtime, and that is a constraint on
Phase 2, not on this file.** Convex's query and mutation runtime is deterministic by
design — a function may be re-executed and has to produce the same result — and whether
`crypto.getRandomValues` is seeded there the way `Math.random()` is, is a question this
repo has not answered and a credential is the wrong place to answer. The failure would be
silent, because the codes would still look random. `~/Developer/offansk/convex/gates.ts:465`
and `apiTokenIdentity.ts:113` record the same open question and reach the same conclusion.
The docstring says so; Phase 2 should mint in the request action and hand the code to the
mutation that stores it.

## Address shape — what it now rejects that the reference implementation accepted

`offansk/convex/authGate.ts`'s `isValidEmail` is `/^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/`, which
**accepts** `mailto:a@b.com` (local part `mailto:a`), `https://a@b.com/x` (local part
`https://a`) and `a@b.com/reset` (final label `com/reset`). Those are exactly the pastes
the task's Scope says have reached production `users` tables. Two changes close them
without making the check stricter than what a mail provider will deliver to:

- a rejected-character set of RFC 5322 specials that cannot appear in an unquoted address
  at all — `: ; , < > " \` — which closes `mailto:` and every `scheme://` paste, and
  `Name <a@b.com>` with it;
- a final label of at least two Unicode letters/digits/hyphens starting with a letter,
  which closes the trailing-path case while still accepting punycode (`xn--p1ai`) and raw
  IDN (`рф`).

`/` is deliberately **not** in the rejected set: it is valid `atext`, so banning it would
be stricter than delivery — and because every refusal on this endpoint is identical and
silent, somebody locked out that way could never find out why. That asymmetry is why the
character set is specials-only rather than "URL punctuation".

Checked against 22 inputs (accepting `a@b.com`, `karl.erik+tag@example.co.uk`,
`o'brien@example.ie`, `a/b@c.com`, `x@example.xn--p1ai`, `a@пример.рф`; rejecting the three
pastes above, `a@b`, `a@b.c`, `a@.com`, `@b.com`, `a@b.com.`, `https://example.com`).

---

## Verification

Not run, per the brief — `pnpm typecheck` is the task owner's. What Phase 1 is expected to
survive is the narrow case Phase 0 established: `convex/_generated/dataModel.d.ts` imports
`../schema.js` directly, so `Doc<"users">` and `Id<"users">` follow a schema edit with no
codegen. Nothing shipped here references `api.*` or `internal.*`, so the committed
`api.d.ts` (`fullApi = { release }`) is not a constraint on this phase. It becomes one from
Phase 2 on.

Three things a typecheck of this phase is actually testing, worth naming so a failure is
read correctly rather than patched:

1. `authTables` resolves from `@convex-dev/auth/server` inside the `convex/` project — the
   first time that import has existed in this repo's backend.
2. `crypto.getRandomValues`, `crypto.subtle` and `TextEncoder` type-resolve under
   `lib: ["ESNext", "DOM"]` + `types: ["node"]`. `@types/node` declares its `crypto` global
   conditionally so that the DOM `Crypto` wins when the DOM lib is present, which is the
   configuration here — but this is the first backend file in the repo to exercise it.
3. The `\p{L}` regex needs the `u` flag and an ES2018+ target; `target: ESNext` supplies it.

`authGate.ts` and `signInChallengeCore.ts` export functions nothing imports yet — Phases
2–4 are their callers. A dead-code scan run before those phases land will report both
modules as orphaned, correctly and uninterestingly.

---

## Questions

All three are decisions taken above with a stated default, each reversible in one line.

1. **`users.email` required rather than the library's optional?** *Default (shipped):
   required.* Reverse it if a copier is expected to register an OAuth provider without
   first reading the comment beside the column.
2. **Ship `users.isAdmin` now, or leave `adminQuery`'s key to Phase 5?** *Default
   (shipped): now*, because Phase 5 does not own `schema.ts` and `adminQuery` is
   unimplementable without it.
3. **Ten minutes for `SIGN_IN_CODE_TTL_MS`?** *Default (shipped): ten.* The number is a
   product judgement rather than a security one — anything from 5 to 15 is defensible, and
   the guessing bound does not depend on it.
