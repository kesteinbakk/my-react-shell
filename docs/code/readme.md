# docs/code — how code is written

Synced from `dev-docs/agent-source/code/readme.md`. The Builder's start file. The
project's own code docs sit beside it (some projects split them in `frontend/` and
`backend/`); read the ones your task touches.

## Structure

Code is divided into **modules → features → components**, and the folders follow it:

- **Frontend:** `src/<module>/<feature>/<component>/`.
- **Backend:** `<backend root>/<module>/<feature>/<file>` (in Convex the path is the
  function's name: `api.<module>.<feature>.<file>`).
- **Shared code** lives at the lowest level that covers all its users:
  `<module>/shared/` for features of one module, top-level `shared/` for several
  modules. It moves up when a user from another feature or module arrives. Look in
  the kit before you add to the top-level `shared/`.
- **Boundaries.** A component owns its files and its tests; other code reaches it only
  through what it exports. A feature never imports another feature's inner files, and
  a module reaches another only through `shared/` or that module's exports.
- **Routes stay thin**: a route file connects a URL to a module's component and holds
  no logic of its own.

`structure.md` beside this file lists the modules and features and any place the tree
departs from this — keep it true when you add, move or remove one. Put new code where
the division says, and split a file that serves two components. An older project
moves to this layout only as a plan of its own.

## Rebuild or refactor

- **A core part of a component, function or file must change → rebuild.** Delete the
  file and the tests that reference it, write the new file, make its users work with
  it, write new tests.
- **Refactor only for small changes** — UI adjustments, text, a small change in
  behaviour.
- Moving or rebuilding carries all behaviour across; what you drop on purpose goes
  first in your report.

## Rules

- **One owner of state.** A record with a lifecycle has one engine — its states and
  moves in one table; mutations ask it. A screen reads state from one provider and
  never derives a status or permission itself.
- **Absent values are checked, not defaulted.** No `||` / `??` with a literal over a
  value that should have arrived — least of all a dev-shaped one (`localhost`, a test
  key).
- **References are IDs**, never a name or another editable value. **Stored values are
  language-neutral keys**, never a translated label.
- **Security ships with the feature.** User content is private to its author unless the
  owner decided wider. A guard — an access check, an environment gate, a feature switch
  — names the one safe case and refuses the rest: an allowlist, never a denylist.
  Missing or unexpected data (undefined, a wrong type, an unknown deployment) resolves
  to the refusal.
- **Agent parity ships with the feature.** Where an API, MCP server or assistant acts for
  a signed-in person, whatever that person can read or do on a screen gets its tool in
  the same task, behind the same access checks — a new argument on an existing function
  too. What gets none stands on the project's exceptions list under a fixed reason; "no
  tool yet" is not one. An `always` test holds this (`convex-gates` → *Agent parity*); a
  project without that test gets it with its next new module.
- **Reuse before you build.** Look in the project's UI library and the component's
  neighbours first; a second use means one shared piece. **Drag and drop is the kit's
  too** — reordering, moving between levels, dropping files: `[one-drag-and-drop]` in
  `docs/designs/readme.md` names the component for each.
- **One UI framework per project** — React, Solid or Svelte, with its kit; never a
  second one, not even for an island or a widget.
- **Screens follow `docs/designs/readme.md`** and the component's own designs.
- **No blind "try again".** Every failure text the code gives a user — screen, server
  error, CLI, e-mail — follows `[no-blind-retry]` in `docs/designs/readme.md`: it asks
  for another try only after something has changed that makes that try likely to work.
- **Dates and times** are formatted by `Intl` in the reader's locale.
- **A change with no effect means a wrong diagnosis** — find out why before trying a
  larger value.
- **What production needs by hand** — a migration, a seed, a check after deploy — is
  written into the project's release queue in the same change.
- **A function that fixes or cleans up production data** is one of two kinds, decided
  when you write it:
  - **one-off** — for one case: its queue row ends with deleting the function once it
    has run on prod and been read back.
  - **reusable** — general maintenance: listed in `prod-data-functions.md` beside this
    file (function, what it does, its arguments), kept true when you add, change or
    remove one. Look there before writing a new one.

## Tests

Every test belongs to one of three groups, by file name (one exception below):

| File | Runs |
|---|---|
| `*.always.test.ts` | every time relevant files change |
| `*.test.ts` | about once a week — **the default** |
| `*.biweekly.test.ts` | about every 14 days |

- **`always` is for the few** that guard what is essential to the user, or a serious
  or hard-to-trace bug that TypeScript does not catch.
- **Never write a test** that has a timeout, runs long, or passes only sometimes. A test
  that touches a database leaves no data behind and gives the same result every run.
- **A test that disturbs work at the Mac** — downloads files, makes a sound, takes
  focus or control — and cannot run hidden and silent is run only by whoever builds the
  thing it tests, while building it (work contract → *Needs the owner's yes*). It
  belongs to none of the groups: a plain script with no `.test.` or `.spec.` in its name,
  outside `__tests__/`, and in no `check:*` script, gate or runbook.
- Tests assert behaviour and data, never wording.
- **A command that can refuse** is also tested where it succeeds, in each state the task
  lets it run in and by each role the task opens it to: tests of refusals alone pass on a
  command that never works.
- **A field that can hold a new value** — null, an optional id, a new kind — **or stored
  data that moves** gets, in the same task, a test of each reader of it in its new state;
  search for the readers, client and server, on every side that sees it.
- **Before your merge:** `dev check` once, when the task is done, from your worktree — it
  runs the `always` tests covering your change, a typecheck and lint. A plan's task runs `dev check --base
  plan/<nr>-<name>` instead: the covering tests of every cadence for your task's files
  alone, and the guard tests your change wakes, so a test or guard your merge breaks shows
  up before the next task does. Only the first check in the worktree runs them all; what
  changes after it gets the `always` tests, so a check run early leaves the rest untested. Then the merge gate this folder
  names, if it names one: `dev check` does not run it. While working, run only the test
  files you touch. Heavy commands (tests, typecheck, build) run as `dev heavy -- <cmd>`; an install never does.
- **It fails, you change something after it, or the target moved and you brought it in** →
  the same command again, once, right before the merge: `dev check` itself runs only what
  is left to check, and its `PASS` counts for the whole change. While you fix, run the
  failing test files. Never force a full repeat (`--again`), the whole suite or a release
  to be safe. `INCOMPLETE` → the same command again.

## Your task is yours

A task is defined by its goals. How you reach them — the order, the files, doing it all
yourself or giving parts to workers you start — is your choice. First read the designs
of the components you will change; who draws and approves a design is in
`docs/designs/readme.md`.

Ad hoc work — a quick fix or small job straight from the owner — is built from `main`
and merged to `main`. Work that turns out to be days long is a plan: say so before you
build it.
