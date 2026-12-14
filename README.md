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
- **auth** — a pluggable client **seam** (a TypeScript contract) plus the Convex Auth
  default, with a bring-your-own path — and the sign-in **backend** under `convex/`: a
  mailed one-time code, closed membership, the gate builders, the retention prunes and the
  erase path. See [`docs/specifications/auth.md`](docs/specifications/auth.md).
- a working **Vite + TanStack Router + Tailwind v4** app skeleton, already wired to the
  kit's stylesheet and theme provider.

See [`docs/concept.md`](docs/concept.md) for what this is and its boundary, and
[`docs/specifications/distribution-model.md`](docs/specifications/distribution-model.md) for how the
packages underneath it (`@kesteinbakk/my-kit`, and the SolidJS `my-kit-solid`) are
distributed and consumed.

## Starting a project from it

Copy the repo, then make it yours: rename the package, point it at your own remote and
Convex deployment, and delete the parts you don't want. The `@kesteinbakk/my-kit`
dependency is the one thing to keep — it is what makes the design layer show up. The
checklist, including the docs tree a copy needs, is
[`docs/specifications/new-projects.md`](docs/specifications/new-projects.md).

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

Sign-in is wired end to end: the backend under `convex/`, the form under `src/auth/`, and
the harness route `/login`. On a deployment it needs signing keys, a mail transport
behind `sendCode` and a first registered person before anyone can sign in —
[`docs/specifications/auth.md`](docs/specifications/auth.md) → *First deploy*.

The design layer is imported from the kit directly — that is the idiom to keep:

```ts
import { ThemeProvider, useTheme } from '@kesteinbakk/my-kit/theme'
import { Button, EmptyState } from '@kesteinbakk/my-kit/components'
import '@kesteinbakk/my-kit/components/styles.css'
import '@kesteinbakk/my-kit/app-shell/styles.css' // the shell chrome (AppFrame)
```

## The version footer and the "new version" alert

A tab knows only the build it loaded. When a deploy replaces the bundle underneath it,
the tab keeps running the old one — and will fail to fetch a route chunk that no longer
exists. The scaffold ships that whole loop, wired:

- **`vite.config.ts`** inlines `__APP_VERSION__` (from `package.json`), read through
  `src/lib/appVersion.ts` as `BUILD`.
- **`convex/release.ts`** holds what the deployment is serving: a public, unauthenticated
  `getCurrentVersion` query (a stale tab that crashed before signing in must still be
  able to learn it is stale) and a `setCurrentVersion` **internal** mutation, reachable
  only by the CLI or a deploy key.
- **`src/components/AppVersionFooter.tsx`** puts the two together in the kit's
  `<AppFooter version>`. Mount it in the shell's `footer` slot:

  ```tsx
  <AppShell config={shellConfig} useMenu actions={actions}
            footer={() => <AppVersionFooter />}>
  ```

Only the version drives the alert: a tab is behind when the published version is newer
than its own, so every release bumps `package.json`'s version. The footer shows the version
alone; a project that wants a commit shown adds it to `BUILD` and passes `showCommit: true`.
**Nothing reloads on its own** — the refresh is always a user click, because a tab
holding unsubmitted work must not lose it to a deploy.

### Publishing a release

Recording the build is a release step, not something the app does. After the functions
are deployed:

```bash
pnpm exec convex run --prod release:setCurrentVersion '{"version":"1.4.0"}'
```

A project with a dev server then sets the same version on its dev deployment (`pnpm exec
convex run release:setCurrentVersion '{"version":"1.4.0"}'`) and restarts its dev server and
agent preview: Vite bakes `__APP_VERSION__` at startup, so an unrestarted server would alert
against itself.

On Vercel, fold it into the production build so it can never be forgotten — the deploy
key is already in the environment there, which is what lets an internal mutation be
called:

```js
// scripts/vercel-build.mjs — production branch
run(`pnpm exec convex deploy --cmd 'pnpm build'`)
run(`pnpm exec convex run --prod release:setCurrentVersion '${JSON.stringify({ version })}'`)
```

Until the first `setCurrentVersion`, the query returns `null` and the footer shows the
build line alone — it never guesses.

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
documented in the kit's [`theme.md`](../my-kit/docs/specifications/theme.md) guide.

## The kit comes from the registry

This repo depends on `@kesteinbakk/my-kit` by a registry range — the same spec a project
copied from it starts with. `link:../my-kit` is only ever a temporary local redirect for
iterating on the kit against this checkout; the committed-link guard below refuses it at
commit, here and in every copy. The mechanics, and the `resolve.dedupe` React fix a
`link:` loop requires, are in
[`docs/specifications/distribution-model.md`](docs/specifications/distribution-model.md).

## Repo setup (contributors)

After cloning, enable the git hooks once:

```bash
pnpm setup:hooks   # sets core.hooksPath to .githooks
```

This installs the **committed-link guard** (`.githooks/pre-commit`), which rejects any
staged `package.json` carrying a `link:` / `file:` dependency specifier. Bypass
intentionally with `git commit --no-verify`.

**pnpm only** — never `npm install` (it desyncs the lockfile and Convex dev then
crash-loops).
