# T035 — scaffold-drift

**Status:** in-progress · **Filed:** 2026-08-27

Filed from the proposal `docs/1-proposals/scaffold-drift-from-my-shell.md`, written
by the TM session in `ikomm-aksjer` and copied here.

## Problem

my-shell converted from a **published git-dependency** to a **copy-me scaffold** at
the build level — `private: true`, `version: 0.0.0`, no `main` / `exports` / `files`,
no `dist/`, `build` is a plain `tsc -b && vite build`. Three layers never followed:

1. **`package.json` still declares a package's dependency contract.** A
   `peerDependencies` block naming 29 packages plus a matching
   `peerDependenciesMeta` block marking 27 of them optional. Nothing installs this
   repo, so both blocks are inert here — but a project copies `package.json`
   wholesale, and the copier resolves them into its own `dependencies`.
2. **Source doc-comments cited import paths that no longer exist** —
   `my-shell/providers`, `my-shell/auth/convex`, `my-shell/i18n` — describing sub-path
   exports of a package instead of project-owned source. *(Fixed; see below.)*
3. **`docs/` carries another package's reference documentation.**
   `docs/specifications/api-reference.md` (last_updated 2026-06-28) documents
   `my-shell`, `/components`, `/theme`, `/app-shell`, `/templates`, `/icons` as this
   package's import paths. Every one of those modules now lives in
   `@kesteinbakk/my-kit`, which ships its own API reference. `docs/guides/providers.md`
   has the same framing and still documents `ConvexClientProvider`.

Nothing detects any of it: a typechecker cannot see an unused dependency or a stale
doc-comment, and there is no linter or knip config in this repo.

## Evidence (measured, not inferred)

**What my-shell's own source imports** (`src/`, all of it — there is no `convex/`
directory in the scaffold):

```
@convex-dev/auth  @kesteinbakk/my-kit  @tanstack/react-router
@tanstack/react-router-devtools  convex  react  react-dom
```

**What `@kesteinbakk/my-kit@0.5.0` declares** (`node_modules/@kesteinbakk/my-kit/package.json`):

| | packages |
|---|---|
| its own `dependencies` (delivered transitively — a consumer must **not** declare these) | 15 × `@radix-ui/react-*`, `class-variance-authority`, `clsx`, `tailwind-merge`, `isomorphic-dompurify`, 2 × `@fontsource-variable/*` |
| its `peerDependencies` (a consumer **must** declare these) | `@tanstack/react-router`, `date-fns`, `emojibase-data`, `react`, `react-colorful`, `react-day-picker`, `react-dom`, `tw-animate-css` |

That is the rule the drift broke, stated once: **a consumer declares the kit's peers,
never the kit's own dependencies.**

my-shell declared all 19 of the kit's own dependencies — the 15 `@radix-ui/*` plus
`class-variance-authority`, `clsx`, `tailwind-merge` in `peerDependencies` *and*
`devDependencies`, and `isomorphic-dompurify` in `dependencies` — none of which it
imports or needs to provide. Exactly the set the proposal measured downstream.

**Downstream measurement.** `ikomm-aksjer`, 13 months after its scaffold commit
(`9e34971`), still declared all 19 in `dependencies` with nothing importing them, and
still carried `docs/guides/providers.md` + `docs/specifications/api-reference.md` as
verbatim copies of my-shell's package docs. Removal there was verified with `tsc -b`
**and** `vite build` after a reinstall — `tsc -b` alone proves nothing, since a package
resolving transitively passes typecheck and fails only at bundle time. Any check
proposed here must do the same.

## Done

**Item 2 — source doc-comments.** Twelve references across five files now describe
project-owned source instead of package sub-paths: `src/providers/index.ts`,
`src/providers/AppProviders.tsx`, `src/i18n/index.ts`, `src/auth/seam.ts`,
`src/auth/convex-auth.tsx`. `grep -rn "my-shell/" src/` is empty; `pnpm typecheck` clean.

## Done — item 1, `package.json` shape

Approved and applied. `peerDependencies` (29 entries) and `peerDependenciesMeta` (27)
are gone — inert on a `private: true` repo nothing installs, and the blocks the copier
flattened into `ikomm-aksjer`'s `dependencies`. What remains is the create-vite split a
copied project can read at face value:

- **`dependencies` (12)** — `@kesteinbakk/my-kit`, its 8 peers (`@tanstack/react-router`,
  `date-fns`, `emojibase-data`, `react`, `react-colorful`, `react-day-picker`,
  `react-dom`, `tw-animate-css`), and what `src/` imports directly (`convex`,
  `@convex-dev/auth`, `@auth/core`). The five kit peers the harness never touches
  (`date-fns`, `emojibase-data`, `react-colorful`, `react-day-picker`, `tw-animate-css`)
  are declared deliberately: they are what makes Calendar / DatePicker / EmojiPicker /
  ColorPicker work out of the box, and omitting them means an install-time peer warning
  and four components that fail at runtime.
- **`devDependencies` (10)** — build tooling only.
- **Dropped (19)** — every kit-owned package.

`@auth/core` and `@convex-dev/auth` keep their existing exact pins (`0.41.1`, `0.0.94`);
`@convex-dev/auth` is version-coupled to `@auth/core` and widening is not this task's call.

### How it was verified

`tsc -b` proves nothing here — a package resolving transitively passes typecheck and
fails only at bundle time. But a passing `vite build` proved nothing either at first:
the harness imports one kit component (`EmptyState`), which is not Radix-backed, so the
bundle contained **zero** Radix and the build would have passed with the packages
present or absent.

Verified properly with a throwaway probe module importing all 15 Radix-backed kit
components (`Dialog`, `Select`, `Tooltip`, `Tabs`, `Accordion`, `Checkbox`, `Switch`,
`RadioGroup`, `Slider`, `Progress`, `Popover`, `DropdownMenu`, `Collapsible`, `Toggle`,
`ToggleGroup`) after `rm -rf node_modules && pnpm install`: build clean, bundle 306 kB →
471 kB with Radix markers present. So Radix resolves transitively through
`@kesteinbakk/my-kit` with nothing declaring it here. Probe removed afterwards; tree clean.

`node_modules/@radix-ui` no longer exists at the top level — under pnpm's strict linking
the app now *cannot* import Radix directly, which is the correct end state.

**Any drift check proposed for the open item below must exercise the components, not just compile.**

## Done — item 3, the kit's docs move to the kit

The premise this was first framed on was wrong: the kit did **not** ship its own
reference. `~/Developer/my-kit/docs/` held only `concept.md`, `work-contract.md` and
role guides, and the kit's `files: ['dist','src/**/*.css']` means docs never reach
`node_modules` anyway. So my-shell's copies were not a duplicate — they were the only
documentation of the kit's export surface in existence, and deleting them would have
destroyed it.

Moved to the kit instead (authorised cross-project edit), commit `04b2337` there:
`api-reference.md` + the seven module guides (`app-shell`, `card-grid`, `components`,
`icons`, `templates`, `theme`, `i18n`). Every `my-shell/*` import path rewritten to the
`@kesteinbakk/my-kit/*` path that resolves; verified mechanically against the kit's
`exports` map, with no dangling relative link on either side.

The scaffold keeps only the guides for source **it** owns — `providers.md`, `auth.md`,
`distribution-model.md`, `new-projects.md` — plus a pointer in
`docs/specifications/README.md`.

Three factual errors the move surfaced and fixed:

- the theme docs told readers to import `ThemeProvider` from the barrel; the barrel
  exports only `ICON_GLYPH_PX` / `TEXT_SIZE_REM` / `BREAKPOINT_PX` / `minWidthQuery`, so
  the documented import was broken. Theme is at `/theme`.
- the api-reference "Needs" column listed Radix, `clsx`, `class-variance-authority` and
  `tailwind-merge` as things a consumer installs — the exact error that produced item 1.
- `icons.md` gave the `IconModeProvider` `storageKey` default as `'my-shell.icon-mode'`;
  the code uses `'my-kit.icon-mode'`.

Storage keys left verbatim where the kit still writes `my-shell.*` (`theme`, `app-mode`,
`menu-size`) — renaming those would drop every user's saved preference. That the kit
writes a mix of `my-shell.*` and `my-kit.*` keys is a real inconsistency, but it is the
kit's to resolve and cannot be fixed without a migration.

## Also fixed here

`.claude/agents/my-shell-master.md` had drifted from `docs/roles/my-shell-master.md`
(the method body) and still described a tag-pinned git-dependency with a `dist/` and a
`build:lib`. It is now frontmatter plus a pointer to the method body, so the two cannot
drift again. `branch-commit-model.md`'s pre-commit-guard, `link:`-dev-loop and
dev-servers sections rewritten: the loop runs *into* this repo from the kit, never out
of it.

## Open — needs the owner's decision

1. **Where drift detection runs** — knip at scaffold time, in `pre-push-checks`, or on
   a periodic pass. Only the second catches drift appearing after the project is live.

## Done — the sweep across existing copies

Every project depending on the kit or the shell, measured read-only (declared package
vs. whether anything in its own source imports it). **Nothing was edited** — fixing a
sibling repo needs its own authorisation.

| Project | Kit spec | Kit-owned packages declared but never imported |
|---|---|---|
| `offansk` | `^0.4.0` | **18** — 15 `@radix-ui/*`, `class-variance-authority`, `clsx`, `tailwind-merge` |
| `my-kit-demo` | `link:../my-kit` | **18** — same set |
| `my-shell-theme-demo` | `link:../my-shell` | **7** — 4 `@radix-ui/*`, `class-variance-authority`, `clsx`, `tailwind-merge` |
| `ikomm-aksjer` | `^0.5.0` | 0 — fixed in its own T006 |
| `word-cloud` | `^0.4.0` | 0 |
| `my-shell-vanilla` | `^0.4.0` | 0 |
| `evaluation` | `^0.4.0` | 0 — see below |

`evaluation` declares `class-variance-authority`, `clsx` and `tailwind-merge` and
**imports all three directly**, alongside `@radix-ui/react-label` and
`@radix-ui/react-slot` — two Radix packages the kit does not ship. It is running its own
shadcn-style layer next to the kit, so those declarations are correct, not drift. Worth a
separate conversation about whether it should be, but it is not this.

**`my-shell-theme-demo` is not drifting — it is dead.** It depends on
`my-shell: link:../my-shell` and imports `my-shell`, `my-shell/app-shell`,
`my-shell/components`, `my-shell/icons`. None of those resolve: my-shell has no `main`,
no `exports` and no `dist/`. `require.resolve` returns `MODULE_NOT_FOUND` and
`pnpm typecheck` fails with `TS2307` on every one. It needs porting to
`@kesteinbakk/my-kit/*` or retiring, and the choice is the owner's.

### False positives worth recording, so the next sweep does not re-raise them

- **`tw-animate-css`** looks unused in every project. It is imported by the *kit's*
  `styles.css`, not by app code, and peers resolve from the consumer — so every project
  must declare it. Correct everywhere.
- **`date-fns`, `emojibase-data`, `react-colorful`, `react-day-picker`** likewise show no
  app import. They are the kit's optional peers, needed only when the app renders
  `Calendar`/`DatePicker`, `EmojiPicker` or `ColorPicker`. Declared-but-unrendered is the
  batteries-included choice, not a defect.

A dependency check that flags these is the noisy kind that gets bypassed. Any gate built
for this must compare against the kit's **`dependencies` vs `peerDependencies` split**,
not against "is it imported".

## Flagged, not touched

- **`docs/agents/skills.md`** describes the `my-shell` skill as a library whose export
  surface is read from `node_modules/my-shell/docs/specifications/api-reference.md` — a
  path that cannot exist. The file is synced from `~/Developer/dev-docs/`, so the fix is
  a proposal there, not an edit here.
- **`README.md` and `docs/roles/my-shell-master.md` both state the kit is pinned to
  `link:../my-kit` "permanently"**, while `docs/concept.md`, `package.json` (`^0.5.0`)
  and the pre-commit guard say a `link:` specifier must never be committed. One of the
  two is wrong; which is a call for the owner.
