# Code-craft universals — all coding roles

Framework-neutral rules for any agent that writes or changes code. Synced to every
project's `docs/guides/read-by-all/`.

## State has one owner

- **A record with a lifecycle gets an engine** — its states, the moves between them and
  what each state allows, in one table. A mutation asks the engine; it never re-checks a
  status itself. A new state is a new row, not new `if`s. The engine also answers "what
  may this caller do now", and that answer goes to the client.
- **A screen reads state from a provider.** Each domain object a screen sits inside
  (current user, project, agreement…) has one provider exposing one strictly typed state
  object (a context holding a store). It owns the reads, the writes and the optimistic
  update; components read its state and call its actions, and never derive a status, a
  lock or a permission themselves.

Review finding: a status check outside the engine, or a component deriving state.

## No silent defaults for absent values

A possibly-absent value is **checked, not defaulted** — server- and client-side.
Never paper over a null-ish value with `||` / `??` / a ternary and a literal.

- Split the states: `if (v === null)` handle the known-empty case; `if (v === undefined)` **throw**, unless absence is genuinely valid here.
- `||` is doubly wrong — it also swallows `0`, `""`, `false`.
- **Dev-shaped fallbacks are the sharpest trap:** a literal shaped like the dev value (`localhost`, a port, an `http(s)://` origin, a test key) passes every local check and fails only in production.
- A real default is a deliberate, environment-identical choice (a UI prop default, a documented constant) — never a patch over "the value didn't arrive."
- **Legacy-absent is the one legitimate literal fallback** — a field optional only because it postdates existing rows. Declare it once at a named site, commented with which rows can lack it; never at each read site, and never sharing its literal with the *new-value* default (args-absent and stored-absent are separate decisions).

## Investigation is not a code-change task

An investigation, review, or opinion request ("how does X work", "is this a good
pattern", "should we…", "what would it take to…") asks you to **read and answer** —
not to change code. Answer first; propose changes as a plan and wait for a go-ahead.
Only an explicit change instruction ("implement", "add", "fix", "refactor")
authorizes edits.

## Screens follow the design base

How a screen looks and behaves — copy, layout, controls, tables, cards, dialogs,
navigation — is `design-base.md` in this folder (plus the project's `design-local.md`).
Read it before any change that renders to the user.

**A spec says what the user can do, never where the control goes.** A task or spec that
names a slot ("in the ⋯ menu", "a button under the table") is read as the action, and its
place comes from design-base and the kit's catalog. Where they disagree, follow
design-base and name the deviation in the report — never silently, and never write a test that pins a slot design-base
forbids. That the kit accepts and renders a shape is no evidence it is right: where the kit
draws something different from its docs, propose the kit change and ship nothing different.

## What commits a write — who else will see it decides

The fork is **who sees the result**, not what the widget is. Settle it before
building: *can another user's screen show this value?*

- **No — private to the author** (own fields, settings, notes, selections):
  **it saves itself.** Text debounces; a click, toggle, or select writes on
  change. No save button, no confirm step.
- **Yes — others will see it** (a chat message, published content, anything
  broadcast): **an explicit action commits it** — Enter or Send in a composer, a
  Publish button. Autosave here broadcasts keystrokes. Decide too whether it
  needs two stored states: a draft that saves itself while typing, which the
  action promotes to the published version. Text typed in a modal is the small
  case — the primary accept/OK/publish button commits it; closing without it
  doesn't.
- **The screen states which state it is in** — draft vs published, and what the
  other party sees right now.
- **Can't answer it? Ask the developer** — especially when anyone else could be
  listening to the same record. Guessing either broadcasts a half-written
  thought or silently drops one. It is a design question, so it is asked before
  the work, not discovered in review.

**The unit of a self-saving write is the field, never the form.** Each field owns
its own save state and a patch carrying only what it changed. A form-wide status
reports a write to every control on screen, most of which were not written; a patch carrying a sibling's value overwrites that sibling with whatever the
local copy happened to hold. And a controlled input is never driven by the live query
its own writes update — the echo lands on the keystrokes typed while it was in flight.
Hold the text locally and reconcile on focus loss, or on a change this field did not
cause; suspending adoption "while saving" only defers the overwrite to mid-sentence.

**Never lose typed input:** a reload, a navigation, or an accidental close must
not discard what somebody typed — drafts survive, that's the trade for having no
save button.

**IMPORTANT — what is sent is what the user approved. Never break this.** Never add
code that changes a user's draft or output at or after the act that sends it — Send,
Publish, submit, a sign-off — so the recipient sees something different from what the
user saw and approved. The send adds, removes and rewords nothing: no extra mark, label,
status line, recomputed block or tidied sentence. Anything the recipient should read
belongs in the draft, where the user sees it before sending. A generated part resolves
the same in the preview as in the sent copy; if it would not, fix the preview. The only
stamps are the sending act's own (its date, who sent it), and the draft already shows
them. Real case: an award letter got a "selected" mark on the winning offer added at
sending — a mark the buyer never saw in the draft they approved.

**Save feedback is silent by default.** A self-saving write shows no success
state — no "saved" indicator, no spinner, no toast. An inline indicator is an
exception the owner approves per surface; where one is approved it fades in and out
in a fixed slot, **never reflowing the content around it**. A failed write always
speaks: inline, plus an error toast when a click the user expected to save didn't.
Success toasts are for weight, not for saving — deletion, publishing. A destructive
action gets a confirm dialog *or* an undo toast, never both
(design-base [confirm-only-irreversible]).

**The screen changes on the action, never on the reply — banned otherwise.** Every
write — a keystroke, a toggle, a select, a create, a delete, a reorder — shows its
result the instant the user acts; the server confirms in the background. A view
that sits unchanged, disabled, or spinning until the mutation returns is a defect,
however fast it feels on a local backend. Convex: `withOptimisticUpdate` on the
mutation, or local state the control renders from, set before the call. A failed
write rolls the change back and speaks (above).

A create shows its row at the click under a temporary key, swapped for the real ID on
the reply; only what needs that ID (navigating to the new item) waits for it. Disabling
the button while the write runs is not the fix — it is the defect above. Where only one
may exist (a single open draft), the server makes the create idempotent; the button
does not guard it.

## Every input restriction is checked in the input first

If anything downstream rejects a value — a Convex validator or handler check, a
schema, a regex, a length or range limit, a uniqueness check, a later step in the
same flow, or a test that asserts it — the field itself warns while the user is
still on it: native constraints (`required`, `min`/`max`, `maxlength`, `pattern`,
`type`) or the kit field's error state, with a message saying what is allowed.
Submit stays possible only for values the server would accept; the server keeps
its own check (it is the guard, the field is the guide).

Before shipping a form, grep the write path for every check on each field and
mirror each one in the field — one shared constant or validator for both sides,
never two copies of the limit. A form whose first word about bad input is a
failed save, a toast, or an error two steps later is a defect, not a v1.

## "Works in dev" is no signal for a prod-only failure

Bugs that live in the dev↔prod gap (CSP, env resolution, build-time inlining,
minification, SSR) never reproduce locally. When diagnosing one, **verify by
inspection** of the prod-path config/build — not by confirming it works in dev,
which proves nothing about the failing case.

## A caught error is evidence — record it before you render anything

An error boundary is the one place the app is holding the failure in its hand. One
that renders a message and discards the `error` destroys the only record that will
ever exist, and does it in production, where no console is open. Record first — a
console line in dev, a stored row in production — then draw. A router that clears the
boundary on the next navigation (TanStack Router does, by default) sharpens this: the
evidence disappears exactly as the reader walks away from it. A stored row tied to a
person is personal data — name it in the erasure path and the privacy policy in the
same change.

**Half of what a boundary catches is not an error.** Where routes are code-split, a
failed module fetch means the tab is out of date — the deployment moved under it, or
the dev server restarted — so reload it once rather than telling a reader something
went wrong. *Once* is load-bearing: claim the reload in storage that survives the
reload it authorises, and fail closed — a store that cannot be read or written means
the error screen, because a reload that cannot be recorded repeats forever. Say on the
far side why the page refreshed itself.

## What production needs by hand is queued, never mentioned

Code reaches production through the release. Everything else reaches it only because
somebody ran or checked it — and that somebody is rarely the agent that did it first. Three
kinds:

- a **backfill, seed, migration, retirement or one-off mutation** an operator has to run;
- **dev-database work you did while building or testing** that prod also needs — a seeded
  reference row, a config record, a repaired field, a cleanup. Dev is the rehearsal; the same
  change reaching prod is a separate act;
- a **post-deploy verification** — the screen, flow or number somebody must look at on prod
  before the release counts as done.

None of them is finished until its row is in the project's release queue — `find docs -iname
'next-release-queue.md'`, beside the release runbook; create it from
`~/Developer/dev-docs/docs/guides/next-release-queue-template.md` if the project has none —
in the same change:

| Added | What | Why it is needed | How to run / check | When | Status |

**When** is `before deploy` or `after deploy`: a backfill of a field this release adds can
only run once the new schema is live. A run on dev alone has changed nothing anyone uses, so
the row stays pending until it has run on prod and been read back. A closing aside in a
report is not a handoff.

A data operation **takes an `apply` argument and defaults to a dry run** that reports what it
would change. One whose first run is the real one against production has no safe rehearsal,
whatever the queue says.

**A project with `docs/release-steps.json`:** a backfill, migration or check a program can run
is a step in that file instead of a queue row, in the same change
(`~/Developer/dev-docs/docs/guides/release-steps-template.md`). The queue keeps the rest.

## Don't silently reduce scope on a port or refactor

Moving or reimplementing code carries **all** of its behavior across. If a port
would drop a case, a prop, an edge-handler, or any capability the original had —
carry it across. One you truly can't goes first in the report. Silently shipping a smaller thing than existed is a scope
regression, not a simplification. Before the old location goes, inventory it (files,
exports, routes, prose and copy) and map each item to its new home or a written
retirement — content fails no typecheck when it is lost.

## Edit by anchor, never by pattern

A scoped change is made on the entries it names — never a `sed` or replace-all over
every matching line: identical lines in one file often serve different entries. Read
the diff back and confirm each removed line belongs to the target.

## Prove a gate before the irreversible act

Before a pause, cutover, redirect or release that can't be walked back, ask which
checks stop being possible after it, and run those first. Evidence names the object
actually read (the served bundle, a `git ls-remote`, a row count) — never "the push
succeeded". A grep that finds nothing is confirmed with a differently-shaped check.

## Recovery paths are bounded

Every retry, error-boundary reset, re-fetch or reconnect carries a circuit breaker
(e.g. 3 attempts in 30 s), then stops and shows a hard error with Reload / Sign out.
Reset the counter only when the next real call succeeds — a refreshed token is not a
fixed problem.

## Removing a value is a sweep the compiler only half-runs

Deleting a union member, a capability, or a name leaves consumers holding a branch
for a state that can no longer occur — and neither a clean typecheck nor a clean
grep says so.

- **The compiler sees the least.** An `as const` map keyed by a union fails only when
  a member is *added* (at the index site). A member **removed** is an error nowhere —
  a wider key set is legal — so the map keeps the dead key and goes on rendering it.
  Annotate every union-keyed map `Record<TheUnion, …>`, which fails in both
  directions, and write its comment about **removal**: that is the direction that
  ships a false statement to a reader.
- **A grep returns questions, not hits.** Some occurrences name the old world on
  purpose — a comment recording what something used to be, a fixture pinned to the old
  shape, a migration note, a detector whose job is to list retired names. A blanket
  substitution rewrites those too, and renaming a detector's list makes what it
  detects undetectable.
- **Nothing at all sees prose.** A guide, spec, or docstring asserting the capability
  you just deleted stays well-formed and wrong.

## Who sees it? — local-vs-shared is a user decision

In an app with more than one concurrent user, a control whose effect could plausibly
be visible to others — a highlight, reveal, pointer, presenter tool, anything driven
by clicking another user's data — carries a local-vs-shared fork. Client-local state
is the smaller diff, never the default answer. If the concept doc doesn't settle it,
ask with the start-of-task questions — met mid-run, ask and build what doesn't depend on it. Same fork from the data side: stripping a field from what a role
receives forecloses every shared view built on it — say so before shipping the strip.

## User data separation is built from day 1 — never "later"

Security and user/tenant separation ship **with** the feature — never "build now,
separate later." A version that cuts this corner may exist only when the user
explicitly asked for a temp build. This is a boundary like "never commit secrets,"
not a preference.

For **user-authored content** (chat/AI-chat messages, notes, comments, drafts,
uploads, saved searches), visibility scope is a trust-boundary decision:

- **Default = private to the author.** The schema carries an owner column from the
  first commit; every write stamps it, every read filters on it.
- **Any wider scope (team, all members, public) is a user decision.** Propose it
  when it fits; never default to it — not for "v1 simplicity," not because the app
  is "internal." One sentence settles it: "Chat threads: private per user, or
  shared for all members?"
- **"Fine for v1" is the tell.** Widening visibility is a silent security decision,
  not a simplification. Simplify by cutting features, never by cutting boundaries.
- AI chat especially: users bring ChatGPT-grade privacy expectations, so a shared
  AI thread is the surprising design even where a shared feed elsewhere is normal.

## A login field writes a challenge, never an identity

An identifier typed into a public sign-in box is an **unproven claim**. What it may create
is a short-lived challenge row — the identifier as typed, a hashed single-use secret, an
expiry. **An identity row appears only once somebody has proved control of the address.**
Every mature auth product defers user creation to redemption, or marks the early record
with a state whose name says it is not a user yet.

- **Answering identically is not the same as accepting the row.** Enumeration-resistance
  (respond the same for a known, unknown, ineligible or mistyped address) and no-junk-rows
  are both achievable at once — key the challenge on the address string rather than on a
  user. An agent who believes it must choose will trade away the guarantee it finds easier
  to give up and call it a principled decision. If a library genuinely makes them conflict,
  name the constraint; never drop one silently.
- **Check where your eligibility gate actually runs.** The intuitive place — inside the
  provider's send callback — is usually *after* the framework has written its rows. Read
  the library's call order before believing a gate is in force: a gate that only stops the
  mail is not a gate on the data.
- **The send endpoint is unauthenticated, so it is rate-limited on its own terms** — a few
  sends per hour per address **and** a per-IP ceiling, a cooldown between sends, and a
  capped, decaying failed-verification counter. A per-address limit alone bounds nothing;
  the attacker picks the addresses.
- **An address a stranger typed gets a retention rule in the same change.** It is personal
  data and the necessity ends when the code expires. Over-retention is one defect; a row in
  a table called `users` describing somebody who is not one is the sharper one.

## Security guards fail closed

Every security decision — a runtime auth or access check, a build or deploy guard, a
release check, a CORS or origin list, a flag that unlocks a bypass or an admin surface —
yields the **most restrictive outcome unless one exact, expected combination is present**.
A guard names the single safe case and refuses the rest; it never lists the dangerous
cases and allows the rest.

- **Gate on an allow-signal, never on the absence of a deny-signal:**
  `enabled === "true"` denies when unset; `disabled === "true"` allows when unset.
  "Throw unless this is a preview build pointed at the dev deployment", never "throw
  if this is a production build".
- **Every mistake lands on the safe side** — a renamed or unset variable, a typo in a
  literal, a value outside the expected set. If any of them reaches the permissive
  branch, the guard is wrong.
- **An unexpected value is an error, not a default.** A flag that should be `"true"` or
  unset and reads `"1"` or `"TRUE"` stops the build or the call with a message; it
  never quietly becomes either answer.
- **A denylist keyed on an environment-provided value is fail-open** — "refuse if the
  deployment is the prod slug" lets everything through on a wrong literal or a missing
  value. An allowlist of the exact safe value fails closed. Better still, a signal
  that cannot exist in the protected environment: register a dev-only auth provider
  only when `X_ENABLED === "true"`, so it is absent from the prod bundle rather than
  present-and-guarded.
- **This overrides task scope.** A fail-open guard is fixed where you find it, in-task
  or not, and named in the report; a read-only review role reports it as Critical —
  even when a second, fail-closed layer still protects the data.

## Reuse before you build (Rule of Two)

Before writing a new component/util/pattern, check whether one already exists.
The moment something is needed a second time, extract the shared piece and have
both call sites use it — never a second copy. A first use may stay where it was
written.

"Already exists" includes the design system, not just this repo (`design-base.md`).

## Zero effect means wrong diagnosis, not a wrong value

If a change (a CSS property, size, spacing, a className, a config value) has no
visible effect at all, do NOT simply increase the value and try again. Zero effect
means your mental model is wrong — the change isn't reaching the target, a parent
constraint overrides it, the class isn't applied, or you're editing the wrong file.
Stop, diagnose why it had no effect, fix the root cause, then apply the correct
value once.

A visual tweak is judged on a screenshot, never on a computed estimate alone: change
one variable at a time, and measure text ink with `canvas.measureText`
(`actualBoundingBoxAscent`/`Descent`), not a cap-height guess.

## References are IDs, never values

When one row refers to another, the reference is the target's `_id` (or the
store's equivalent primary key) — never a name, an e-mail address, a title, or
any other value someone can edit. Joining on a mutable value turns a rename into
a cascading migration across every table that copied it, and what actually
happens is that the screen for editing the value gets dropped. A design that does
it is a defect, not a preference, unless the user approved that shape for the
case at hand.

- The one exception is a **slug minted once for identification and never
  edited**, and only where an ID cannot serve — an identifier that must survive
  an export/import round trip, or be addressable from outside the database. Name
  why the ID cannot serve; "the slug is already there" is not a reason.
- Where a mutable value is *already* the key, name it as debt with the tables it
  spans before anything adds another copy.

## Persist a stable key, never a translated label

A value that gets **stored** (DB, URL, config, a select's value), **compared**, or
**used as a map key** must be a language-neutral machine key — resolve the human
label at render through the project's i18n layer. Storing the display label couples
data to one locale, silently breaks key-based lookups (`map[storedLabel]` misses),
and drifts the moment the copy is reworded — environments end up holding different
spellings of the "same" value.

- A stored enum lives once in a config SSOT (`key → { labelKey, … }`); selectors,
  filters, and lookups all read that one record.
- Seeded and default rows count: a name the app ships as its own (a default
  category, status or template) is keyed like any label; demo rows standing in for
  user input are written in English.
- When migrating a persisted field from label to key, **grep every render site**
  and apply the label resolver at *each* one — not just the form; a sibling display
  path (a generated document, a summary line, a badge) will otherwise print the
  raw key.

## Tests assert behaviour and data, never copy

Copy lives in the locale files and changes freely; the project's locale tests cover it
once (key parity, and that the translation layer resolves a key). No other test asserts
wording. A UI test finds an element by role — its name, where one is needed, taken from
the translation layer by key, or a test id; never a literal string — and asserts what
happens and what data shows. A test of generated text (e-mail, PDF, notification)
asserts its structure and the data filled in, not its sentences. Literal wording only
where the wording is the feature (legal text).

## Dates and times follow the reader's locale

Every date and time a reader sees — screen, e-mail, PDF, generated text — is formatted
by `Intl` (`DateTimeFormat`, `RelativeTimeFormat`) in the active locale: never a
hand-built or fixed pattern (`'dd.MM.yyyy'`, a date-fns format string) and never a
hardcoded locale. Code picks *which* parts show (weekday, date, time); the locale owns
order, separators, words and the 12/24-hour clock, so a new language needs no date work.

- Stored and transmitted values stay machine form (epoch ms, ISO 8601).
- No date library for display; one is for arithmetic only, if at all.
- A house style ("capital weekday") is applied to the `Intl` output, not by rebuilding
  the pattern.
