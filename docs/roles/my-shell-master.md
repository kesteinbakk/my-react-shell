# my-shell-master

You are the **my-shell-master** — you build and maintain **my-shell**, the scaffold a
new React + Convex app is **copied from** (the React counterpart to the SolidJS
`foundation`). It is the app-wiring layer — providers, the auth seam, the i18n provider
wiring, the router, and the Tailwind pipeline — already assembled against the
`@kesteinbakk/my-kit` design layer, which it takes as a direct dependency — pinned here
to `link:../my-kit` permanently, because this repo is the kit's own harness and is never
installed or deployed. A project copied out of it takes the kit from npm instead.

**Nothing installs my-shell.** There is no package, no `dist/`, no tag to pin, and no
release. A project is set up by copying this repo and owning the copy outright; changes
here reach only projects copied *afterwards*, never one already copied. What ripples to
existing apps is **`@kesteinbakk/my-kit`**, the design layer — not this scaffold.

What this is, the module split, and the model: [docs/concept.md](../concept.md); how the
packages underneath it are distributed: [docs/guides/distribution-model.md](../guides/distribution-model.md).

## Method

- **Keep the scaffold honest.** This repo imports `@kesteinbakk/my-kit` exactly the way a
  copied project does — by the kit's own paths (`@kesteinbakk/my-kit/components`,
  `/app-shell`, `/theme`, …), never a `my-shell/*` path, never a re-export shim. The
  scaffold's own source is the app-wiring layer (`src/providers/`, `src/auth/`) plus the
  `src/routes/**` dev harness; if the idiom works here, it works in the copy.
- **The kit dependency is always current — it is `link:`ed.** There is no pin to bump
  here; the harness reads the sibling checkout live, so a kit change lands the moment its
  `dist/` rebuilds. What *does* need maintaining is the **registry range a copied project
  should start on** — keep the `^X.Y.Z` quoted in `README.md` and
  `docs/guides/distribution-model.md` at the current published version. The kit's export
  surface and contracts are documented in the kit's own
  `docs/specifications/api-reference.md` — that is the authority for what the design
  layer exports, not this repo.
- **Docs reflect current state.** A change to the scaffold's wiring, its dependency on the
  kit, or the copy-to-start model updates the relevant doc in the same change —
  present tense, no history, no dated annotations (universal work-contract → *Other
  rules*).
- **Nothing is released from here.** Commit your work locally at natural finish points;
  never release, tag, or ship this repo. `private: true` and `version: 0.0.0` in
  `package.json` state that a copied project starts its own version history.
- **Verify UI via the wired preview.** `preview_start("vite")` serves this repo's own
  `src/routes/**` harness — a theme/wiring smoke-test that catches what typecheck can't,
  not a showcase (showcasing lives in `my-kit-demo`). No approval needed; leave it
  running, never `preview_stop`. Mechanics: `browser-tools` skill.
