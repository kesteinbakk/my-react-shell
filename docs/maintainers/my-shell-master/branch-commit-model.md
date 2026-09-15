# Branch, commit & dev-loop model

**Maintainer guide — not shipped to consumers.** Project-specific deltas over the
universal work-contract; session/orchestration basics (approval gates, push rules) live
there.

## Branch & commit

- Single long-lived branch: **`main`.** No feature branches unless asked.
- **Many agents commit to `main` concurrently.** Commit history here is **disposable**,
  collisions are normal: your staged work may get swept into another agent's commit, the
  tree may hold other sessions' in-flight changes, commits may land bundled or
  oddly-messaged. Expected and fine.
- **Commit your own work at natural finish points.** Prefer committing only your own
  changes when trivial; **when isolating them isn't trivial, just commit everything in
  the working tree** rather than stall. Never ask the user how to split a commit, never
  leave your work uncommitted to avoid touching another session's changes, never report
  which of the two you chose. This **overrides** the universal "commit your own changes
  only" rule.
- **Never rewrite shared history to tidy up.** No `reset` / `rebase` / `amend` / force on
  commits you didn't just create.
- **Never push** without explicit instruction (a `push` targets this repo only).
- Git remotes: `origin` is `git@github.com:kesteinbakk/my-react-shell.git` — GitHub still
  carries the project's former name; `bitbucket` is the
  `git@bitbucket.org:kesteinbakk/my-shell.git` mirror.

## Pre-commit guard

A **pre-commit guard** (`.githooks/pre-commit`, enabled via `pnpm setup:hooks`) rejects
committing a `link:`/`file:` dependency specifier — the local dev-loop redirect must
never land in a commit. Bypass intentionally with `--no-verify`.

Nothing else is guarded: this repo has no library build. `my-shell` is copied, never
installed, so there is no `dist/`, no `build:lib`, and no `src/`↔`dist/` lockstep to
enforce. `pnpm build` builds the `src/routes/**` dev harness into `dist-harness/`, which
is gitignored.

## Package manager

**pnpm — never `npm install`.** `npm install` desyncs the lockfile and Convex dev then
crash-loops. Use `pnpm add` / `pnpm <script>` / `pnpm dlx`.

## The `link:` dev-loop — this repo is the consumer end

The loop runs **into** this repo, never out of it. `my-shell` produces nothing: it is
copied, not installed, so no project consumes it and no change here can break a
downstream build. What it consumes is `@kesteinbakk/my-kit`.

- **A kit edit reaches this harness the moment the kit's `dist/` rebuilds** — that is the
  kit's `build:lib:watch` sidecar, in the kit's repo, not here. A breaking kit change (a
  renamed export, a changed prop) breaks this harness's typecheck immediately; that is the
  loop working. Migrating this repo is part of *the kit's* change, per its own maintainer
  guide.
- **Dedupe React.** A consumer on the `link:` loop must set `resolve.dedupe` in its Vite
  config, or the symlinked kit's React copy collides with the app's and first paint
  crashes with `Invalid hook call`. The same split hits **Vitest**, which externalises
  `node_modules` and bypasses `resolve.dedupe` — fix with
  `server.deps.inline: [/my-kit/]`. `link:`-only; the registry path is unaffected.
- **Theme tokens travel one more hop.** The `--color-*` contract and palettes are authored
  in the framework-neutral `themes` package, vendored into `my-kit/src/themes/*.css` by
  the kit's `sync:themes` pipeline, and shipped as `@kesteinbakk/my-kit/styles.css`. No
  consumer takes a `themes` dependency, and this repo holds no palette copy —
  `src/index.css` is a one-line `@import`.
- **A scaffold change reaches nobody automatically.** It lands only in projects copied
  *afterwards*. That is the whole reason drift accumulates downstream and why the
  scaffold's own shape has to stay honest: see
  [docs/2-tasks/T035-scaffold-drift/task.md](../../2-tasks/T035-scaffold-drift/task.md).

Full mechanics: [docs/guides/distribution-model.md](../../guides/distribution-model.md).

## Dev servers

Governed by the universal work-contract. This repo runs no build watcher of its own —
it is not registered with `run` or `watch` in `~/Developer/scripts/projects.toml`,
because there is no library build here. To verify UI use `preview_start("vite")`, which
serves this repo's own `src/routes/**` harness — a theme/wiring smoke-test, not a
showcase (showcasing lives in `my-kit-demo`). Leave it running, never `preview_stop`.
Mechanics: `browser-tools` skill.
