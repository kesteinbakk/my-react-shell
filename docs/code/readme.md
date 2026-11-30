# docs/code — how code is written

Synced from `dev-docs/agent-source/code/readme.md`. The Builder's start file. The
project's own code docs sit beside it (some projects split them in `frontend/` and
`backend/`); read the ones your task touches.

## Structure

Code is divided into **modules → features → components**; `structure.md` beside this
file maps them to the tree — keep it true when you add, move or remove one. A component
owns its files and its tests; other code reaches it only through what it exports. Put new code where
that division says, and split a file that serves two components.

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
  owner decided wider. A guard names the one safe case and refuses the rest.
- **Reuse before you build.** Look in the project's UI library and the component's
  neighbours first; a second use means one shared piece.
- **Screens follow `docs/designs/readme.md`** and the component's own designs.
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

Every test belongs to one of three groups, by file name:

| File | Runs |
|---|---|
| `*.always.test.ts` | every time relevant files change |
| `*.test.ts` | about once a week — **the default** |
| `*.biweekly.test.ts` | about every 14 days |

- **`always` is for the few** that guard what is essential to the user, could cause
  serious or hard-to-trace bugs, and that TypeScript does not catch.
- **Never write a test** that has a timeout, runs long, or passes only sometimes. A test
  that touches a database leaves no data behind and gives the same result every run.
- Tests assert behaviour and data, never wording.
- **Before your merge:** `dev check` once, from your worktree — it runs the `always`
  tests covering your change, a typecheck and lint. Not while working. Heavy commands
  (tests, typecheck, build) run as `dev heavy -- <cmd>`.

## Your task is yours

A task is defined by its goals. How you reach them — the order, the files, doing it all
yourself or giving parts to workers you start — is your choice. Two things come first:
read the designs of the components you will change, and get the design of every screen
you add or change approved (`docs/designs/readme.md`).

Ad hoc work — a quick fix or small job straight from the owner — is built from `main`
and merged to `main`. Work that turns out to be days long is a plan: say so before you
build it.
