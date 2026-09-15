# Phase 4 — redemption and `auth.ts`

**Status:** done — not verified in this repo. Nothing in this phase can be typechecked here
(`convex codegen` cannot run; see *What codegen has to resolve*), and the phase brief
forbids running `pnpm typecheck` / tests / any convex command. Read-for-correctness only.

**Files:** `convex/otpRedeem.ts`, `convex/auth.ts`, `convex/auth.config.ts`,
`convex/http.ts` — all new. Nothing else was touched: not `schema.ts`, not `signIn.ts`, not
`signInGate.ts`, not `gates.ts`, not `registration.ts`, not `authGate.ts`, not
`signInChallengeCore.ts`, and nothing under `src/`. No `.env*` file was created or edited.

**Not in this phase:** `crons.ts` and the erase path (5b), the structural tests (6), the
harness login route (7), the docs sweep (8b).

---

## What shipped

| Export | File | Kind | What it is |
|---|---|---|---|
| `consumeSignInChallenge` | `otpRedeem.ts` | `systemMutation` | **the whole redemption, in one transaction** — read, expiry, compare, increment-or-destroy, single-use delete, membership decision |
| `OtpRedeem` | `otpRedeem.ts` | `ConvexCredentialsConfig` | the provider. `signIn('otp-redeem', { email, code })` |
| `MAX_REDEEM_ATTEMPTS_PER_CHALLENGE` | `otpRedeem.ts` | `5` | the failure cap, on the challenge row |
| `OTP_REDEEM_PROVIDER_ID` / `OTP_REDEEM_REFUSED` / `OtpRedeemErrorCode` / `RedeemedIdentity` | `otpRedeem.ts` | constants + types | the provider id, the one refusal code, its closed union, the success shape |
| `auth` / `signIn` / `signOut` / `store` / `isAuthenticated` | `auth.ts` | `convexAuth(…)` | one provider, one unconditional-throw callback |
| `AUTH_CALLBACK_UNREACHABLE` | `auth.ts` | `'auth_callback_unreachable'` | what the dead-by-construction callback throws |
| default export | `auth.config.ts` | config | the JWT trust config, plus the four-variable env contract in comments |
| default export | `http.ts` | `httpRouter()` | `auth.addHttpRoutes(http)` and nothing else |

File-local, deliberately: `stampVerifiedSend` (the `verifiedAt` stamp on the `sent` attempt
row).

---

## 1. One mutation, called once — the atomicity finding

Security review finding 3, and it governs the shape of the whole file.

`ConvexCredentials.authorize` receives an **action** ctx
(`GenericActionCtxWithAuthConfig`, `dist/providers/ConvexCredentials.d.ts:52`) — no
`ctx.db`, no transaction. The shape an implementer reaches for by default (`runQuery` the
challenge → compare in the action → `runMutation` to delete and count) spans two or three
transactions and loses **both** guarantees at once:

- **single use** — concurrent redemptions each read the row, each find it present, each
  mint a session;
- **the failure cap** — N parallel guesses all read `failedAttempts` at its pre-attempt
  value, so the cap bounds nothing under parallelism. In this provider shape the app's cap
  is the *only* bound on guessing; the library's never enters the path.

The library was doing all of this inside one `auth:store` mutation for offansk; dropping
the e-mail provider drops that atomicity with it. So `consumeSignInChallenge` does read →
expiry → compare → increment → delete → membership, and `authorize` calls it **exactly
once** and branches only on its return. Convex mutations are serializable, so both
properties come back.

**Two consequences that are easy to undo and are commented at the point of use:**

- **The mutation returns a verdict and never throws on a refusal.** A throw would roll its
  own transaction back — including the `failedAttempts` increment that bounds guessing. The
  cap exists only because the refusal path *commits*. (`authorize` is where the throw
  happens, after the transaction closed.)
- **The `redeem-failed` attempt row is written inside that same transaction**, by calling
  `signInGate.recordSignInAttempt` directly rather than by a second `runMutation` to
  `internal.signIn.recordAttempt` from the action. It is Phase 2's record, the same
  counter-per-(address, outcome, window), reached through Phase 2's own function — but it
  has to commit or roll back together with the increment, and a second `runMutation` is a
  second transaction that could land while the guess did not.

## 2. The cap is on the challenge row, and tripping it deletes the row

`MAX_REDEEM_ATTEMPTS_PER_CHALLENGE = 5`. The fifth wrong guess **deletes** the challenge
rather than flagging it, so single use and the cap have one enforcement point and neither
can be raced — and there is no "capped but still present" state for a later read to get
wrong.

The Plan asked for the cap, the window and the decay stated explicitly; two of the three
are *none*, which is why they are spelled out in the constant's docstring rather than left
to inference:

| | |
|---|---|
| **Cap** | 5 wrong guesses per challenge |
| **Window** | the challenge's own lifetime (`SIGN_IN_CODE_TTL_MS`, ten minutes) — the counter lives on the row, so it cannot outlive it and there is no second window to configure |
| **Decay** | none, and none is needed: the row is *deleted* — on redemption, on expiry, on the cap, and on re-issue. Deletion is the decay, and it is total |

**The brute-force bound is the product**, and its two factors live in two files:
`MAX_REDEEM_ATTEMPTS_PER_CHALLENGE` × `signInGate.MAX_SENDS_PER_ADDRESS_PER_WINDOW` = 5 × 5
= 25 guesses per address per hour against 10⁸ candidates. The sentence is written in both
places, so whoever relaxes one constant reads the other.

Keeping the counter *on the row* also forecloses the variant the security review flagged as
easy to write by accident: a counter in its own table could be keyed on the raw
`params.email` while the lookup used the normalised one, handing an attacker a fresh cap
per casing variant. On the row it cannot be keyed on anything but the value the lookup
used.

`signIn.maxFailedAttempsPerHour` is **not set** in `auth.ts`, and the file says why rather
than leaving a decorative line that reads as a control. See §5.

## 3. Expiry is checked, not pruned

`challenge.expiresAt <= now` → delete the row, record `redeem-failed`, refuse. Inside the
same mutation, before the hash comparison. An expired row the retention cron has not
reached is still a live code if nobody reads `expiresAt`, and the cron runs on a schedule
while this runs on the request.

## 4. No address-match comparison — the structural property instead

Deliberately **not** added. The challenge is fetched *by* the normalised address, so
comparing the submitted address to the stored one compares a value to itself, and a
redundant check that reads as load-bearing is the hazard: the next reader who has to decide
whether it can be removed will assume it cannot.

What sits beside the lookup instead is the property in its exact form:

> the address is the lookup key, so a redemption that does not name it finds nothing — and
> the library's own bare-`?code=` route (`auth:signIn({ params: { code } })` with no
> provider, which reaches `verifyCodeAndSignIn` whatever this app does) is separately inert
> only while no e-mail, phone or OAuth provider is registered, because
> `authVerificationCodes` has no writer without one.

The comment also names what keeps it structural — `schema.ts` indexing `signInChallenges`
on the address alone — and says explicitly that the missing comparison is a decision, so
nobody adds it back as a "hardening".

**One branch the lookup does carry:** more than one row for an address is an invariant
`signInGate.replaceSignInChallenge` (delete-then-insert) is built to prevent. If it happens
anyway the mutation refuses *and deletes the pair*, because the alternative is two live
codes nobody can see. Both would have expired within minutes; the person asks for a new
one.

## 5. `createOrUpdateUser` ships as an unconditional throw

Design review M3 and security finding 1. `dist/server/types.d.ts:143-144`, verbatim: *"For
'credentials' providers, the callback is only called when `createAccount` is called."*
Nothing here calls `createAccount`, so the callback never runs — and the membership
decision is therefore **not** in it. It is `registration.findMemberByEmail` plus the
`isActive` check (`signInGate.signInGateVerdict`), inside `consumeSignInChallenge`, which
is the code that actually executes.

It is still *defined*, as a throw, because its presence is what keeps
`defaultCreateOrUpdateUser` out of reach (`users.js:14-20` takes the custom callback when
one is defined and falls through to the default otherwise). That default is the
account-takeover path: it computes `emailVerified` from
`allowDangerousEmailAccountLinking !== false` for an oauth/oidc provider and then links a
sign-in to an existing `users` row **by e-mail address** (`users.js:21-27` and the branches
under it). If a provider is ever added, the throw turns "silently linked into somebody
else's account" into a loud failure at the exact line that has to be rewritten.

The docstring says all of that, plus: what to replace it with (the spec's closed set, and
the ticket in the same change), and that `createOrUpdateUser` and
`afterUserCreatedOrUpdated` are mutually exclusive.

## 6. `beforeSessionCreation` is not wired — the reasoning, in the file

The design review's M3 asked for it. It was **declined**, and `auth.ts` carries the record
rather than leaving a silent omission. Two grounds, which have to be read together:

- **It cannot cover the case that matters.** `createSession` — the only caller
  (`dist/server/implementation/sessions.js:40-41`) — runs when a *new* session is made.
  `refreshSessionImpl` reuses the existing session row and enters no callback at all, so a
  person deactivated after signing in refreshes past this seam for the session's full thirty
  days. Phase 5a's `gates.requireMember` row read on every call is the only thing that
  closes that, and nothing else can be.
- **What it could cover is already covered.** `consumeSignInChallenge` re-runs the
  membership gate in the same transaction that spends the code, so the
  request → redemption window is closed there. Wiring this as well leaves one gate with two
  enforcement points that can disagree, and a second refusal reading as load-bearing when
  the first is what holds.

**The residual is named:** the milliseconds between `authorize` returning and the session
row being inserted. Somebody deactivated inside that window gets a session and loses it on
their next gated call — the same latency every other revocation here has, and the reason
the guarantee is stated as *from the next call onward* rather than *immediately*.

## 7. `auth.config.ts` and `http.ts`

Both ship, because without them nobody signs in **and nothing says so** — the failure mode
arriving from two sides:

- **No `auth.config.ts`:** `ctx.auth.getUserIdentity()` returns `null` forever, so
  `getAuthUserId` is `null`, so every gate throws `not_signed_in` — on a deployment where
  the login form, the challenge, the redemption and the session row all work perfectly.
- **No `http.ts`:** no JWKS is served, so no access token validates. Same symptom.

`http.ts` mounts `auth.addHttpRoutes(http)` and nothing else. With credentials as the only
provider that is **exactly two routes**, both `GET`, both public by design and both serving
public key material only (`dist/server/implementation/index.js:113-143`):
`/.well-known/openid-configuration` and `/.well-known/jwks.json`. The OAuth routes
(`/api/auth/signin/*`, `/api/auth/callback/*`) are behind `if (hasOAuth)` at `:144` and do
not exist here — one more thing that appears silently on the line `auth.ts` warns about.

**The env contract is documented in `auth.config.ts`, and the four variables are not the
same kind of thing** — a distinction verified against the library rather than copied:

| Variable | Status | Where the library reads it |
|---|---|---|
| `CONVEX_SITE_URL` | **set automatically** on every deployment; nobody provisions it | `index.js:114-142` — the issuer and the JWKS URL base |
| `JWT_PRIVATE_KEY` | **provisioned, required** | `implementation/tokens.js`, `requireEnv` — absent, token generation throws |
| `JWKS` | **provisioned, required** | `index.js:131-143` — served verbatim by `/.well-known/jwks.json` |
| `SITE_URL` | **provisioned, and NOT reached in this provider shape** | only `implementation/redirects.js:38`, via `redirectAbsoluteUrl` — the e-mail/phone/OAuth paths and a caller-supplied `redirectTo`. A credentials-only sign-in never gets there; it becomes required the moment one of those providers is registered |

`JWT_PRIVATE_KEY` and `JWKS` are a matched pair generated together by the library's own
setup step; generating one without the other produces a deployment that signs tokens
nothing can verify. **No `.env*` file was created or edited** — that needs the user's
approval and this phase did not have it. The file documents the contract; it does not
create it.

`http.ts` also carries the **per-IP drop**, in writing, at the one place per-IP could live:
an action ctx carries no client IP, only an `httpAction` does, so building one means moving
`requestSignInCode` onto this router — a different login surface with its own CORS,
argument parsing and constant-shape boundary — and the spec's own position is that IP is a
coarse backstop and never the key a budget is kept on. (`signIn.ts` records the same drop
from the request side; both say it, because a reader arrives from one side or the other.)

## 8. Failed redemptions record `redeem-failed`, and refusal is information-free

Every refusal path in `consumeSignInChallenge` writes one `redeem-failed` row through
`signInGate.recordSignInAttempt` — Phase 2's record, not a second one invented for this
side.

`authorize` throws `ConvexError({ code: OTP_REDEEM_REFUSED })` on **every** failure: an
unknown address, a mistyped one, no challenge, an expired challenge, a wrong code, a spent
code, a tripped cap, an ambiguous registry pair, a deregistered person and a deactivated
one are one code carrying nothing about which branch produced it. The `catch` around the
`runMutation` folds an infrastructure failure into the same refusal, so that branch is
indistinguishable too.

**Why the `catch` does not also record an attempt:** reaching it means the mutation could
not be *run*, so nothing was compared against any challenge — there is no guess to count.
If the mutation committed and only its response was lost, it already wrote its own row. The
alternative (a best-effort second `runMutation` from the catch) would write a row for
something that was never a guess, and inflate the one counter an operator reads.

---

## The self-reference cycle

`otpRedeem.ts` names `internal.otpRedeem.consumeSignInChallenge`, and the generated
`internal` API is built from every module under `convex/` — including this one. Inferring
`OtpRedeem`'s type from the `ConvexCredentials(…)` call would require typing `authorize`,
which names `internal`, which names this module. Cut the same way offansk cuts it:

- an explicit `ConvexCredentialsConfig` annotation on the `OtpRedeem` export;
- an explicit `let redeemed: RedeemedIdentity | null` annotation on the `runMutation`
  result.

Both are commented as load-bearing so they survive a "the type is obvious" tidy.

**This scaffold's cycle is weaker than offansk's**, and worth noting for whoever reads both:
offansk's `otpRedeem.ts` calls `internal.auth.store`, so its module graph genuinely closes
(`auth.ts` → `otpRedeem.ts` → `_generated/api` → `auth.ts`). Here the redemption is the
app's own, nothing calls `internal.auth.*`, and the only loop is through the generated API
back to this file. The annotations are still required — the type-level loop is the same —
but there is no runtime import cycle.

## The code is hashed in the action, and the mutation takes a hash

`consumeSignInChallenge` takes `codeHash`, never `code`. Two independent reasons, both in
the docstring:

1. `hashSignInCode` uses `crypto.subtle`, which this backend already treats as action-side
   (`signIn.ts` mints *and* hashes in the scheduled action for the same reason). The
   mutation runtime is the deterministic one; a credential is the wrong place to find out
   what is available there, because the failure would be silent.
2. Convex records a function's arguments in the deployment's function log. A plaintext code
   passed here would be a live credential sitting in a log this app neither gates nor
   prunes.

The plaintext exists in `authorize`'s local scope for exactly as long as it takes to hash
it, and no branch of the file puts it (or the address) in a `console` call, an error payload
or a row.

The empty string is the sentinel for *the caller sent no code*; the mutation refuses it
without spending a cap slot, because the cap counts **guesses** and nothing was compared.

---

## Decisions taken inside the phase

1. **`redeem-failed` for every redemption refusal, rather than reusing `not-registered` /
   `inactive` on this side.** The Plan says failed redemptions record `redeem-failed`, and
   `schema.ts` documents those two literals as the *request* path's registry outcomes. The
   information is not lost: the same address produced a `not-registered` or `inactive` row
   on the request path minutes earlier, so an operator reading the record can still see it.
2. **The attempt record is written by calling `recordSignInAttempt` inside the redemption
   mutation, not by `runMutation`-ing `internal.signIn.recordAttempt` from the action.** It
   is the same Phase 2 record either way; the difference is that the call must commit or
   roll back with the increment. `internal.signIn.recordAttempt` is left for the actions
   that genuinely have no transaction to join (`signIn.ts`'s `send-failed` paths).
3. **`verifiedAt` is stamped, and it is the only thing this phase does beyond the brief's
   list.** `schema.ts` declares the field and describes a stamper; Phase 4 is the only
   phase that could be it, and shipping a schema comment describing a writer that does not
   exist is exactly the kind of false document this task exists to remove. It is one
   indexed read over the same two buckets `signInGate.addressSendRecord` uses, plus one
   patch, placed last in the transaction. The docstring corrects what "best effort" can
   mean inside a transaction: *a missing row never fails a sign-in*, and nothing stronger —
   a throw here would roll back the challenge delete, which is recoverable (the code stays
   live, the person retries) but not free.
4. **`signIn: { maxFailedAttempsPerHour }` is left unset rather than set tight.** Setting it
   would put a line in `auth.ts` that appears to cap failed sign-ins while capping nothing,
   because `verifyCodeAndSignIn` is never entered here. The Plan's requirement is that no
   comment imply it bounds anything; the strongest form of that is not to write the line,
   and to say why in its place.
5. **`session: { … }` is likewise unset** — the library's defaults stand (one-hour access
   token, thirty-day session), with a note that session lifetime is *not* the revocation
   mechanism here and shortening it is not a substitute for one.
6. **An ambiguous pair of challenge rows refuses *and deletes both*.** Refusing without
   deleting would leave two live codes standing until expiry; the state is one the only
   writer of the table cannot produce, and the fail-closed answer to a broken invariant is
   to refuse, matching `decideSignInRequest`'s handling of an ambiguous `users` pair.
7. **`authorize` returns `{ userId }` with no `sessionId`,** so the library runs
   `createNewAndDeleteExistingSession` (`mutations/signIn.js:11-13`). Correct for a
   first-party sign-in: the person proved control of their mailbox at this origin and there
   is no pre-existing session to adopt. (offansk returns a `sessionId` because its handoff
   design needs the session minted with a stamped `audience`; there is no handoff here.)

---

## What codegen has to resolve

This phase **cannot be typechecked in this repo** — established in Phase 0 and restated in
the task's *Known limitation*: `convex codegen` refuses without `CONVEX_DEPLOYMENT` and
fails on project access with a placeholder, and `_generated/api.d.ts` is committed with
`fullApi = { release }`. Every reference below is written correctly against the module it
names and will not resolve until codegen runs. **Nothing under `_generated/` was
hand-edited and no type was weakened to work around it.**

| Reference | File | Line context |
|---|---|---|
| `internal.otpRedeem.consumeSignInChallenge` | `otpRedeem.ts` | the one `ctx.runMutation` in `authorize` |

That is the only `internal.*` / `api.*` reference this phase adds. Everything else it
imports is a direct module import (`./authGate`, `./gates`, `./registration`,
`./signInChallengeCore`, `./signInGate`, `./otpRedeem`) or a generated *type* import
(`Doc`, `Id`, `DataModel`, `MutationCtx`), and those already resolve.

Two further things codegen changes that are worth expecting rather than discovering:

- `internal` currently types as a `FilterApi` over a `fullApi` that lacks `otpRedeem`
  entirely, so the failure will read as *Property 'otpRedeem' does not exist*, not as a
  signature mismatch.
- Once it resolves, the `let redeemed: RedeemedIdentity | null` annotation is what keeps the
  inference from looping back into this module. If it is ever removed, the error will
  appear at `OtpRedeem`'s declaration rather than at the `runMutation`, which is why both
  annotations carry comments.

---

## Residual gaps

- **Nothing is run-verified.** There is no Convex deployment for this repo, no `.env*`, and
  no sidecar. The redemption path has never executed. Phase 6's structural tests are the
  mechanism that would make any of this *enforced*, and they are blocked on the test-runner
  dependency.
- **The `verifiedAt` stamp is the one write in the redemption transaction that nothing
  reads.** It keeps `schema.ts` honest; if a copier decides the attempt record does not need
  it, deleting `stampVerifiedSend` and the schema field together is a clean removal.
- **A committed-but-unacknowledged mutation refuses a sign-in whose challenge was spent.**
  If `runMutation` commits and the response is lost, `authorize` catches, refuses, and the
  code is gone. The person requests a new code. Unavoidable without a second transaction,
  which is the thing this phase exists to avoid.
- **The refusal code is a single constant by design, which pushes a burden onto the login
  form.** The form renders one message for `otp_redeem_refused` and must not try to be more
  helpful — Phase 7 owns that, and it is the one place the information-free refusal can be
  undone by well-meant UI copy.
- **Alerting on the ceiling is still a log line**, inherited from Phase 2 — unchanged here,
  restated because a copier reading only this phase would not see it.

---

## Cross-phase notes

- **Phase 5b (crons + erase).** The retention prune for `signInChallenges` is still owed;
  this phase does *not* lean on it (expiry is checked at redemption), but the rows of a
  never-redeemed challenge accumulate until it exists. The erase path's address walk must
  include `signInChallenges` and `signInAttempts` — both hold the address as the key, and
  this phase adds no new table to that list.
- **Phase 5b (`gates.ts` additions).** Unchanged from Phase 2: `publicAction` and
  `systemAction` are still missing from the vocabulary. This phase needed neither — every
  Convex function it defines is a `systemMutation`, and the provider's `authorize` is not a
  Convex function at all.
- **Phase 6 (structural tests).** The security review called pinning the provider list to
  credentials-only the highest-value single assertion, and `auth.ts`'s header now enumerates
  the four properties that depend on it, so the test has an exact list to name in its
  failure message. Two more this phase makes assertable: `auth.ts` contains no
  `afterUserCreatedOrUpdated` and no `insert("users"`, and `otpRedeem.ts` contains no
  comparison of a submitted address to a stored one.
- **Phase 7 (harness login route).** The client contract is now fixed:
  `signIn('otp-redeem', { email, code })` after `requestSignInCode({ email })`. The form
  must not carry `noValidate`, must validate before calling, and must render exactly one
  message for `otp_redeem_refused`.
- **Phase 8b (docs).** Two items this phase produced: the env contract table in §7 (the
  `SITE_URL` row in particular — it is *not* required in this provider shape, and the
  reviews stated all four as required), and the open-membership change list gains a fourth
  edit, in `consumeSignInChallenge`'s membership block.

---

## Questions

None blocking. Two things the user may want to decide later, neither of which changed a
line here:

1. **`MAX_REDEEM_ATTEMPTS_PER_CHALLENGE = 5` against a five-send budget gives 25 guesses per
   address per hour.** That is deliberate and documented as a product. If a copier's support
   burden makes five too tight, the constant to move is this one, not the send budget.
2. **`verifiedAt` has no reader.** Kept because the schema promises it (decision 3). If the
   attempt record is never going to be read by an operator surface, the field and its
   stamper come out together.
