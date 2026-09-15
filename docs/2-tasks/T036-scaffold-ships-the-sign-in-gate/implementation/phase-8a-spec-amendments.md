# Phase 8a — the contract's own amendments

**Status:** done — the spec is prose, so there is nothing to typecheck and nothing was run.

**Files:** `docs/specifications/sign-in-identity.md` (only). `last_updated` bumped to
`2026-09-15`; `status` stays `approved-pending`.

**Not in this phase:** the eight superseded prose passages in `docs/guides/auth.md`,
`docs/concept.md`, `README.md` and `docs/guides/new-projects.md`; the open-membership
change list; the `convex/tsconfig.json` guide note; the migration note;
`next-release-queue.md`. Those describe a backend that is half-shipped and are Phase 8b.

---

## What changed, and where

Seven edits in five places. Every library citation below was re-read in
`node_modules/@convex-dev/auth` at **0.0.94** in this session, not carried forward from the
reviews — one of the line numbers they quote is off by one and is corrected here.

| # | Section | Kind | What it now says |
|---|---|---|---|
| 1 | *Constant shape, and what it protects* | defect | The open-model relaxation rests on *the open request path never consults registration state*, not on the fact disappearing |
| 2 | *Constant shape* | defect | The relaxation is conditional: dropped for branches the open path lacks, kept across the ones it has |
| 3 | *Constant shape* | addition | The branch-free-action-plus-scheduler shape is named as **the** mechanism; equalising work across branches is stated as unachievable |
| 4 | *Request without a library write* → the `ConvexCredentials` bullet | addition | `createOrUpdateUser` is not called at all on a credentials path |
| 5 | *What the library fixes, and what stays yours* | defect | `callbacks.beforeSessionCreation` recorded as a considered seam, and as deliberately unwired |
| 6 | *What the library fixes* → structural tests | defect | `store` is internal; the public surface is named exactly |
| 7 | *Anti-patterns this replaces* | addition | An index on the challenge's code hash |

Plus one staleness fix caused by edit 4 — see *The eighth edit* below.

---

## 1–3. `Constant shape, and what it protects`

The old text was one paragraph making one claim with one reason. It is now four, and the
order is deliberate: **mechanism first, then the narrowing.** The mechanism paragraph has to
come first because the old section asserted a property with no way to obtain it, which is
what let this task's own Plan claim it.

**The replaced reason.** *"Open sign-up removes the fact. There is no 'is this address a
member' to protect"* is gone. It is replaced by *this address already has an account here*
being still a fact — the ordinary account-enumeration leak — and by the narrower thing that
actually holds:

> What makes the relaxation safe is narrower and exact: **the open request path never
> consults registration state.**

That sentence carries the bold and the paragraph is built around it, per the brief's
instruction that the new reason be load-bearing. The spec's own attempt-record section
already implied it by marking `not-registered` and `inactive` closed-only; the amendment
links to it so the two halves are visibly one claim.

**The conditional form.** Stated as its own bolded sentence — *constant latency may be
dropped for the branches the open path does not have, and must be kept across the branches
it does have* — with `throttled` named as one the open path has, and the stopwatch shape
spelled out (`throttled → short-circuit, return` against `not throttled → write the
challenge, hand off to the scheduler, return`). Suppression is named as the identical
structure.

**The mechanism.** *"Equalising the work is not achievable"* is stated flatly, with the two
reasons it is not merely hard (the refusal branches are strictly ordered by work done, and
levelling them means running the registry lookup against a garbage string and writing a
challenge row for every probe — which puts a stranger's address into retention on refusal).
Then the shape that does work: the public action reads nothing, decides nothing, hands off
to `ctx.scheduler.runAfter(0, …)`, returns; latency independent of every branch *by
construction*; nothing on the measured path for a later reader to add a branch to.

The security review preferred **pad to a fixed deadline** (its option (a)); the design review
preferred the branch-free action. The brief settles it for the spec, and the spec now names
one mechanism rather than a menu — but the last sentence of that paragraph (*"the code names
the mechanism it is using"*) leaves a padded implementation able to say so honestly without
contradicting the contract.

**A fourth paragraph the brief did not ask for, kept because the brief's own reasoning
demands it.** The defect entry in `task.md` says the danger of the old reason is an
implementer who later adds a registration read to the open path — *welcome back* instead of
*confirm your address* — and so reintroduces the oracle while holding a document that says
timing does not matter. The new reason is only safe while its premise is true, so the
premise is written down as a condition a future change can violate: *an open request path
that starts reading registration state gives the relaxation back.*

---

## 4. `createOrUpdateUser` is not called on a credentials path

In the `ConvexCredentials` bullet of *Request without a library write*, as a second
paragraph, quoting the library verbatim:

> `dist/server/types.d.ts:143-144`: *"For 'credentials' providers, the callback is only
> called when `createAccount` is called."*

**Line correction:** the design review cites `144-145`. At 0.0.94 the two sentence lines are
**143–144**; `createOrUpdateUser?:` itself is at `:146`. The same two sentences recur at
`218-219` inside the `afterUserCreatedOrUpdated` docstring.

The paragraph then says the three things a copier needs in the same breath: the membership
decision belongs inside `authorize`; the callback stays defined only to keep the library's
default user handling (and the account-takeover default inside it) unreachable if a provider
is ever added; and — the part that makes it stick — **nothing says so when you get it
wrong**. The file typechecks, sign-in works, and the check never executes. It closes by
generalising to the rule that covers both mistakes: read the library's call order before
believing a gate is in force. In the e-mail shape the intuitive placement
(`sendVerificationRequest`) runs after the writes; here the intuitive placement
(`createOrUpdateUser`) does not run.

---

## 5. `beforeSessionCreation`

A new bullet in *What the library fixes, and what stays yours*, next to the
`createOrUpdateUser` / `afterUserCreatedOrUpdated` mutual-exclusion bullet, which is where a
reader looks for the library's seams. Both halves the brief asked for are in it.

Verified this session:

| Claim | Source |
|---|---|
| Called immediately before the session insert | `dist/server/implementation/sessions.js:41`; the `ctx.db.insert("authSessions", …)` is `:46`, inside `createSession` at `:40` |
| Refuses by throwing; banned-user check is its own docstring's example | `dist/server/types.d.ts:201-206`, example at `:190-199` |
| Not mutually exclusive with `createOrUpdateUser` | the exclusion note — *"This callback is only called if `createOrUpdateUser` is not specified"* — sits at `:214-215`, inside `afterUserCreatedOrUpdated`'s docstring only; `beforeSessionCreation`'s carries no such line, and its own says it runs on *every* sign-in flow (`:181-185`) |
| The only one of the four callbacks a credentials sign-in reaches | callbacks are `redirect` (`:129`), `createOrUpdateUser` (`:146`), `beforeSessionCreation` (`:201`), `afterUserCreatedOrUpdated` (`:221`). `handleCredentials` (`dist/server/implementation/signIn.js:102`) calls `provider.authorize` then `callSignIn` and nothing else — the `redirect` callback is reached only through `redirectAbsoluteUrl`, on the e-mail/phone branch (`signIn.js:71`) and the OAuth HTTP callback (`index.js:188`), never here |
| Does not run on refresh | `dist/server/implementation/mutations/refreshSession.js` calls `generateTokensForSession` (`:32`, `:49`, `:59`) and never `createSession` |

The bullet leads with what makes it tempting (it is the *only* seam that runs inside the
transaction that writes the session, and on this shape the only callback that runs at all)
and then refuses it for the three reasons from the security review: it adds nothing
`authorize` has already checked, it does not run on refresh, and a redundant second refusal
point reads as load-bearing when it is not. It ends by pointing liveness at the
authorization wrapper's per-call `users` read — which is what Phase 5a actually shipped, so
the spec and the code now say the same thing.

**This supersedes the design review's M3**, which asked for the opposite (wire it, as the
last atomic liveness check). The security review's counter is the one that holds: a session
minted for somebody deactivated microseconds earlier is denied by the next gated call
anyway, because `requireMember` re-reads the row on every call — and `beforeSessionCreation`
would not have helped the case that actually matters (the refresh loop), since it never runs
there.

---

## 6. `store` is not a public front door

The structural-test bullet keeps its content — the input that would succeed if the gate were
missing — and loses the implication that a browser could send it: *"sent straight at the
library's `store` mutation"* becomes *"driven at"*, with the harness named in the opening
sentence. A second bullet then states the correction outright, because the old sentence is
the kind a reader believes and stops checking:

- `store` is `internalMutationGeneric` — `dist/server/implementation/index.js:300`.
- `convex-test` can call it, which is what makes the assertion writable at all. What it pins
  is that the callback refuses, not that a stranger could have asked.
- The exposed surface is exactly `auth:signIn` (`index.js:253`), `auth:signOut` (`:290`),
  `auth:isAuthenticated` (`:310`) and the two `.well-known` routes (`:114`, `:131`).

**One precision the brief's list does not carry, added because this spec has an OAuth
axis:** `/api/auth/signin/*` and `/api/auth/callback/*` are registered too, but only inside
`if (hasOAuth)` (`index.js:144`; `hasOAuth` at `:34`). The four-item list is exact for a
deployment with no OAuth or OIDC provider — which is this scaffold's shape — and would be
wrong as an unconditional claim in a document whose other half is about OAuth.

---

## 7. An index on the challenge's code hash

A new bullet in *Anti-patterns this replaces*, placed after the never-verified-sweep bullet
and before the `maxFailedAttempsPerHour` one. It states the mechanism (with the index, a
redemption naming no address still finds a row), the alternative (key and index on the
normalised address alone, and a bare code has nothing to look up), and the reason it is an
anti-pattern rather than a preference: every implementation that has the index defends it
with a comment, and the comment is what the next reader simplifies away.

This is the spec catching up with what Phase 1 already shipped — `signInChallenges` is
address-keyed with no code-hash index.

---

## The eighth edit — staleness caused by edit 4

The *Key code* table said `createOrUpdateUser` is *"the one place the membership answer is
written down"*. After edit 4 the same document says the answer lives in `authorize` on a
credentials shape, so the row was left contradicting a section two screens above it. It now
reads *"where the membership answer is written down wherever the callback runs"* and carries
a closing clause pointing at *Request without a library write*.

Not a scope addition — it is the staleness the amendment itself created, which the working
contract puts inside the change that caused it. Nothing else in the table was touched.

**One place deliberately left alone:** step 4 of *Sign-in goes through the app's two
actions* (*"The library asks the app for the user"*). It is correct for the flow it
describes — an e-mail/phone provider, where `createOrUpdateUser` does run, before the
account and code inserts — and it already links to *Request without a library write* for the
divergence.

---

## What a reader of the spec now gets that Phase 8b still has to supply

The spec's *recommended* shape is still the library-e-mail-provider one with a ticket. This
task ships the pure-credentials shape instead, and the amendments make that shape's
constraints findable (edits 4, 5, 7) without restating it as the recommendation. Whether the
contract should lead with the credentials shape is a rewrite, not an amendment, and is not
in this phase or in Phase 8b as scoped.

---

## Questions

1. **Should the spec's recommended shape change from "library e-mail provider + ticket" to
   "pure `ConvexCredentials`"?** *Default (taken): no — amendments only, as briefed.* The
   seven edits make the credentials shape correct and findable; they do not promote it. If
   the answer is yes it is a separate pass over *Sign-in goes through the app's two
   actions*, *The callback's contract is a closed set*, *The ticket* and the *Key code*
   table, and it should be its own task rather than a phase of this one.
2. **The `#the-attempt-record` and `#the-account-takeover-default` anchors** are now linked
   from two new places. This repo has no markdown link checker, so they were verified by
   reading the headings, not by a tool. *Default: fine as is.*
