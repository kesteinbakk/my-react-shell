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
| its own `dependencies` (delivered transitively — a consumer must **not** declare these) | 16 × `@radix-ui/react-*`, `class-variance-authority`, `clsx`, `tailwind-merge`, `isomorphic-dompurify`, 2 × `@fontsource-variable/*` |
| its `peerDependencies` (a consumer **must** declare these) | `@tanstack/react-router`, `date-fns`, `emojibase-data`, `react`, `react-colorful`, `react-day-picker`, `react-dom`, `tw-animate-css` |

That is the rule the drift broke, stated once: **a consumer declares the kit's peers,
never the kit's own dependencies.**

my-shell currently declares 19 of the kit's own dependencies (in `peerDependencies`
*and* `devDependencies`), plus `isomorphic-dompurify` in `dependencies` — 20 packages
it neither imports nor needs to provide. `@auth/core` is likewise declared in both
blocks and imported nowhere.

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

## Open — needs the owner's decision

1. **`package.json` shape.** Proposed: delete `peerDependencies` +
   `peerDependenciesMeta` outright; promote the packages a scaffolded app runs on into
   `dependencies` (`@kesteinbakk/my-kit`, the kit's 8 peers, `convex`,
   `@convex-dev/auth`, `@auth/core`); drop the 20 kit-owned packages; leave build
   tooling in `devDependencies`.
2. **Whether the scaffold ships `docs/specifications/api-reference.md` and the
   kit-module guides at all**, given the kit ships its own. Deleting them contradicts a
   standing instruction in `.claude/agents/my-shell-master.md` ("the API reference …
   ships inside the package"), which is itself stale from the same conversion.
3. **Where drift detection runs** — knip at scaffold time, in `pre-push-checks`, or on
   a periodic pass. Only the second catches drift appearing after the project is live.

## Also stale from the same conversion

`.claude/agents/my-shell-master.md` and `docs/maintainers/my-shell-master/branch-commit-model.md`
still instruct around `pnpm build:lib`, `dist/` lockstep and a `link:` dev-loop. There
is no `dist/`, no `build:lib` script, and the pre-commit hook no longer rebuilds one.
