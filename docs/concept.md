# my-shell — concept

Default role: my-shell-master

## What this is

**my-shell is the scaffold a new React + Convex app is copied from** — the opinionated,
batteries-included starting base under `~/Developer/`. Pick it up, and the providers,
auth seam and sign-in backend, i18n wiring, router, and Tailwind pipeline are already
assembled against the `my-kit` design layer, so building a real app goes fast.

**It is not a package and nothing installs it.** A project is set up by **copying this
repo**, then owning the copy outright — its own remote, its own Convex deployment, its
own version history. There is no tag to pin, no dependency edge back to here, and no
version bump that ripples a change into an existing app.

What *does* ripple is **[`my-kit`](../../my-kit)**, the design system: every project —
this scaffold included — takes it as a **direct dependency on the published npm
package `@kesteinbakk/my-kit`**. That is
where "solve it once, propagate everywhere" lives. The scaffold is the one-time head
start; the kit is the ongoing shared base.

The kit stays **modular**: an app takes only the capabilities it wants. But within what
it ships, it is **opinionated and complete** — we pick and prepare so the app doesn't
have to assemble primitives from elsewhere.

## The model

- **Opinionated + complete.** The base makes the design and wiring decisions up front.
  The component module ships the **whole surface** — the un-opinionated primitives
  (Button, Input, Checkbox, …) **and** the opinionated composites (Alert, dialogs,
  structured cards, form fields, `UserPreferences`, …) — so a consumer imports
  everything from one place and never assembles a primitive layer separately.
- **Built on Radix, not shadcn.** Every component is built directly on
  [Radix](https://www.radix-ui.com/) primitives + `class-variance-authority` + plain
  `mrs-`-prefixed CSS, rendered against the semantic `--color-*` theme tokens. **A
  consumer needs no shadcn** — no copy-in registry, no `components/ui/`, no
  `components.json`, no cssVar bridge. (shadcn itself is just Radix + cva + Tailwind;
  we ship that idiom directly, themed against our token contract.)
- **One front door, one convention.** Components come from `@kesteinbakk/my-kit/components`
  and share one prop convention: **`tone`** for semantic color
  (`neutral`/`info`/`success`/`warning`/`danger`), **`variant`** for structural style.
  No name collisions, no per-component "which source?" decision.
- **Semantic tokens only.** Components render against the shared `--color-*` contract,
  in light *and* dark across every palette — never a hardcoded color.

## Built on `my-kit` (the visual kit)

The **whole design system is a separate package, [`my-kit`](../../my-kit)**, which this
scaffold depends on — and which every project copied from it depends on **directly**.
The kit owns the **design layer** — components, app-shell, theme, seams, templates; the
scaffold owns the **app wiring**:

| `my-kit` — the design system | `my-shell` — app-wiring scaffold, depends on the kit |
|---|---|
| **components** — the complete component surface (primitives + composites, card family, grids) | **providers** — `AppProviders`, the Convex client provider |
| **app-shell** — the router-coupled chrome + page-header/tab system, incl. the footer band + the build comparison | **auth** — the client seam + Convex-auth default, and the sign-in backend in `convex/` |
| **theme** — `ThemeProvider` / `useTheme` / `BUILT_IN_THEMES` (the React provider over the shared `themes` tokens) | the i18n **provider wiring** (`AppProviders` composes `<I18nProvider>`) |
| | **release** — the build identity (`vite` `define` → `src/lib/appVersion.ts`), `convex/release.ts`, and the `AppVersionFooter` that reads it |
| **icons** — the icons↔emojis display-mode seam | |
| **`UserPreferences`** — the settings panel (theme + language + display) | |
| **i18n** — the `t()` core seam + bundled `mrs.*` chrome catalog | |
| the vendored **palette CSS** (`@kesteinbakk/my-kit/styles.css`) + the `themes` sync pipeline | |
| **templates** — the four page-frame templates (focus · card-stack · content · media) | |
| the design **size + breakpoint scales** + the kit helpers (`cn`, tone, accent, card-icon) + `useShellText` | |

**The graph points strictly downward** — the kit imports nothing from the shell.

**Every kit module is imported from the kit, by its own path.** `@kesteinbakk/my-kit/components`,
`/app-shell`, `/theme`, `/icons`, `/i18n`, `/templates` — there are no re-exports here
and no `my-shell/*` import paths. This repo's own source imports the kit exactly the way
a copied project does, which is what keeps the scaffold honest: if the idiom works here,
it works in the copy.

**Why the kit is a direct dependency rather than a transitive one.** pnpm blocks *exotic
subdependencies*, so a project → `my-shell` → `my-kit` git-dep chain **cannot install**.
That constraint is what settled the split: `my-kit` is the package projects depend on
directly, and `my-shell` is a scaffold — copied, not depended on. A scaffold has no
install to break, so the chain never forms.

## The modules

Each is one capability an app can opt into:

- **theme** — light/dark/system, palette selection, and app-defined palettes, as
  a batteries-included drop-in. **The provider and the palettes both live in the
  kit** (`@kesteinbakk/my-kit/theme` + `@kesteinbakk/my-kit/styles.css`) — they are
  design-system infra, and the kit is what projects depend on directly, so the palettes
  ship where the provider does. The `--color-*` token contract and the palettes are
  authored in the shared, framework-neutral `themes` package — one source of truth
  shared with the SolidJS `my-kit-solid` — and are vendored into **`my-kit`**, which owns
  the `sync:themes` pipeline. This repo holds no palette copy and no sync pipeline:
  `src/index.css` is a one-line `@import '@kesteinbakk/my-kit/styles.css'`.
- **providers** — the Convex client provider and the single `AppProviders` wrapper that
  composes theme + Convex + (optional) auth + (optional) i18n. Lives in `src/providers/`
  — this is scaffold source a project copies and owns, not an imported module.
- **auth** — two halves, both copied source rather than a dependency. The **client
  seam**, in `src/auth/`: a pluggable `AuthProvider` contract, the Convex Auth default
  implementation, and a sign-in form. And the **backend**, in `convex/`: a live sign-in
  on `@convex-dev/auth` built to
  [`sign-in-identity.md`](specifications/sign-in-identity.md) — a mailed one-time code
  redeemed through a credentials provider, closed membership by default, registration as
  the only `users` insert, the gate builders every function is defined with, the
  retention prunes, and the erase path. The one piece a copy must fill in is the mail
  transport behind the `sendCode` seam. Guide: [`guides/auth.md`](guides/auth.md).
- **i18n** — the `t()` seam at `@kesteinbakk/my-kit/i18n`: `<I18nProvider>` +
  `useTranslation`, a central-key catalog, `{{param}}` interpolation, opt-in
  compile-time typed keys (`createTypedI18n`, defaulting to `string` so it stays
  non-breaking), and a dev-only missing-key overlay. Convex- and router-free;
  bring-your-own engine via `resolve`. Unlike the other kit modules it is **core**: it
  ships the kit's own `mrs.*` chrome catalog (per-locale, regioned codes) that
  components read for their built-in copy, `localeMetaFor` (native name + emoji flag
  for any locale, from `Intl`), and a shipped `<LanguagePicker>` — so language selection is as smooth as
  theme selection. The scaffold's `AppProviders` composes `<I18nProvider>`; the seam
  itself is the kit's.
- **components** — the **complete, opinionated component surface** at
  `@kesteinbakk/my-kit/components`: un-opinionated primitives **and** opinionated composites,
  all on Radix + the theme tokens. Components ship **built-in translated chrome copy**
  (Close, Cancel, …) from the i18n core, so obvious labels are optional props with
  defaults; app-specific content stays a mandatory prop. Includes **`UserPreferences`**
  (a controlled theme/language/display panel) and **`LanguagePicker`**.
- **icons** — the icons↔emojis display-mode seam: a preference (`IconModeProvider` /
  `useIconMode`) plus a thin `<Icon>` that swaps a glyph for its emoji, and an optional
  `createIconRenderer` that wires an app's maps into one `renderIcon` with a
  compile-time + dev missing-emoji guardrail and a `force` (icon-only) list — at
  `@kesteinbakk/my-kit/icons`. No icon registry and no `lucide-react` dep — apps bring
  their own glyphs.
- **release** — the loop that lets a running tab notice a deploy has overtaken it.
  `vite.config.ts` inlines the version + commit; `convex/release.ts` records what the
  deployment serves (a public `getCurrentVersion` query, a release-only
  `setCurrentVersion` internal mutation); `src/components/AppVersionFooter.tsx` renders
  the kit's `<AppFooter version>` against both. Scaffold source, like providers and auth
  — the comparison and the UI are the kit's, the transport is ours. Nothing reloads on
  its own.
- **app-shell — the base frame.** The router-coupled shell at
  **`@kesteinbakk/my-kit/app-shell`**: the chrome (header-or-sidebar + a below-`screen`
  drawer + optional bottom nav), the URL-derived breadcrumb band, `usePageHeader`, the
  page-tab primitives — and **the page container, the one scroller every page lives in**.
  The scaffold mounts it as `src/shell/AppFrame.tsx` around every route under
  `src/routes/_app/`, with the kit's defaults, and that frame is **the base every copied
  app keeps**: the default view, the same in every app and in `my-kit-demo`. An app adds
  inside it — cards, panels, a `max-w-*` column, `useFitViewport()` for pane pages,
  `bleed` for a full-width table, `aside` for a chat beside the page — and never replaces
  it: no `contentPadding="none"`, no page-level scroller or `h-screen` pane, no root
  padding on a route, no `html`/`body` overflow rules, no override of the chrome's look.
  Full-page screens outside the frame (sign-in) are routes outside `_app/`.

## The two module flavors

The kit offers both ready-made drop-ins *and* contracts to implement:

- **Batteries-included drop-in** — import the provider and use it; no app input
  required (theme, the component surface).
- **Seam + default + bring-your-own** — a TS **contract** the app fills, with a shipped
  default and a BYO path. The scaffold's `auth` is this shape (`AuthProvider` contract +
  Convex Auth default + your own provider); the kit's `i18n` follows it too.

## Module rules (the kit's)

These govern **`my-kit`**, where the modules live; they are stated here because this
scaffold is authored against them. The kit's own
[concept](../../my-kit/docs/concept.md) is the authority.

1. **Independently importable** — from the kit barrel (`import { ICON_GLYPH_PX } from
   '@kesteinbakk/my-kit'`) or a sub-path (`@kesteinbakk/my-kit/theme`, `/components`,
   `/app-shell`, `/i18n`, `/icons`, `/templates`).
2. **Self-contained** — a module never hard-depends on another module's *runtime*; only
   small pure types are shared. `theme` works without `i18n`. The one
   sanctioned exception is **soft optional integration**: a module may read a sibling's
   context to follow it automatically, but only via a `…Optional()` hook that returns
   `null` with no provider mounted, with a sensible default when absent and an explicit
   prop that overrides — so it still stands alone (e.g. the `Dialog`/`Sheet` close ✕
   following the icons↔emojis mode). The other exception is that **i18n is core**:
   `components` may depend on it at runtime for built-in chrome copy (Close, Cancel, …)
   — a soft context read plus the kit's bundled `mrs.*` catalog. See
   `docs/maintainers/module-authoring.md`.
3. **Optional/heavy peers behind sub-paths** — anything pulling an optional dependency
   lives at `@kesteinbakk/my-kit/<module>[/<impl>]`, keeping the barrel dependency-light.
4. **Documented** — every export is in the single API reference
   (`my-kit/docs/specifications/api-reference.md`), the authority for *what* each module
   exports and how to use it. A module additionally ships a `my-kit/docs/guides/<module>.md`
   for the *why* + deeper contract when there is more to say than the reference carries.
   Both live in the kit, with the code they describe — this scaffold documents only the
   source it owns.

**Adding to the kit:** a capability is built for the app that needs it first, then
refined into a module or component in the kit as it is re-used. Every app gets it on the
next kit version bump. **Adding to the scaffold** is different — it reaches only projects
copied from here *afterwards*, never one already copied.

## Relationship to the SolidJS `foundation`

`my-kit-solid` (`~/Developer/my-kit-solid`, `@kesteinbakk/my-kit-solid`) is the opinionated base for SolidJS
apps; **`my-kit` + `my-shell` together are its React-era counterpart** — the kit is the
design layer foundation's kit/shell/primitives were re-implemented into, and this
scaffold is the app wiring around it. The idiom changes (signals→hooks, inline
utilities→`mrs-` CSS); the feature set does not. React and Solid **share their theme
tokens** through the framework-neutral `themes` package — colors are edited once and
propagate to both — but otherwise stay independent, each the source of truth for its own
framework's modules.

## Showcasing lives in `my-kit-demo`

This repo contains **no** showcase or demo files — it is a scaffold and a dev harness,
nothing more. All visual showcasing lives in **[`my-kit-demo`](../../my-kit-demo)**, the
single demo for `my-kit`. Since the kit owns every component, the demo pairs with the
**kit**, not with this repo: component work is done in the kit source and shown in the
kit's demo. (`my-shell-demo` is retired — it imported nothing my-shell owned.)

The scaffold's own `src/routes/**` harness is for development and behavior verification
only — a theme smoke-test inside the base frame that catches what typecheck can't, and
the `/login` route that hosts the sign-in form. It is not where anything is shown off.

## Distribution — there isn't one

**my-shell is not distributed.** It is copied. There is no tag to pin, no package to
install, no `dist/` to ship, and no release. `private: true` and `version: 0.0.0` say so
in `package.json`.

What *is* distributed is **`@kesteinbakk/my-kit`** — a published npm package that every
project copied from this scaffold depends on directly. This repo carries the same
registry spec a copied project starts from; `link:../my-kit` is only ever a temporary
local dev redirect, blocked from commit by the pre-commit guard. That model — now shared
with the SolidJS `@kesteinbakk/my-kit-solid` — is documented in the kit's own
[distribution-model.md](../../my-kit/docs/guides/distribution-model.md), which
[guides/distribution-model.md](guides/distribution-model.md) points at.

## Stack

Vite SPA + TanStack Router + Convex (`eu-west-1`). **Auth is project-owned:** the `auth`
source ships **Convex Auth (`@convex-dev/auth`)** end to end — the client default behind
the seam, and a closed-membership, one-time-code sign-in backend in `convex/`. A project
needing Better Auth (`@convex-dev/better-auth`, crossDomain, Convex ≥ 1.25) or SSO / MFA
implements the seam itself and replaces the backend with it. pnpm · React 19 · TS 6 ·
Tailwind v4. Full framework rationale in the
[react-framework guide](../.claude/skills/react-framework/react-framework-notes.md).

**The design-system family is one project for the working contract's cross-project
rule.** `my-kit`, `my-kit-demo`, `my-shell`, `my-kit-solid`, `my-shell-solid` and
`foundation-demos` are treated as if they shared one working directory: an agent invoked
in any of them edits, commits and releases in the others without per-edit approval,
exactly as it would in its own repo. Every sibling outside the family still needs the
user's yes per edit; the standing rules on pushing, dependencies and env files are
unchanged.
