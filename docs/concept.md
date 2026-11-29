# my-shell — concept

Default role: my-shell-master

**my-shell is the scaffold a new React + Convex app is copied from.** The providers, the
auth seam and a closed-membership one-time-code sign-in backend in `convex/`, the i18n
provider wiring, the router and the Tailwind pipeline are already assembled against the
`@kesteinbakk/my-kit` design layer. It is not a package: a project copies this repo and
owns the copy outright, so a change here reaches only projects copied afterwards. What
ripples to every app is `@kesteinbakk/my-kit`, which this repo — like every copy —
takes directly by a registry `^` range, importing each kit module by its own path, never
through a re-export here.

**Stack:** Vite SPA, TanStack Router, Convex (`eu-west-1`) with Convex Auth, React 19,
TypeScript 6, Tailwind v4, pnpm. No showcase here — that is `my-kit-demo`; the
`src/routes/**` harness is a wiring smoke-test.

Part of the kit family, run by the My-kit manager from `~/Developer/my-kit`. The model,
the kit/scaffold split, the modules, distribution and commands:
[`specifications/scaffold.md`](specifications/scaffold.md); every spec:
[`specifications/README.md`](specifications/README.md); the builder's method:
[`roles/my-shell-master.md`](roles/my-shell-master.md).

**Family grant:** this repo is one project with the rest of the kit family (`~/Developer/my-kit/docs/roles/my-kit-manager.md`):
an agent started in any of them edits and commits here without asking.
