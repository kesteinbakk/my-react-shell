# Code-craft universals — all coding roles

Framework-neutral rules for any agent that writes or changes code. Synced to every
project's `docs/guides/read-by-all/`.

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

## Build only what was asked — no unrequested UI, no unrequested copy

The request is the whole deliverable. A button means the button — no helper line
under it. A title means the title — no subtitle, no lead paragraph, no
"Created by … · date" row. A table means the table — no note above it explaining
how to use it. Safety UI around destructive actions follows "Confirmations only
for the irreversible" below — never invent guards beyond that pattern.

**Describing behaviour is an implementation instruction, never authorization to put
that explanation on screen.** "Show the icon when X", "the remainder is allocated by
hand" tell you what to *build*. Build it; say nothing about it in the UI. Only an
explicit content request ("add a note explaining X") authorizes copy.

**An optional prop is not a request.** A component offering `subtitle`,
`description`, `hint`, or `helperText` offers a slot — it doesn't ask you to fill it.
Leave it unset.

**A select's option is its name — nothing else.** No explanation ("Role — can
prepare bids but cannot deliver") and no secondary data (an email after a person's
name, an ID, a count) in an option or the closed control unless the user asked for
it: it crops, wraps and can't be scanned. Normally the name needs no gloss. If one is
truly needed, it is one small line *below* the select that changes with the selected
value — never inside the options.

**The top of a view belongs to the main content.** After the page title comes the
thing the route exists to show — the table, the form, the register. Nothing stacked
in between: secondary facts (author, timestamps, counts) go on the title line or
further down, and a value already visible a row away is never restated.

The gate is binary and settled before you write the line: **did the request name
this text?** If not, it doesn't ship.

## Confirmations only for the irreversible

A confirm dialog is correct only for an action that cannot be undone (destroying
data with no recovery, putting something into force, removing your own access). A reversible action is never
guarded with "Are you sure?" — that's a defect, not caution. If it needs a safety
net at all, the pattern is **act, then offer undo**: a toast "Deleted X. [Undo]".

## The remove control follows what disappears

- **One item goes, the row stays** — a role, tag or recipient shown as a pill inside the
  row: the ✕ sits on that pill.
- **The row goes** — the person, record or seat the row exists to show: a delete
  control for the row.
- **The thing a dialog edits goes** — its delete lives on the thing where it is listed
  (row or context menu), not inside the dialog that edits it.

Emptying a row by removing its last pill is still a pill-level act and keeps the ✕.

## A row is expensive — spend it on a row's worth of content

Vertical space is the scarcest thing on a screen, and the rows at the top cost the
most: each one pushes what the reader came for further down, and inside a dialog the
entire budget is a few hundred pixels. A single control alone on a full-width line,
the rest of it empty, is a row spent on nothing.

**The test is binary: above the content, a control opens a new row only when the
row above has no room left at that width.** The title, a view toggle, a print
button and filters share one line — title left, controls right. One control per
row, stacked or centred under the title, is never right.

So use the rows that already exist before adding one. A kit's page header and dialog
header each expose an **action slot** beside the title and the close button — that is
where a header action goes. Building a row of your own above or below that header
spends the space *and* leaves the kit's slot visibly empty. The same holds without a
kit: a lone control above a table or list belongs on the heading line.

A dialog's actions have three homes: the header action slot, the footer beside Close,
or in the body next to the content they act on (an add under the list it adds to).
Never a row of their own between the body and the footer.

**A pane never takes a pixel height.** A list, thread or editor with its own scroller
fills the height its parent has left (`flex: 1; min-height: 0` down an unbroken flex
column); a fixed `h-[Npx]` / `vh` is right on one screen size and a second scrollbar on
every shorter one.

## Creating a thing takes you to the thing

A create action is a request to **work on** the new item, not to add a row to a list
somewhere. On success the app opens the new item and focuses the control it exists
for — the composer in a new chat, the first empty field in a new record — so the
cursor is already where the next keystroke belongs.

Leaving the reader on the screen they were already looking at while the new chat,
group, or record lands at the bottom of a list (or out of view entirely) is a defect,
not a neutral choice: they now have to go and find the thing they just made, and
whether it was created at all is something they have to check. Navigating there but
focusing nothing is the same defect one notch smaller.

The exception is a **bulk create** — the reader is plainly adding several in a row
(tags, rows, invitees). Stay put, and show the new item arriving where it landed.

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

**Save feedback is silent by default.** A self-saving write shows no success
state — no "saved" indicator, no spinner, no toast. An inline indicator is an
exception the owner approves per surface; where one is approved it fades in and out
in a fixed slot, **never reflowing the content around it**. A failed write always
speaks: inline, plus an error toast when a click the user expected to save didn't.
Success toasts are for weight, not for saving — deletion, publishing.

**The screen changes on the action, never on the reply — banned otherwise.** Every
write — a keystroke, a toggle, a select, a create, a delete, a reorder — shows its
result the instant the user acts; the server confirms in the background. A view
that sits unchanged, disabled, or spinning until the mutation returns is a defect,
however fast it feels on a local backend. Convex: `withOptimisticUpdate` on the
mutation, or local state the control renders from, set before the call. A failed
write rolls the change back and speaks (above).

## An action's glyph is the kit's

Add, edit, delete, copy, download, upload, save, search, refresh, settings, close and
more are drawn by the design system's action glyphs everywhere they appear — button
(`ActionButton action=…`), menu row (`action`), menu trigger (the default), anywhere
else (`ActionIcon`). Never redraw one in an app registry, never override a preset's
glyph with `icon`, never ship the control without it. An app registry holds domain
glyphs only. If the kit can't put its glyph where you need it, that is a kit gap:
propose the kit change rather than working around it in the app.

## A check mark reports state — never a control's resting glyph

✅ ☑️ 🔘 and their SVG twins mean *this is on*. They are right in a badge, a status
line, a completed-item row — anywhere the UI is reporting. Inside a button they claim
a state the control does not have, and a reader cannot tell a button that looks ticked
from a checkbox that is ticked. A kit whose icon seam can render emojis produces this
the first time someone reaches for the obvious "confirm" glyph, because the call site
never chose the emoji. (A check that appears *after* the click, as transient
confirmation, is reporting state and is fine.)

## A control matches its stack

When a component sits in a stack of siblings that fill their container and it
doesn't, that's a defect until proven deliberate. Common mechanism: siblings
stretch under flex `align-items: stretch` while a kit input opts out unless given
its width prop (`fullWidth`) — two defaults disagreeing is nobody's decision, so
make the stack agree.

## "Mobile" means a phone — a tablet keeps the desktop answer

The owner's screen words name the design system's tiers: **mobile / phone < 768 px**,
tablet 768–1023, desktop / laptop 1024–1439, large desktop ≥ 1440.

- **"On mobile we do X" changes phones only.** Tablets keep exactly what desktop
  does — no value of their own, and not the kit's below-desktop chrome collapse
  (that covers phones *and* tablets; it is not "mobile").
- Think tablets should get X too, or unsure? Ask, with your recommendation. Until
  answered, tablets stay with desktop.
- Read the tier from the kit's helper, never a hand-rolled px. A request naming no
  device ("small screens") → ask which tier.

## Six or more options gets a free-text filter

Any place the user picks from a list that can reach ~6 options — select, dropdown,
combobox, a card grid, any picker — ships a free-text filter that narrows the
options as they type. Judge by the maximum the data can realistically reach, not
today's seed rows. The filter sits with the options it narrows (inside the dropdown,
above the grid) and matches the visible label, case-insensitively.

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

## Don't silently reduce scope on a port or refactor

Moving or reimplementing code carries **all** of its behavior across. If a port
would drop a case, a prop, an edge-handler, or any capability the original had —
**STOP and ask.** Silently shipping a smaller thing than existed is a scope
regression, not a simplification.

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
**STOP and ask.** Same fork from the data side: stripping a field from what a role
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

**"Already exists" includes the design system, not just this repo.** A project on a
component kit gets its recurring situations named there — the create/add action, the
header action zone, the empty-state add affordance — and a hand-rolled equivalent is a
defect however well it renders, because it drifts from every other screen the moment
the kit changes. Read the kit's catalog before drawing a control, not after; the kit
skill points at it. Where the kit ships an empty-state affordance, it **replaces** the
"no items yet" sentence — the two never ship together.

## Zero effect means wrong diagnosis, not a wrong value

If a change (a CSS property, size, spacing, a className, a config value) has no
visible effect at all, do NOT simply increase the value and try again. Zero effect
means your mental model is wrong — the change isn't reaching the target, a parent
constraint overrides it, the class isn't applied, or you're editing the wrong file.
Stop, diagnose why it had no effect, fix the root cause, then apply the correct
value once.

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
- When migrating a persisted field from label to key, **grep every render site**
  and apply the label resolver at *each* one — not just the form; a sibling display
  path (a generated document, a summary line, a badge) will otherwise print the
  raw key.
