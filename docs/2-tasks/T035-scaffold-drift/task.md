# T035 — scaffold-drift

**Status:** in-progress · **Filed:** 2026-08-21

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

## Open — needs the owner's decision

1. **Whether the scaffold ships `docs/specifications/api-reference.md` and the
   kit-module guides at all**, given the kit ships its own. Deleting them contradicts a
   standing instruction in `.claude/agents/my-shell-master.md` ("the API reference …
   ships inside the package"), which is itself stale from the same conversion.
2. **Where drift detection runs** — knip at scaffold time, in `pre-push-checks`, or on
   a periodic pass. Only the second catches drift appearing after the project is live.

## Also stale from the same conversion

`.claude/agents/my-shell-master.md` and `docs/maintainers/my-shell-master/branch-commit-model.md`
still instruct around `pnpm build:lib`, `dist/` lockstep and a `link:` dev-loop. There
is no `dist/`, no `build:lib` script, and the pre-commit hook no longer rebuilds one.
