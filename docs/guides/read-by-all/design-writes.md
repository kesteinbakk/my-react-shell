# Design writes — how a screen commits, saves and checks input

Read with `design-base.md` before any change that renders to the user. Synced to every
project's `docs/guides/read-by-all/`.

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
them.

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

## Who sees it? — local-vs-shared is a user decision

In an app with more than one concurrent user, a control whose effect could plausibly
be visible to others — a highlight, reveal, pointer, presenter tool, anything driven
by clicking another user's data — carries a local-vs-shared fork. Client-local state
is the smaller diff, never the default answer. If the concept doc doesn't settle it,
ask with the start-of-task questions — met mid-run, ask and build what doesn't depend on it. Same fork from the data side: stripping a field from what a role
receives forecloses every shared view built on it — say so before shipping the strip.
