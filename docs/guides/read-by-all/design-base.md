# Design base — how every screen looks and behaves

Synced to every project's `docs/guides/read-by-all/`. The owner's design rules for every
screen in every project: code agents build to them, and `review-ux` checks every rule
here as its checklist.

- **Kit.** Component names are `@kesteinbakk/my-kit`'s (React); how to use each one:
  `~/Developer/my-kit/docs/specifications/`. A Solid or Svelte project uses its kit's equivalent;
  where its kit has none, propose it — the rule stands either way. Where the kit ships a component for a situation, a
  hand-rolled one is a defect however well it renders: search the kit's API reference
  and catalog before drawing anything.
- **Local layer.** A project adds or overrides rules in
  `docs/guides/read-by-all/design-local.md` (project-owned, never synced). Read this file
  first, then that one. A local rule replaces a base rule only by naming its `[id]`
  (`Overrides [id]: … — because …`); every other local rule adds to the base. A local
  line that contradicts a base rule without naming it is a conflict: follow the base and
  report it.
- **Writes** — commit semantics, the field as save unit, never losing typed input,
  silent save feedback, the screen changing on the action — live in `design-writes.md` →
  *What commits a write*. They are design rules too, and `review-ux` checks them.

---

## Content & copy

- **[only-what-was-asked]** Less is more. The request is the whole deliverable. A button
  means the button — no helper line under it; a title means the title — no subtitle, lead
  paragraph or "Created by … · date" row; a table means the table — no note on how to
  use it. Describing behaviour ("show the icon when X") is an implementation
  instruction, never authorization to explain it on screen. An optional prop
  (`subtitle`, `description`, `hint`, `helperText`) offers a slot; leave it unset.
  Text that isn't the content — hint, helper line, subtitle, option gloss, info box —
  defaults to none and passes two binary gates, settled before you write it: **did the
  request name this text?** and **what does a smart user ask here that the control
  itself doesn't answer?** Write that question down first; none → no line. A domain term
  or rule an ordinary user doesn't know is such a question — the control names it but
  can't say what it means — so it gets a short line, or a few sentences where the owner
  asks, saying in the user's words what it means — on a choice, what the active choice
  means, never all of them ([option-is-its-name]); a familiar word gets none. The second
  gate holds for a line the request named and for text already in the app: carrying
  today's text onto a screen you draw or touch is a decision, not a free pass. A line
  that passes answers only its question, in terms of what the user sees — never the
  team's discussion, decisions, specs, code or agent instructions: no internal word
  (a code value, the team's shorthand), no role from the design talk where the user
  needs the general fact, no gloss that rephrases its label. The other direction holds for everything else:
  nothing already on screen is removed unless the task says so.
- **[top-belongs-to-content]** After the page title comes the thing the route exists to
  show — the table, the form, the cards. Nothing stacked in between: secondary facts
  (author, timestamps, counts) go on the title line or further down, a value visible a
  row away is never restated, and explanatory copy that must exist goes at the bottom —
  worse still above the content of an overlay.

- **[full-when-room]** Where the space is there, show the content itself — the full
  name, label or value — never a code, abbreviation, initials or a cut-off form of it.
  A badge reading "DP2" beside a "Department:" label with the rest of the row empty is the
  defect. Shorten only where room runs out (phone, a crowded table cell), by the planned
  narrow layout ([narrow-header-planned]), not as the default at every width. Judge it by
  the free space on screen, not by what the data's short form happens to be.

- **[earns-its-pixels]** Everything on screen gives the user something to do or learn
  that they cannot get from what sits beside it. The gate is binary, asked of each
  element before it ships and again in review: *what does the user do or learn from
  this, and what happens when they act on it?* A value that is only displayed — a
  version number, a count, an ID, a timestamp, a chip — with no click, no hover and no
  detail behind it, and no decision it informs, is noise: drop it. "Version 4" that
  opens nothing could read 1 or 1000 and change nothing for anyone. It stays only by
  paying: it opens what it counts (the versions, what changed, when) or it is a fact the
  user must have and has nowhere else. That the model stores it is never the reason to
  show it. This outranks the keep-what-is-there clause of [only-what-was-asked].

## Page & layout

- **[row-is-expensive]** Above the content, a control opens a new row only when the row
  above has no room left at that width. Title, view toggle, print button and filters
  share one line — title left, controls right; one control alone on a full-width row
  is never right. Use the kit's slots before building a row: the page header's
  `actions` and `tabs`, a dialog's `headerActions`. Count the rows between the top of the view and
  the content, and what each earns — inside an overlay the whole budget is a few hundred
  pixels.
- **[narrow-header-planned]** A header or toolbar drawn as one row is laid out again
  for tablet and phone, never left to wrap. Wrapped, it is a defect when a row has free
  space a wrapped control would fit in, when it takes more rows than its controls need,
  or when the order stops making sense — search with its filters, view toggle by the
  list, create action first, not stranded last. Shrink before adding a row: icon-only
  buttons, filters folded into one select, search as an icon that opens. A lone action
  whose label does not fit a phone carries a `shortLabel` ("New RFI"); a menu always
  shows the full label.
- **[components-on-the-page]** The page is the content surface: headings, prose, fields,
  toolbars, tables, tabs, lists and card grids stand straight on it, groups split by a
  heading with a line (`PageSection`, its default) and space — every group headed, the
  first too, all at one heading level. A box names one of four
  reasons: a table (a framed `Table`, no wrapper); a unit you would collapse, save, move
  or compare as one — a settings block, a summary beside others, a side panel by a table
  (a panel: `PageSection type="card"`, untitled `Surface variant="outline"` — border, no
  shadow); a pane with its own scroller (`ListPane`, the chat components); an overlay.
  Never a box around a lone toolbar, field, sentence or empty state, one that only lifts
  content off the page, a box in a box, or a shadow on what does not float or move. A
  component that looks wrong unwrapped is a kit defect — propose the kit change. Rungs by
  role, never raw `bg-*`: my-kit's `theme.md` → *The surface ladder*.
- **[pane-fills-parent]** A list, thread or editor with its own scroller fills the
  height its parent has left (`flex: 1; min-height: 0` down an unbroken flex column),
  never a pixel or `vh` height. One scrollbar per axis: a scroller inside a scrolling
  parent hides the controls below it (composer, Send, Save) until the inner pane is
  scrolled to its end. A scrollbar with nothing to scroll is a container sized wrong.
- **[primary-in-view]** At a short laptop viewport (1280×650), unscrolled, the control
  the route exists for is visible — composer + Send, Save, the table's first row.
  Chrome that never scrolls away (app header, page-header band, tab strip, pinned
  footer, container padding) stays under **30 %** of the viewport height.
- **[any-size]** (was [any-height]) Every width, height and amount of data happens, and
  each changes with every user — window, zoom, font size, two items or two hundred. The
  size in your preview is one random sample: never judge, propose or fix a layout from it.
  Spare room or a tight fit at one size is never a finding on its own, nor a reason to
  widen, stretch or squeeze (two fixed-size cards leave a wide row empty; four fill it).
  Raise a layout point only after looking at phone, pad, laptop and wide, short and tall,
  few and many items — and only if it is wrong across them, or wrong in structure
  (cropped, overlapping, escaping its box, primary control out of reach, horizontal page
  scroll). Fix structure — what scrolls, stacks, wraps, stays pinned — never a number tuned
  to one size: the primary control is visible or one scroll of the one scroller away
  ([pane-fills-parent]); content taller than the window scrolls, never crops; a taller
  window gives its spare height to the pane, not a gap. The 650 above is a floor for the
  pinned bands, not a size to fit.
- **[nothing-cropped]** No text, placeholder, label or value cut off, nothing escaping
  its box, no horizontal page scroll — at every width.
- **[closer-to-owner]** A filter, toolbar or caption sits nearer to what it acts on than
  to anything else; content flush (≈0 gap) against a tab strip or header is the usual
  sign. Measure both gaps — the gap to the owner is the smaller one.
- **[balanced-view]** Judge the whole view at once: open space in one region while
  another is packed, weight piled on one side, over-packed or dead-gapped containers,
  headings crowding or floating free of what they head. Content of a fixed size — a
  settings or set-up page — that leaves half of every desktop width empty is such a gap:
  its sections sit side by side, stacking below desktop.
- **[text-keeps-its-width]** A control never takes a column beside text it squeezes.
  The warning sign, in any box — toast, alert, banner, card, row: one column holds a
  lone element (a button, a badge) centred on the height of the other, and the other is
  text wrapped to a few words a line. In a narrow box the action goes below the message;
  a side column holds only a glyph (status icon, close ✕). Where the kit draws it this
  way, propose the kit change.
- **[matching-things-match]** Panels side by side end at the same height; mirrored
  halves have the same padding; edges, column starts and baselines line up — a near
  miss is worse than an obvious difference. Text of one role — every label, every value
  in a set of like cards or fields — shares weight, size and colour; a value in regular
  weight beside values in bold is a defect, and weight is never picked per component.
  The rows of one form share one shape: label left, control right, every control
  starting at one column — switch, select and segment alike.
  A control in a stack of siblings that fill
  their container fills it too (a kit input needs its `fullWidth`).
- **[no-idle-wrappers]** A wrapper with no styling or role, or two nested wrappers that
  could be one, is removed — most box defects above sit on one.
- **[mobile-is-a-phone]** Screen words name the kit's tiers: **mobile / phone < 768 px**,
  tablet 768–1023, desktop 1024–1439, large ≥ 1440. "On mobile we do X" changes phones
  only; tablets keep the desktop answer (and the kit's below-desktop chrome collapse is
  not "mobile"). Unsure whether tablets get X too → ask, tablets stay desktop until
  answered. Read the tier from the kit (`useIsMobile()`), never a hand-rolled px. "Small
  screens" names no tier → ask which.

## Page types

Most screens are one of these. Build from the kit's template or the shape below rather
than improvising a layout.

| Type | Shape |
|---|---|
| **Hub** — rows to go one level deeper | Config, not a component: the page's `PageEntry` is marked `hub` and the kit draws one navigation row ([content-or-way-in]) per child page the reader can open. Its body is the rows alone; actions and a status for the area go on its page header (an admin's «New tenant»). One row and `PageEntry.hub.jumpWhenSingle()` true for this reader → the kit goes straight in and the hub leaves the trail ([fewest-clicks]). Give `jumpWhenSingle` the rights check that decides whether the hub's actions matter: an admin who creates things there is never jumped. None → an error: nobody may be led into an empty hub. A destination list built from data (projects, teams) is not a hub: it is a List page or rows the app draws. |
| **List** — rows to scan and open | The framed table on the page, under a heading that names the rows unless the page title already does ([table-names-its-rows]). Its filter in the table ([filter-with-its-list]). |
| **Record** — read or edit one thing | `ContentTemplate`: the record on the page, capped to a reading measure — no card. |
| **Focus** — one step: sign-in, confirm, an error or crash screen, a lone empty state | `FocusTemplate`: one card centred on the page, one primary action ([go-right-abort-left]). |

## Search & filters

- **[filter-earns-its-place]** A pick-from-list surface that can realistically reach ~6
  options — select, dropdown, combobox, card grid, table — ships a free-text filter that
  matches the visible label, case-insensitively. Judge by what the data can reach, not
  today's seed rows. The control shows only while the list holds 6 or more; below that
  there is no search control at all. `DynamicCardGrid` (`filterThreshold`) and `Table`
  (`filterFrom`, its lead column by default) do this themselves; anywhere else gate it
  yourself.
- **[filter-with-its-list]** The filter sits with the list it narrows: a table through
  its own column filters — a search (`TableColumn.filterValue`) or, for a column of fixed
  values such as a status, a value filter (`TableColumn.valueFilter`); the phone layout
  gathers both into the list's own bar — a card grid in its toolbar, a dropdown inside
  the dropdown. Never
  in the page-header band, not its search slot nor among its actions — up there it
  reads as page chrome, detached from the list it changes. A sectioned list's filter
  goes in the `PageSections` `toolbar`, beside the tabs it narrows.

## Buttons & actions

- **[kit-action]** A screen action — create, add, edit, delete, upload — is the kit's
  action button, never a plain button, and a page's or dialog's actions sit in the kit's
  header slot, never on a row of the writer's own above or below it. The page-header band
  shows one button — the page's only action, or the one marked primary (a create, when
  nothing else is marked); every other action is in the band's ⋯. Any action's button
  may carry alternatives behind its ▾ — other forms of that one act, never another action
  nor a severe one. The band takes data only: a page never puts its own element, badge or
  menu in it. Which component
  and which slot: the kit's affordance catalog (React: `~/Developer/my-kit/docs/specifications/affordances.md`).
- **[button-label-short]** A button's label is one word, two at most: "Nullstill", not
  "Nullstill mine poeng". A long label gets capped or wraps, and the surrounding
  heading, row or dialog already names what it acts on. The same holds for every action a
  user can click — menu rows, links that act, chips.
- **[band-stays-compact]** The page-header band shares one row with the breadcrumb
  trail, so it holds only compact controls — one button (an on/off state of the page is a
  pressed action), one status ([one-status]), and the page search, a whole-page
  lookup (on a phone the kit moves it into the content). Anything whose width grows with its options (segmented control, toggle
  group, select, chip row) goes in the content: right of its title row, or atop the list
  it governs. A view switch that is the page's navigation is a tab strip
  (`usePageHeader` `tabs`).
- **[tabs-phone-dropdown]** On a phone the kit draws a horizontal `Tabs`, the
  `PageSections` strip and the `PageTabs` strip as a select of their tabs, with no page
  code; wider, too many tabs
  scroll inside the strip. Never wrap a tab row or build your own phone fallback. A row
  stays a row on a phone (`phoneLayout="row"`) only where a select would lose something —
  renamable tabs; `ListPane`'s section row keeps it on its own.
- **[menu-holds-its-corner]** A row's or card's context menu (`⋯`) keeps the spot it
  has at full width — the corner or the end of the first line — at every width. It never
  wraps: when the row narrows, the content beside it wraps or shrinks instead. A menu
  that drops to a new line under the title, or slides to the bottom with a wrapped
  badge, is a defect. The name holds the top left the same way; only the secondary
  item (the badge) wraps, to a line of its own starting at the left.
- **[kit-glyph]** Add, edit, delete, remove, ban, copy, download, upload, save, search, refresh,
  settings, confirm, close and more are drawn by the kit's action glyphs — glyph and
  colour — wherever they appear, a button, a menu row or a bare icon alike.
  Never redraw one in an app registry, never override a preset's glyph with `icon`,
  never ship the control without it. An app registry holds domain glyphs only; where the
  kit can't put its glyph, propose the kit change.
- **[menu-item-has-glyph]** Every item of a `⋯` or right-click menu carries a leading glyph:
  the kit's action glyph (`action`) where one names the act, else a domain glyph (`icon`).
  A menu with glyphs on some items only is a defect.
- **[ghost-is-bare]** A labelled ghost `Button` carries no icon and never sits in a
  column of content (under a field, helper text or heading): its padding stays but its
  frame shows only on hover, so a glyph floats and the label sits indented from the text
  around it. A text action in the content flow is `variant="link"`; ghost belongs in
  button rows, toolbars and footers.
- **[nothing-under-the-primary]** Stacked buttons belong to the Focus card alone: a
  `FocusTemplate` is one narrow card centred on an otherwise empty page, so its go action
  and a quiet abort under it are the whole screen. Everywhere else — a card, form or panel
  on a working screen, with room around it — a second action never takes a row of its
  own under or over the primary; a text link stacked beneath «Bekreft» is a defect. It
  gets a home of its own: the abort's group at the left of the primary's row
  ([go-right-abort-left]), beside the content it acts on, or the `⋯`. Before building it,
  ask the user which home it gets; a review flags it and asks the same.
- **[check-is-state]** A check — ✓ ✅ ☑️, the kit's `confirm` glyph, any tick — means
  checked, on, true or done. As a status mark that is its right use: a selected option,
  a success pill or badge, a completed row, a tick after an act. It is never the glyph of
  an item not in that state — an action row in a menu or list reads as already chosen;
  an act that makes something chosen or current wears that thing's own glyph (`icon`).
  Nor is a check a control's resting glyph: a ticked button can't be told from a ticked
  checkbox. The one exception is the kit's `confirm`, ending an inline edit beside its ✕
  ([no-save-button]).
- **[no-save-button]** Every app saves as the user works (`design-writes.md` → *What
  commits a write*), so a screen carries no save button and no floppy disk. A flow that
  seems to need one is redesigned so it doesn't — field-level writes, a draft that saves
  itself — never given the button. An inline
  edit others will see (a chat message, a comment) ends on the kit's `confirm` — the
  green check, at the far right — with `close` (✕, cancel) to its left and clear room
  between them; never the `save` glyph. `save` (the archive box 🗄️) is only for
  deliberately storing something away for later — an archive, a kept snapshot — never as
  "add", "OK" or "done", and always with a label naming what is archived. Any save
  button, and each use of `save`, needs the owner's approval first — one approval
  covers that one place, never the next.
- **[same-action-same-look]** One action wears one icon, label shape, tone, variant and
  size across the app; controls of one class (primary, destructive, secondary) look
  alike; a sequence runs in the same order everywhere; a list shown as cards on one
  screen isn't rows on its sibling without something in the data to justify it. Name the
  app's dominant treatment and call the outlier against it. Within one view, controls in
  like places (each table's action column, each card's corner) share one shape even when
  the actions differ — never one icon-only beside one labelled.
- **[two-ways-max]** At most two controls on screen at once start the same action — count
  per state (empty, one item, many). The usual third is an empty pane repeating an
  action one step away; drop copies, often by hiding the empty pane.
- **[delete-is-delete]** Deleting is the kit's `delete` (red trash: the thing you are
  looking at — a record, a message) or `remove` (red minus: a row of a table or list),
  glyph and menu label alike; never a bare 🗑️ or a registry trash in the default colour.
  Nothing else takes either. Refusing or calling off — reject, revoke, decline, cancel,
  withdraw — is the kit's `ban` (red circle with a slash); disconnect, archive and sign
  out get their own glyph. A red fill is only a dialog's
  final confirm ([dialog-buttons-plain]).
- **[remove-follows-what-goes]** One item goes and the row stays (a role, tag,
  recipient) → ✕ on that pill (`Chip onRemove`). The row goes → `remove` on the row
  (labelled in a table, [table-action-has-a-label]; elsewhere icon-only with an
  `aria-label` naming the row) or in its menu. The thing a dialog edits goes → its delete lives where it is listed (row or
  context menu), not inside the dialog.
- **[severe-off-the-routine-path]** Users click slots, not labels: bottom right
  finishes, far left backs out, the corner ✕ closes. A **severe action** — hard to undo,
  reaching someone outside the screen (a letter, notice or mail; publishing), or
  changing someone's standing: reject, revoke, cancel, withdraw, sign, award, delete
  without undo — never sits where the hand goes to finish or close: in, beside or in
  place of a dialog's or card's primary (first in a stacked Focus card), in place of the
  abort, in the header's close corner or beside ✕, or as a lone button that reads as
  continue, done or open. In a footer it joins the abort's group at the left, the abort
  first — `[Avbryt] [Forkast] ........ [Last opp]`; several negative actions there are
  fine. Outside a footer, it lives where the thing is listed — last in its `⋯`, after a
  separator — or in a page action that opens a dialog made for that act, where the user
  picks the target. Only a dialog opened for that act, its title naming act and target
  ("Remove member: {name}"), ends on it as a danger primary ([dialog-buttons-plain]).
  Red, a ban glyph or a confirm step don't make a routine slot safe.
- **[confirm-only-irreversible]** A confirm dialog guards only what cannot be undone —
  destroying data with no recovery, putting something into force, removing your own
  access. Everything else acts at once and offers undo ("Deleted X. [Undo]").
  One or the other, never both: a confirmed action is followed at most by a status
  toast ("X deleted"), with no undo. No text anywhere announces undo ("You can undo
  this") — the Undo button explains itself.
- **[fewest-clicks]** Where the user has exactly one way forward, take them there: an
  upload's first click opens the file picker, and the crop dialog opens on the file's
  return. Stop only where they must decide or do work. A reader with one way forward and
  nothing to do on a hub is jumped through it (`hub.jumpWhenSingle`) — never a
  hand-written redirect; a data-built list (projects, teams) follows the same rule
  in app code.
- **[disabled-says-why]** A disabled control is never silent: the user sees what is
  missing without doing anything — nothing that opens on hover or tap (no tooltip,
  popover or `title`). The screen marks it **where it is missing** — the empty required
  field's error state, the section's empty state, an alert in the content — naming what
  to do ("Velg minst én person"), in view whenever the control is: a mark in a scrolling
  body beside a fixed footer, or a notice once atop a long page, does not count. No line
  of text under a button (in a band or action bar it grows the bar); the one opt-in,
  drawn and approved per screen, replaces the button with its reason while it is off
  (kit `replaceWithReason`). In a dialog the unmet requirement shows on the field it
  concerns, as that field's own validation: its error state and a message under it — a
  fragment with no full stop ("Enter a name"). Only a status that belongs to no field
  goes in the dialog header's status (kit `Dialog` `status`), top right beside ✕, toned
  as the page header's ([one-status]). A dialog's footer holds buttons only: no reason line, no label beside
  them. What enables the control is on the same screen. A bare `disabled`, a
  dimmed button or a count in the label ("Send (0)") is not a reason. A control the user
  can never use (no permission) is hidden, or replaced by read-only text.
- **[show-only-what-applies]** A field, section or container that doesn't apply in the
  current state isn't shown — not drawn disabled, not with a placeholder or hint naming
  what would make it apply. A field that hangs on a switch or choice appears when it is
  on and goes when it is off, keeping what was typed — as a row of its own in line with
  the rest, never indented under its parent. A choice that applies only while a switch
  is on merges with it: one `SegmentedControl` whose first option is off. Never steer the user to a setting
  to unlock a field ("Turn on Shipping to …"): the setting is a decision about the thing,
  not the price of a field. Disabled is only for a control that applies now and is
  blocked by something fixable on the same screen. A box, card or section with nothing
  usable in it isn't drawn.

## Inputs & selects

- **[option-is-its-name]** Every choice control — select, segmented control, radio
  group, switch — shows each option, and a select its closed value, by name only: no
  explanation ("Role — can prepare bids…") and no secondary data (an email after a name,
  an ID, a count) unless the user asked for it. **A gloss explains the active choice
  only.** It is small text below or beside the control — one line, or the few sentences
  [only-what-was-asked] allows — and it changes when the choice changes. Never a legend
  explaining every option at once; never the option's name repeated as its prefix
  ("Monthly: …"). Information about the setting as a whole goes in the section's subtitle
  or the page header, and is very seldom needed. A closed control or option that wraps to
  two lines is always a defect.
- **[options-group-by-name]** Options that fall into sets sit under each set's name
  (fruit under «Citrus» and «Berries») — the kit's `SelectOption.group` /
  `ListboxItem.group`, which draws the heading and the line between blocks. Never a
  disabled option as a heading or a divider (read aloud as a dimmed option), and never a
  line between options that doesn't start a named group.
- **[one-meaning-one-control]** Two controls, or two options, that mean the same thing
  are one. An empty field beside a «not set» / «decided later» option is the field
  alone: empty means not set. Before drawing a second control, ask what each of its
  values means that the first doesn't already say.
- **[text-is-the-field]** A single short value — a name, a title, one line, a number — is
  never a lone input box with a label above it. It reads as text that becomes a borderless
  input of the same type and size when clicked, so nothing moves. Use `InlineField`
  (my-kit / my-kit-solid).
  - On hover or focus it shows the pointer and a faint fill. By default a faint pencil (the
    kit's `edit` glyph) follows the text at rest and turns fully visible on hover or focus;
    a screen may show the pencil on hover only, leave it out where the context already
    says the text is editable, or use another glyph.
  - In a labelled row, clicking the label, text or pencil starts the edit. It saves itself
    (debounced and on blur, [no-save-button]); Enter commits, Escape restores. A value
    another party reads live (a chat subject, a shared title) commits only on Enter or on
    leaving the field (`commitOn="leave"`), so nobody sees half-typed text.
  - Empty → its label as a muted placeholder where the value would be. Read-only → the
    same text, no pencil, no hover. No background of its own.
  - A value picked from a set — a date, an option, a record — that reads in running text
    or among `InlineField` rows works the same way: the value is the trigger, its picker
    opens under it, a pick commits and Escape leaves it as it was. `Select`, `DatePicker`
    and the single-choice `Combobox` take `variant="bare"` in running text and
    `variant="row"` among rows; a picker among a form's fields keeps the bordered field.
  - In running text every bare value, `InlineField` included, passes `inText`, so the
    line keeps its height and a comma or full stop after the value sits flush.
  - A form of several fields keeps its labelled inputs.
- **[field-fits-its-value]** Fields share a row only where each shows a typical value
  whole — a full email address, a full name. Otherwise they stack, or the overlay takes
  the next width up; a value scrolled out of its own input is the defect.
- **[input-warns-first]** Any value the server, a later step or a test would reject
  is flagged on the field itself, inline, before submit — with what is allowed. The
  first sign of bad input is never a failed save, a toast, or an error a step later.

## Tables

How to build one — framed vs `frameless`, `loading`, `stack`, column widths:
my-kit's `components.md`.

- **[records-stack-not-scroll]** A table of records — one thing per row — wide only
  because it has many columns takes `stack="overflow"`, so no column hides behind a
  sideways scroll; a grid read down its columns (figures, a matrix, a schedule) takes
  `stack="never"`. Never an app-built stacked list or an app breakpoint choosing between
  them.
- **[table-is-closed]** A table ends visually closed: framed in a padded body,
  `frameless` only flush against its host.
- **[table-names-its-rows]** A table sits under a heading naming what its rows are
  ("Vendors"), unless the page title already names them. The stacked list
  drops the column headers, so that heading is the only label left.
- **[rows-share-a-shape]** In the stacked list every row keeps one shape: a column
  most rows leave empty goes `phoneSlot: 'hidden'` or on the title line (`end`), never a
  detail line that appears on a few rows and makes the list ragged.
- **[one-item-per-cell]** A cell holds one thing — a value, a badge, a button, a
  control — or one row of action buttons. More
  blows up the height of every row like it.
- **[table-action-has-a-label]** A button in a table's action cell shows its label beside
  its glyph (`layout="inline"`): "Remove", "Revoke", "Add". Icon-only only under a header
  that names the action ("Delete"), with that one action in every cell. On a phone's
  stacked row a preset action may drop to its glyph; an add, and an action with no
  preset, keep their words.

## Cards

Which card, which grid, sizes, links: my-kit's `card-grid.md`.

- **[cards-on-the-page]** Cards are the one lifted thing. A card, and a grid of cards,
  stands directly on the page — never inside a `Card`, a panel or anything with its own
  fill, border or shadow, its search / filter / sort toolbar included. A dialog or sheet
  body is its own page.
- **[content-or-way-in]** Navigation is a row: going one level deeper (one more crumb)
  is a `NavRow`, as are steps whose progress the reader scans. A **content card**
  (`DynamicCard`, `StatCard`, `PaperCard`) has a body that fills it, or
  opens something in place (a dialog, a sheet, a preview). A card that only moves to
  another route is the wrong component — a `DynamicCardGrid` of hero `DynamicCard`s
  (`titleDisplay="hero"`) only where rows don't fit. A
  title, subtitle and count in a content card is a navigation card in the wrong
  component, and reads as empty box.
- **[one-layout]** A view offers rows, cards or a table, never a control to switch
  between them.
- **[golden-ratio]** A card or panel whose shape is open takes φ: height = width / φ
  (≈ 1.618 : 1), φ² for a landscape one — the kit's cards already do. Never force it
  onto content that doesn't suit it.
- **[card-is-the-link]** A navigation card is one link (`renderLink`) — the whole card,
  no button inside it doing the same.
- **[nav-cards-alone]** A view is one of three: a Hub (navigation rows/cards only),
  a view of other cards, or custom UI. Never mix navigation cards or rows with
  anything else — search, filters, content cards, lists, forms — not even one card
  atop a page. Unless the owner approved that exact mix, ask how to split it
  before building; a mixed view in review is a blocking finding.

## Tags, badges & status

- **[status-must-vary]** A badge naming a state every item in the view has and can't
  lose ("Open" where only open items show) says nothing — remove it. A value that varies
  ("Opened 12 Sep") is fine.
- **[one-status]** The page-header band carries one status: the one fact about the page
  the reader must not miss. Several facts → pick one; the others go in the content.
- **[badges-side-by-side]** Badges in one spot sit in a row; stacked vertically is
  seldom right — flag it, don't fix it.
- **[count-in-pill]** In a menu or navigation row a number and a state mark never stand
  side by side. With both, the number goes inside one pill in the state's tone — no dot,
  glyph or number beside it — and the state stays in the row's accessible name. A state
  alone is a dot or a pill carrying its mark (✓ for done, [check-is-state]); a number
  alone may be plain text or a pill. The kit's sidebar and drawer menu rows draw this
  already — never rebuild it.
- **[status-text-reads]** Status text takes the tone's text colour — `text-<tone>`, or
  `--color-<tone>-on-bg` in CSS — never the fill `--color-<tone>`, which fails contrast
  on the page and on sunken tiles. The fill is for dots, rails, borders and solid
  backgrounds. A warning that must stand out adds its icon, which carries the fill.

## Feedback & empty states

- **[empty-state-adds]** An empty region that can be added to shows the kit's
  `EmptyStateAddButton`, which **replaces** "no items yet" prose — the two never ship
  together. Nothing to add → `EmptyState`.
- **[count-not-list]** (was [alerts-stay-short]) A set of the user's data can hold one
  item or hundreds ([any-size]), so no text and no confirm or warning dialog spells it
  out — no sentence naming each item, no row per item. It states the count ("5 items
  are not resolved") as a link-style button that opens the full list in a bounded,
  scrolling area (the kit's `Popover`, or a `Dialog`), or the screen where they are
  fixed. An alert, warning or notice is one or two lines that fit at every width. A list
  that is the screen's content scrolls in its own pane ([pane-fills-parent]). A choice
  among the user's records is a `Select` or `Combobox`, never segments, tabs or radios —
  those hold a fixed set. Check it with 1, 5 and 100 items.
- **[error-inside-chrome]** An error renders inside the frame of the nearest layout that
  still works — header and navigation intact — never a notice on a bare page.

## Overlays & dialogs

An overlay is a screen of its own: its own box, scroll container and header slot.

- **[dialog-action-homes]** A dialog's actions have three homes: the header slot, the
  footer — beside the primary, or in the abort's group at the left (a severe action only
  there — [severe-off-the-routine-path]) — or beside the content they act on (an add
  under its list).
  Never a row of their own between body and footer. An action beside its content sits
  clearly nearer that content than the footer ([closer-to-owner]), and an add wears the
  same look as the dialog's other adds ([same-action-same-look]).
- **[go-right-abort-left]** A card or dialog that asks the user to do something — a
  set-up, a confirm, a step of a flow — ends on the go action: the one primary button,
  bottom-right, named for the step (*Neste*, *Legg til passkey*, *Signer*). The abort —
  cancel, close, sign out, *not now* — is neutral and at the far left, never in the
  primary's place; the kit's `usePrimary` / `useCancel` lay this out, so never build that
  footer by hand. A go action with alternatives ([kit-action]) stays the filled primary —
  the kit's solid `SplitButton` in place of `usePrimary`, the abort still `useCancel`. A dialog that only reads ends on «Close» as its primary. In a Focus card's stacked actions the go action comes first, the abort
  last as a quiet button. Instruction text and step descriptions carry no buttons: the
  action a step asks for is the footer's go action, moving on as the steps complete.
- **[dialog-buttons-plain]** A dialog's confirm and cancel answer the dialog: plain
  `Button` (`variant="solid" tone="primary"`, `tone="danger"` when it destroys), label
  only, no icon. Actions on the content inside it (add, remove) stay `ActionButton`s,
  as does the button that opened it.

## Navigation & context

- **[create-opens-it]** Creating something opens it, with the cursor in the control it
  exists for — the composer of a new chat, the first empty field of a new record.
  Landing at the bottom of a list, or opening it with nothing focused, is a defect. A
  bulk create (tags, rows, invitees) stays put and shows each new item where it landed.
- **[context-stays-named]** Whatever the reader is inside — tenant, project,
  competition — is named at every level and width: trail leaf, wordmark or title.
  Sibling pages carry it in the same place, and a sibling dropdown lists exactly the
  siblings the parent offers.
- **[up-goes-back]** The up control and each ancestor crumb land on the parent just
  left.
- **[every-action-reachable]** Each thing the feature does has a live control on screen
  at every width: no list without a create, no detail page nothing links to, no stored
  field no screen writes. Every view you can enter you can leave.
- **[own-is-editable]** Whatever a user wrote and the app stored — a chat message, a
  comment, a record they created — that user can edit and delete, from a live control
  on screen. An exception needs a recorded owner decision naming the reason (the
  feature's spec, or `design-local.md`); without one, a user's own content with no edit
  or no delete is a defect.
