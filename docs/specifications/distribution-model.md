# Distribution Model — pointer

last updated: 2026-09-01

**The canonical doc lives in `my-kit`:**
[`~/Developer/my-kit/docs/specifications/distribution-model.md`](../../../my-kit/docs/specifications/distribution-model.md).

It covers **both** kits — `@kesteinbakk/my-kit` (React) and
`@kesteinbakk/my-kit-solid` (SolidJS) — which now share one model: our self-hosted
`@kesteinbakk` registry (`https://my-kit-registry.vercel.app`, reached through one
managed `.npmrc` line), semver ranges, and the same fail-closed release guards. Read it
there for the consumption contract, the registry itself, versioning and release, the
vendored-`themes` rationale, the build sub-models, the `link:` dev-loop (React dedupe,
the Vitest `Module._resolveFilename` fix, the worktree traps), optional peers, and
consumer adoption.

It moved because the authority was backwards: this repo is a scaffold that is **not
distributed at all**, while `my-kit` is the published package.

---

## What is true of *this* repo

`my-shell` is **not distributed**. It is a **scaffold**: a project is set up by copying
this repo, never by installing it. Nothing depends on it, there is no tag to pin, and
there is no tarball. Its only role in the model is as a **consumer of `my-kit`** — the
same role any app copied from it has.

Consequently:

- **Its committed kit spec is the registry range** (`"@kesteinbakk/my-kit": "^68.32.0"`)
  — deliberately the same spec a project copied from this scaffold starts with.
  `link:../my-kit` is only ever a temporary local dev redirect.
- **Its only distribution wiring is the committed-`link:` pre-commit guard**
  (`.githooks/pre-commit`, enabled with `pnpm setup:hooks`), which blocks that redirect
  from being committed — here and, copied along unchanged, in every project set up from
  this repo.
- **It ships no `dist/`** and runs no themes pipeline. `src/index.css` is a one-line
  `@import '@kesteinbakk/my-kit/styles.css'`; the palettes are vendored in the kit,
  because the kit is what consumers install.
