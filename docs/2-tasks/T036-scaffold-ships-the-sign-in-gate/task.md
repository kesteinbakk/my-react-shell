# T036 — the scaffold ships the sign-in gate

Status: planning

## Goal

A project copied from this scaffold starts with a backend sign-in contract that satisfies
`docs/specifications/sign-in-identity.md`, rather than wiring one from scratch.

## Why

The scaffold ships `@convex-dev/auth` and `@auth/core` as dependencies and the client seam,
but `convex/` holds only `_generated`, `release.ts` and `schema.ts` — no `auth.ts`, no
provider, no gate, no sweep. `docs/concept.md` frames auth purely as a swappable seam.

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

`docs/specifications/sign-in-identity.md` (approved-pending) is the contract this
implements — read it first; it is stricter than the shapes above. Its statement: `users`
holds registered people only, and **sign-in never inserts**. The recommended shape is a
lookup-only `callbacks.createOrUpdateUser` (which replaces the library's user handling
entirely) behind a gated request action issuing a one-shot ticket the callback consumes, so
the direct `auth:signIn` path fails identically for every address.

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

## Open questions

- Does the scaffold ship a working `auth.ts`, or a documented template the copier fills in?
  The concept currently frames auth as swappable; shipping a live provider narrows that.
- Whether the five existing projects get migrated onto the shipped shape, or keep theirs.

## References

- `docs/specifications/sign-in-identity.md` — the contract
- `docs/guides/read-by-all/code-craft.md` → *A login field writes a challenge, never an identity*
- The `react-framework` skill's non-negotiables, which already point here
