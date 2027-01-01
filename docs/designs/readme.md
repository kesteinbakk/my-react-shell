# docs/designs — the design of what is built

Synced from `dev-docs/agent-source/designs/readme.md`. Read before any work that
changes what a screen shows or how it behaves.

```
docs/designs/
  local.md                          this project's own design rules (optional)
  template.html                     every new mockup starts here (`design-mockup`)
  parts.js                          what more than one screen shows, drawn once
  <module>/<feature>/<component>/
    main.html                       the component's overall look — always named `main`
    main-mobile.html                other states beside it, freely named:
    context-menu-open.html          context-menu-open, scrolled-down, empty, …
```

- **Every screen in the app has a design here** — one folder per component, under its
  module and feature as `docs/code/structure.md` names them. The extension is whatever the design was made in.
- **In a plan, the Designer designs first** (`docs/roles/designer.md`). It draws or
  updates the `main` design of every screen the plan adds or changes (`design-mockup`)
  and gets the owner's approval of what is new in it ([approved-once]) in the preview; the Planner starts the task that builds
  it. The Builder builds to it and draws the other states itself, without asking; the
  owner sees them when the plan is approved. Adding to or removing from an approved
  screen goes back to the Designer.
- **Ad hoc work:** the owner's request is the approval — build, and update the design
  in the same task. A whole new screen is drawn and approved first.
- **A screen with no design** gets one, drawn from the built screen, in the task that
  changes it.
- **What more than one screen shows** — the shell (header, footer, sidebar, menus), a
  page's tab row, band, trail — is drawn once, in `parts.js`, and every design takes it
  from there (`design-mockup`); `core/shell/main.html` is the shell's design.
  `template.html` carries the app's tokens and kit pieces into every new design; a
  change to those updates it in the same change.
- **A design matches what is built** when the work merges: the Builder compares them
  in the preview (`docs/roles/builder.md` → *Check your screens*), and a plan's
  screen review checks every screen the plan touched.
- **`local.md`** adds to the rules below. It replaces one only by naming its `[id]`:
  `Overrides [id]: … — because …`.

## Checking a screen

One list for the Builder (the screens it built or changed) and for a
screens review (every screen in its area). First load the skills the rules below name
for the kit and framework. In the preview at phone, tablet and laptop width, in
each theme the app has:

1. **Compare it with the owner's words** (`plan.md`, or the request), then with its
   design. A control, step or badge the owner neither asked for nor was asked about is a
   finding, even where the design has it: a drawing approved as a whole does not settle it. Then
   frame by frame and every settled ruling, text sizes read from the rendered style and not
   by eye, and read it
   as its user would: a text that reads wrong, space poorly used or a broken design
   rule below is a finding even where the design has it; a screen that breaks
   [one-section-kind] goes to the owner, never passes. No design →
   judge by the rules alone and say it lacks one.
2. **Press every control**, listed from the design so a missing one shows, through to its
   result, send, publish and delete too, and stage each state its content can be in — draft, published, past a deadline, empty,
   the most the product allows (an action on many at once too: two or three rows prove
   nothing), waiting for an answer ([one-spinner]). A control disabled in a state says why
   there ([disabled-says-why]).
3. **Walk each role's main task** end to end at phone width with the sidebar closed,
   from the app's front page to the task's last step (a vendor to a filed offer), once
   for every variant of the item the server can send (main and call-off, published or
   not).
4. **Follow every crumb, «up» and sibling**: each lands on its own level's page, and no
   heading there repeats the last crumb or the open tab ([no-title-echo]).
5. **Every table at tablet and laptop width**, with the longest data it can hold: no
   sideways scroll ([table-fits]), no row with two or more buttons
   ([one-row-button]), and no click that changes a row's height
   ([click-keeps-row-height]).
6. **Action buttons** (create, add, edit, delete, upload): each is the kit's action
   button ([kit-action]), whatever the design draws, in the colour of the same action
   on other screens.
7. **Numbers** follow [counts-agree], [shares-one-level] and [progress-is-done-of-total].
8. **Every dialog and card that ends on an action** ends per [go-right-abort-left]:
   nothing outweighs its primary, and buttons stack only where that rule lets them.
   Count every button label's words in every shipped locale ([label-is-the-action]: at
   most three; a translation over it is a finding) and check, in the locale with the
   longest labels, the footer is one row at phone, tablet and laptop width outside the
   kit's stacking.
   **Every dialog, card and waiting, empty or failed state** is looked at as a picture, a
   screenshot of each: name the edge or centre line each element stands on. One that stands
   on none, or two axes in one box, is a finding ([one-axis]).
   **Every dialog**, per [modal-commits-on-primary]: edit, close and check that nothing
   was stored; reopen and see it kept or fresh as its kind requires; close with more
   than 60 changed characters asks, with fewer it does not; its primary's label is the
   act; a list filled past its height scrolls inside it. In a workspace (same rule):
   edit, close, reopen and see it kept.

The report lists every difference from the design, the walks and where each stopped,
every crumb, «up» and sibling with the address it landed on, every action button with
its kit component and rendered colour, and every dialog and card button with its label
and word count per locale — without them the check has not been done — and the screens, widths,
themes and states covered and not covered.

## Design rules

The few that most change what gets built. The project's UI kit documents its own
components in the spec its framework skill names (`svelte-framework`, `my-kit`).

- **[kit-as-shipped]** Where the kit ships a component for the job, it is used as the
  kit ships it: its defaults, and the rules in its docs and header comment. A
  hand-rolled component, or a prop or style that changes how a kit component looks,
  needs the owner's yes, recorded as a `.settled` ruling in the design. A mockup that
  differs from the kit marks it as a `.q` for the owner, never draws it as settled.
- **[approved-once]** What the owner has approved in one place — a layout, a control, a
  wording, a logic — is approved everywhere the app uses the same: other screens, modules
  and plans. Draw and build it there exactly as approved, and never ask again. Only what a
  screen adds, or must do otherwise, is new and needs a yes; a screen with nothing new needs none.
- **[one-drag-and-drop]** Drag and drop is the kit's: `SortableList` orders a flat list,
  `Tree` moves nested items, `EditableFile` takes one file, the kit's file-drop helper
  (`useFileDrop` / `createFileDrop`) any other drop area. Never a library or hand-made drag
  handlers. Dragging is never the only way: the row's ⋯, the keyboard or a file-picker
  button does the same.

**What goes on a screen**

- **[only-what-was-asked]** The request is the whole screen. A button means the button:
  no helper line, subtitle, hint or info box nobody asked for. Nothing already on
  screen is removed unless the task says so.
- **[no-explaining]** How the product behaves, as a brief, plan or task describes it,
  is what to build, never text to show. A sentence that explains how the product works
  goes on a screen only when the owner asked for that text in words. A notice of an
  event, a validation message, a disabled reason and a confirm are not explanations.
- **[earns-its-pixels]** Everything shown gives the user something to do or learn. A
  value that opens nothing and informs no decision is dropped.
- **[show-only-what-applies]** A field or section that does not apply in the current
  state is not shown — not drawn disabled, not hinted at.
- **[option-is-its-name]** A choice shows each option by name only. An explanation the
  owner asked for covers the active choice and changes with it.
- **[explanation-under-its-control]** An explanation that is allowed stands right under the
  control it explains, smaller and fainter than the label and value, so nobody reads it as a
  value. One look for every control on every screen: the kit's `description` (a mockup's
  `.desc`), never a style of the screen's own. A built screen that shows it otherwise is a
  fault to fix, not a look to copy. A control without `description` stands in the kit's
  `Field`, or is asked for ([kit-as-shipped]).
- **[states-tell-apart]** The state names of one list tell themselves apart when read in
  a row with no note: each names what separates it from its neighbours (Draft, Shared,
  Active, Ended), never an activity that fits two of them («In progress» fits a draft
  too). Everyday words, not legal or formal ones, in one word form; the kit's labels and
  the domain terms in `docs/concept.md` stand as they are.
- **[every-action-reachable]** Everything the feature does has a live control at every
  width; every view you can enter you can leave.
- **[every-level-is-a-page]** Every crumb and every «up» lands on that level's own page,
  at its own address, and the page offers its siblings. A level that only redirects
  into its first child is a defect.
- **[no-title-echo]** No heading, pane title or list header says what the trail's last
  crumb, the open tab or the selected segment already says: a section that is a tab is
  named by its tab alone. A heading stays only when it adds something: an item's own
  title under a generic crumb, an error message.
- **[one-spinner]** One action in progress shows one moving indicator on the screen,
  where its result will appear — never a second in a header, a button or beside a text,
  also when the kit draws one of them (a kit fault: report it).
- **[own-is-editable]** What a user wrote, that user can edit and delete.
- **[click-to-change]** Everything a user has entered or chosen — a text, a type, a date, a
  setting — is changed by one click on it where it stands, with the kit's
  click-to-edit look (a mockup marks it light green, `.ed`); in a table,
  [click-keeps-row-height] holds. A value shown to someone who may edit it but not changeable that way
  is very seldom allowed: whoever draws or builds it warns the owner in the message that
  shows the screen, names each such value and says why it must be so. "The screen does it
  today" is no reason.

**Layout**

- **[any-size]** Every width, height and amount of data happens. Check phone, tablet,
  laptop and wide, with few and many items; fix structure — what scrolls, stacks,
  wraps, stays pinned — never a number tuned to one size.
- **[nothing-cropped]** No text cut off, nothing escaping its box, no horizontal page
  scroll, at any width.
- **[table-fits]** No table scrolls sideways at tablet, laptop or wider. Every column
  with free text has a bounded width; long text wraps or truncates inside it. Under
  768 px the table takes its stacked form.
- **[click-keeps-row-height]** Nothing the user clicks or acts on in a table changes a
  row's height by itself: what it opens stands in a popover or similar. What the user then
  enters may make the row taller. A click that opens a row's details in a row of their own
  below it is allowed: the clicked row keeps its height.
- **[one-row-button]** A table row has at most one button. A row with more than one
  action shows none as buttons: a ⋯ menu on the row lists each.
- **[sized-to-content]** A dialog or card is sized to what it holds: a form, a detail
  list or several choice groups get the kit's wider size or a page of their own, never
  the narrow default. A list in a dialog that can grow scrolls inside it, never
  stretches the dialog; a list dialog has its search right below the title, the list's
  add button at that row's right, and a switch or setting above the list at the left.
- **[one-axis]** Everything in one box (a dialog's body, a card, a waiting, empty or failed
  state) stands on one axis: all from the left edge or all centred, every line of a wrapped
  text included. The row of actions that ends a dialog, card, panel or inline form is its
  footer ([go-right-abort-left]). A button outside the footer, the header and its item's row stands directly
  under the text it belongs to, on that axis; one without fill or border lines up by its
  word, not its padding. The fault to know: a centred spinner, a left-aligned line under it
  and a Stop button on neither (`~/Developer/dev-docs/docs/designs/examples/one-axis-wrong.jpg`;
  put right by [work-goes-on]). A fault even where the design has it.
- **[pane-fills-parent]** A list, thread or editor with its own scroller fills the
  height its parent has left. One scrollbar per axis.
- **[mobile-is-a-phone]** "Mobile" means under 768 px; tablets keep the desktop answer
  unless the owner says otherwise.
- **[one-section-kind]** A screen shows one kind of content: a table, a detail
  (label: value) or a log. Mixed kinds — two tables, details above a table, a log
  under a table — are split into tabs or pages of their own; a mix that stays goes
  to the owner's own review before it is built, never built to a drawing the owner
  has not seen.
- **[count-not-list]** A set of user data can be one item or hundreds: state the count
  and open the list in a scrolling area; never spell items out in a sentence or dialog.

**Actions**

- **[kit-action]** Create, add, edit, delete and upload are the kit's action buttons
  with the kit's glyphs, in the kit's header slots. The colour is the kit's for that
  action: the app gives it no tone and no option that changes it.
- **[actions-on-top]** A page's main actions sit in its header, never below its
  content.
- **[page-footer-navigates]** The way to the previous and next page stands in the page's
  own footer — the kit's `PageFooter` with `StepNav`, above the app's footer — never in the
  app's footer, never a row made by hand. A list's paging stays the list's own.
- **[item-actions-on-its-row]** What acts on one item of a list (remove, copy, move)
  stands at the right end of that item's own row, before the chevron, whether the row is
  open or closed: one action as the kit's button for it, several in the row's ⋯
  ([one-row-button]). Never on a line of its own under the item's fields, where nobody can
  tell what it acts on.
- **[label-is-the-action]** A control's label is its act in one to three words, in every
  locale the app ships — a verb, maybe its object: «Show» shows the thing; one that only offers a download reads
  «Download». What follows the act (it goes on in the background, it reaches every
  vendor) is never in the label: it is a short line in the dialog's or card's body,
  never under the primary, a notice ([no-explaining]). A footer's buttons stay on one row except where
  [go-right-abort-left] lets the kit stack them.
- **[same-action-same-look]** One action has one icon, label, tone and place across the
  app.
- **[go-right-abort-left]** A dialog or card ends on its one primary action — the step
  it exists for, never a side step — bottom-right; cancel is neutral, far left. The
  kit's `usePrimary` / `useCancel` lay this footer out; never build it by hand. It holds
  buttons only — a reason or note goes on its field or in the body. No control in it
  outweighs the primary. Buttons stack only in a Focus card, alone on its
  page, and in a dialog's footer where the kit stacks it because its groups do not
  fit — never by hand
  ([nothing-under-the-primary] in the kit's design base): the primary first, the abort
  under it as a small text button — no fill, no border, never full width — the kit's
  own where the kit draws the pair.
- **[severe-off-the-routine-path]** An action that is hard to undo or reaches someone
  outside the screen never sits where the hand goes to finish or close.
- **[work-goes-on]** A dialog that waits on work is the kit's `WaitDialog`; a kit that has
  none yet → the same layout in its `Dialog`. Work that goes on without it (an export, a
  PDF, an upload) ends on «Close» at the right, with a line in the body saying the work
  goes on. Stopping the work, where it can be, is «Cancel» at the footer's left and nowhere
  else: the same place with or without a «Close», on a phone too.
- **[confirm-only-irreversible]** A confirm dialog guards only what cannot be undone.
  Everything else acts at once. Never both.
- **[undo-when-out-of-reach]** An undo notice follows a step whose result leaves the
  view or is hard to find again (delete, archive, move, withdraw, disconnect) or
  reaches other people. A small step the user can reverse in place, from the same
  control (approve an assistant's draft, toggle a mark, add a favourite), acts with no
  notice.
- **[notices-bottom-right]** Every undo or confirmation notice stands at the bottom
  right, where the kit puts it. An app never moves the stack.
- **[disabled-says-why]** A disabled control shows, on the screen and without hover,
  what is missing — on the field or section that lacks it. A control the user may
  never use is hidden.

**Numbers**

- **[counts-agree]** The counts in one view all count one unit (finished items, never
  answers in one place and items in another). A parent's count is the sum over the
  children it shows, so one change moves every count on screen alike, and a total is
  reached by finishing what is shown. The code computes a parent's count from its
  children, with a test that they agree.
- **[shares-one-level]** Shares in one view (weights, percentages) belong to one set of
  siblings and add up to 100 %; never a parent's share beside its children's.
- **[progress-is-done-of-total]** Progress in a tab, title or heading is the bare
  fraction done/total — `2/4` in the warning colour while items are open, `4/4` in the
  success colour when all are done. No word beside it ("missing", "left", "remaining").

**Writes**

- **[no-save-button]** What only the author sees saves itself — text debounced, a click
  or toggle at once. What others will see is committed by an explicit action (Send,
  Publish). Unsure who sees it → ask the owner before building.
- **[modal-commits-on-primary]** In a dialog nothing is written before its primary;
  Esc, cancel and ✕ leave stored data as it was. The primary names the act («Gi nytt
  navn», or save with its object and a count when several are held), never a bare
  «Lagre» or «OK». A discrete act in a dialog (add, remove) acts at once and offers
  undo; a dialog that holds nothing — view-only, or only discrete acts — has a lone
  close button instead. Closed unsent, a dialog about one record that opens the same
  each time keeps what was typed; one that creates an item, or opens for a different
  row each time, starts fresh; a secret (PIN, code) always resets. A close asks before
  discarding only when the main text has changed and holds more than 60 characters
  (one shared constant). One exception: a workspace — a window the owner has approved as
  a place to work, such as a document with notes beside it — has no primary; its fields
  save as on a page ([no-save-button]), and closing it loses nothing.
- **The screen changes on the action, never on the reply.** Every write is optimistic;
  a failed write rolls back and says so. A control disabled or spinning until the
  server answers is a defect.
- **The field is the unit of saving**, never the form: each field patches only what it
  changed.
- **Never lose typed input** on reload or navigation; a dialog's close follows
  [modal-commits-on-primary].
- **What is sent is what the user approved.** All its readers will see is shown before
  Send, Publish or a sign-off; nothing is added, removed or reworded at it or after.
- **Saving is silent**; a failure always speaks.
- **[no-blind-retry]** A failure message says what happened and, if there is one, what
  the user can do instead. It offers "try again" only when the app has changed something
  that makes the next try likely to work — the connection is back, a fault was fixed.
- **[input-warns-first]** Whatever the server would reject, the field flags while the
  user is still on it, with what is allowed — one shared validator for both sides.
