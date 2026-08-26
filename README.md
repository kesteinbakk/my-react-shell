# my-shell

**A scaffold for React + Convex apps.** A project is set up by **copying from this
repo** — never by installing it. Nothing depends on my-shell; it is the starting point
you copy, then own outright.

The **design layer is not here** — it is [`@kesteinbakk/my-kit`](../my-kit), a published
npm package that this scaffold (and every project copied from it) depends on
directly. The kit owns components, app-shell, theme, palettes, templates, icons, i18n,
and `UserPreferences`. What lives *here* is the **app wiring** the kit deliberately
doesn't own:

- **providers** — `AppProviders` (composes theme + Convex + optional auth + i18n) and
  the Convex client provider.
- **auth** — a pluggable auth **seam** (a TypeScript contract) plus the Convex Auth
  default implementation, with a bring-your-own path.
- a working **Vite + TanStack Router + Tailwind v4** app skeleton, already wired to the
  kit's stylesheet and theme provider.

See [`docs/concept.md`](docs/concept.md) for what this is and its boundary, and
[`docs/guides/distribution-model.md`](docs/guides/distribution-model.md) for how the
packages underneath it (`@kesteinbakk/my-kit`, and the SolidJS `my-kit-solid`) are
distributed and consumed.

## Starting a project from it

Copy the repo, then make it yours: rename the package, point it at your own remote and
Convex deployment, and delete the parts you don't want. The `@kesteinbakk/my-kit`
dependency is the one thing to keep — it is what makes the design layer show up. Swap
its `link:../my-kit` spec for a registry range (`"^0.3.0"`): the `link:` here is
harness-only wiring, and a copied project installs the kit from npm.

`version` is `0.0.0` and `private: true` by design: nothing is released from here, and a
copied project starts its own version history rather than inheriting one.

## What's wired already

```ts
import { AppProviders, createConvexClient } from './providers'      // needs `convex`
import { ConvexAuthDefaultProvider } from './auth/convex-auth'      // needs `@convex-dev/auth`
```

Wrap your router in `AppProviders` and pass an auth provider:

```tsx
<AppProviders authProvider={ConvexAuthDefaultProvider}>{/* … */}</AppProviders>
```

The design layer is imported from the kit directly — that is the idiom to keep:

```ts
import { ThemeProvider, useTheme } from '@kesteinbakk/my-kit/theme'
import { Button, EmptyState } from '@kesteinbakk/my-kit/components'
import '@kesteinbakk/my-kit/components/styles.css'
```

## CSS

`src/index.css` is the app's single CSS entry (loaded by `src/main.tsx`). It is one line
— `@import '@kesteinbakk/my-kit/styles.css'` — which brings in Tailwind v4,
`tw-animate-css`, the `--color-*` token contract, the themed baseline, and the palette
classes. Add your app's own CSS below that import.

This entry is **raw Tailwind v4 source**, so the project must run Tailwind v4 in its own
build and have `tw-animate-css` installed. Both are already wired here
(`@tailwindcss/vite` + the devDependency), so a copy inherits a working pipeline.

The theme module's full CSS / token contract — palettes, the
`.theme-<name>-{light,dark}` classes, and how to define your own palette — is
documented in the kit's [`theme.md`](../my-kit/docs/guides/theme.md) guide.

## The kit is `link:`-wired here — permanently

This repo is the kit's own scaffold/harness: it is never installed and never deployed,
so it always reads the sibling checkout rather than a published version.

```jsonc
"@kesteinbakk/my-kit": "link:../my-kit"
```

That spec is **committed on purpose** — the exception the committed-link guard below
allows by name. Kit edits show up here with no release: the kit's own `rk:watch` sidecar
rebuilds its `dist/` on save and Vite hot-reloads. The mechanics, and the
`resolve.dedupe` React fix a `link:` loop requires, are in
[`docs/guides/distribution-model.md`](docs/guides/distribution-model.md).

**A project copied out of this scaffold does not inherit that.** It takes the kit from
the registry (`"@kesteinbakk/my-kit": "^0.3.0"`) and uses `link:../my-kit` only as a
local dev redirect that must be stripped before committing — so a copied project keeps
the guard but **deletes the allowance**.

## Repo setup (contributors)

After cloning, enable the git hooks once:

```bash
pnpm setup:hooks   # sets core.hooksPath to .githooks
```

This installs the **committed-link guard** (`.githooks/pre-commit`), which rejects any
staged `package.json` carrying a `link:` / `file:` dependency specifier — except this
repo's own permanent `"@kesteinbakk/my-kit": "link:../my-kit"`, which the hook allows by
exact name+spec. Bypass intentionally with `git commit --no-verify`.

**pnpm only** — never `npm install` (it desyncs the lockfile and Convex dev then
crash-loops).
