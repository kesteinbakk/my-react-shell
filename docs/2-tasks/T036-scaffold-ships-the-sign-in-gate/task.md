# T036 — the scaffold ships the sign-in gate

Status: in-progress
Worktree: (primary — this repo works on `main`)

## Main goal

A project copied from this scaffold starts with a backend sign-in contract that satisfies
[`docs/specifications/sign-in-identity.md`](../../specifications/sign-in-identity.md),
rather than wiring one from scratch. The scaffold stops shipping a client seam over an
empty `convex/` and starts shipping the half that decides whether a stranger can write a
row into `users`.

## User's goals

*Maintained throughout the task — every clarification the user voices is folded in here.*

- Do T036 as scoped in this document.
- (open) Whether the scaffold ships a **live** `convex/auth.ts` or a **template** the
  copier fills in — see *Decisions to settle* below.
- (open) Which membership model the shipped default assumes — see *Decisions to settle*.
- (open) Whether the five already-copied projects get migrated onto the shipped shape.

## Why

The scaffold ships `@convex-dev/auth` and `@auth/core` as dependencies and the client
seam, but `convex/` holds only `_generated`, `release.ts` and `schema.ts` — no `auth.ts`,
no provider, no gate, no sweep. `docs/concept.md` frames auth purely as a swappable seam.

Five projects copied from here then wired it five ways, in three different places, and two
of them left the default behaviour in place. The default behaviour is the defect:
`@convex-dev/auth`'s `createVerificationCode` inserts into `users` and `authAccounts` and
fires `afterUserCreatedOrUpdated` **before** `provider.sendVerificationRequest` runs, so the
place an experienced developer puts the eligibility gate is the place that does not gate the
data.

Current state of the five:

| Project | State |
|---|---|
| `offansk` | Gates before `signIn`; but consumes invitations at code-request time (its B014) |
| `kons-ev` | Gates before `signIn`, same shape as offansk |
| `ikomm-aksjer` | Accepts unverified rows knowingly; sweeps hourly; documented and tested |
| `keels-react` | Defect live, no sweep, no `crons.ts` (its B001) |
| `mini-competitions` | Six junk `users` rows on prod; the origin of the contract (its T052) |

## Scope

[`docs/specifications/sign-in-identity.md`](../../specifications/sign-in-identity.md)
(approved-pending) is the contract this implements — read it first; it is stricter than the
shapes above. Its statement: `users` holds registered people only, and **sign-in never
inserts**. The recommended shape is a lookup-only `callbacks.createOrUpdateUser` (which
replaces the library's user handling entirely) behind a gated request action issuing a
one-shot ticket the callback consumes, so the direct `auth:signIn` path fails identically
for every address.

What a scaffolded `convex/` should carry:

- The provider + `convexAuth` wiring with the gate in a placement the spec sanctions.
- A sweep for unverified identities, if the chosen shape can produce any. Its discriminator
  is **"never verified"**, never "not in the registry" — `~/Developer/ikomm-aksjer/convex/authSweep.ts`
  is the reference implementation (hourly, paged, cursor-continued, tested), so revoking
  somebody's access never deletes their identity.
- Rate limiting on the unauthenticated send endpoint: per-address **and** per-IP, a cooldown
  between sends, and a capped decaying failed-verification counter.
- A retention rule for whatever the challenge row stores.
- The login form validating the address before calling `signIn`. All five surveyed forms
  carry `noValidate`, which makes their `type="email"` inert; production rows exist for a
  pasted `mailto:` link and a pasted URL.

Note `createOrUpdateUser` and `afterUserCreatedOrUpdated` are mutually exclusive — the
latter is only called when the former is absent — so a project needing the after-hook for
its own stamping cannot use the pre-write hook. Say so in whatever the scaffold documents.

The table name is fixed: `createOrUpdateUser` must return `Id<"users">` and the library
hardcodes `insert("users", …)`. A project wanting a separate people registry keeps its own
(`appUsers` and friends) — worth stating, so nobody plans a rename that cannot happen.

## Decisions to settle (1c — with the user, before the Plan is final)

1. **Live `auth.ts` or a filled-in template?** The concept currently frames auth as a
   swappable seam; shipping a live provider narrows that. A template ships the contract
   without the working code; a live file ships working code that presumes an answer to (2).
2. **Which membership model does the shipped default assume — open or closed?** The spec
   explicitly refuses to answer this ("a product decision"), and the two answers put the
   `users` insert in different places. A scaffold must either pick one, ship both, or ship
   neither and make the copier choose.
3. **Which mechanism — mailed one-time code, OAuth, or both?** The spec's two axes are
   orthogonal; OAuth drops the ticket, the attempt record, the challenge table, the bot
   gate and the whole mail-deliverability section, and replaces them with the
   account-takeover default (`allowDangerousEmailAccountLinking`).
4. **Do the five copied projects get migrated?** Out of this repo's scope to *do* —
   cross-project edits need their own approval — but it decides whether this task also
   produces a migration note.

## Substrate T037 is blocked on — name it, don't widen for it

T037 is filed `blocked` and sequenced after this task; whatever shape lands here decides
its shape. Five pieces it needs, each of which the contract above already implies, so
none of them widens this task's scope — they only need to be **named and exported**
rather than left implicit:

- **A `users` table it can key on**, and a stated answer to whether that is the library's
  `users` or a separate registry beside it.
- **Gate builders, named and exported, as the single thing every function routes through**
  — a write gate for a signed-in person, a read gate for an admin, and a system gate for
  crons/prunes. T037 wants `memberMutation` / `adminQuery` / `systemMutation`; a different
  vocabulary is fine as long as it is one vocabulary.
- **A `crons.ts`.** The contract's prunes need one regardless (attempts, tickets,
  `authRateLimits`, expired challenges); T037 adds a retention line to the same file.
- **An erase-member path.** Already required by the contract — *"erasure is one path:
  delete the `users` row and every library row keyed on it"* — and the easiest to
  foreclose, because a user-keyed table is only reachable through its index once the
  `users` row is gone.
- **A `gates.test.ts`** pinning "no unauthenticated write endpoint", alongside the
  contract's own structural tests.

Reference for the gate-builder shapes: `~/Developer/rsornaments` at `f05991f` —
`convex/gates.ts`, `convex/clientErrors.ts`, and its `clientErrors` schema entry.

**The erase path must name the table it walks.** If this task lands a separate app-side
registry beside `users`, then the app's notion of a person and the auth identity are two
rows, and erasure walks one of them while anything user-keyed is keyed on the other. That
join has to be exact: once the row is gone, the index is the only thing that can still
reach the dependent rows, so a near-enough join silently orphans personal data. Whichever
shape lands, the erase path states which table it starts from.

**Precision on `ConvexCredentials`, verified against the installed 0.0.94** — the loose
form of this claim must not travel, because a reader who takes it at face value designs
around a problem that does not exist:

- `ConvexCredentials`' `authorize` returns `{ userId: Id<"users">; sessionId?: … } | null`
  (`node_modules/@convex-dev/auth/dist/providers/ConvexCredentials.d.ts:44-55`), and a
  session is typed `userId: Id<"users">` alongside `sessionId`
  (`dist/server/implementation/index.d.ts:196-197`). **A session references a `users` row
  by construction.**
- So the true claim is the narrower one: **`ConvexCredentials` writes nothing during the
  challenge phase.** The *library* touches none of `users` / `authAccounts` /
  `authVerificationCodes` on this path — the **app** supplies the `userId` from inside
  `authorize`. That is exactly the *sign-in never inserts* invariant, and it is what
  removes the sentinel row and the sweep. A `users` row still appears at successful
  sign-in.
- Consequence for T037: at the moment a person can call a mutation they have a `users`
  row, on **both** sides of the membership fork — so keying on `users` is safe.
- Worth carrying into the Plan: `authorize` can **decline by returning `null`**, which is
  the polite refusal the e-mail-provider path structurally cannot give — the spec records
  that `createOrUpdateUser` must return `Id<"users">` with no null and no sentinel union,
  so its only refusal is a throw that aborts the whole `auth:store` mutation.

**…and the trap inside that finding, which must be written down next to it.** A refusal
that is a return value is *not* automatically a silent refusal. `null`-vs-`throw` is a
difference in the **server's** control flow; enumeration resistance is a property of what
the **browser** can distinguish, and the two come apart easily — the credentials shape
makes them come apart *more* easily, because it hands you a convenient place to branch.

- The requirement is unchanged from the spec's *Constant shape, and what it protects* and
  from `code-craft.md` → *A login field writes a challenge, never an identity*: respond
  identically for a known, unknown, ineligible **or mistyped** address.
- So **every refusal class returns `null` by the same path, doing the same work.** Not
  `null` for ineligible-but-known and a throw for unknown. And not `null` for both where
  one is reached after a registry lookup the other short-circuits past — that is the same
  oracle, measured with a stopwatch instead of read off the response, and an
  unauthenticated endpoint is exactly where someone is willing to use a stopwatch.
- State the property in its true, narrower form. Not *"we refuse by returning `null`, so
  we are not an oracle"* — a sentence a later reader believes and stops checking. The
  property that holds is: **refusal is indistinguishable when every class reaches the same
  return by the same work**, which is a constraint on our implementation, not a gift from
  the library. The credentials shape moves the enumeration guarantee from *structurally
  impossible to get right* to *possible to get right and easy to get wrong*.
- **The membership fork decides how much of this applies — and the two halves must not be
  dropped together.** Per the spec's *Constant shape* section: under **closed** membership
  both halves hold, because the endpoint is protecting the fact *this address is a
  member*. Under **open** sign-up that fact does not exist — anyone can make any address a
  member by typing it — so the constant-**latency** half can legitimately be dropped, and
  dropping it stops charging every real user the worst-case latency. Constant **shape**
  stays either way, for a different reason that has to be stated or it goes out with the
  latency: a differentiated response is a **budget probe** (*am I throttled yet?*,
  answered for free) and a **suppression-list oracle** (a distinct "this address is
  blocked" reply is how a decision made about a person leaks to that person, and to
  anyone who types their address).

## Baseline

See [`baseline-review.md`](baseline-review.md) — current state of `convex/`, `src/auth/`,
the installed `@convex-dev/auth`, and the reference implementations in the copied projects.

## Plan

*Written in 1c, after the baseline lands and the decisions above are settled.*

## Implementation Status

| Phase | Status | Agent | Summary | Detail |
|-------|--------|-------|---------|--------|
| 1b Baseline | in-progress | code-investigator | — | `baseline-review.md` |

## Follow-ups

*Populated as the task runs; every item ends `done` or `deferred → <destination>`.*

- T037 (`scaffold-records-what-the-error-boundary-caught`) is **blocked on this task** — it
  needs the `users` table, the gate builders, and `crons.ts` that T036 decides the shape of.
  Sequence T037 after this.

## References

- `docs/specifications/sign-in-identity.md` — the contract
- `docs/guides/read-by-all/code-craft.md` → *A login field writes a challenge, never an identity*
- The `react-framework` skill's non-negotiables, which already point here
