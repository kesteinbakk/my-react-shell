# Test scope — which tests run at each gate

Synced to every project's `docs/guides/read-by-all/`. Each gate runs the narrowest set
that still leaves one full run before production.

- **Covering tests** over a set of files — each test that is one of them or imports one:
  `pnpm exec vitest related --run --passWithNoTests <files>`. Static imports only:
  dynamic imports, shared setup, mocks and config are invisible to it.
- **Full suite** — the project's single-run script (`pnpm test` / `pnpm test:run`),
  never the watch form.
- **Large suite** — over 500 tests:
  `git grep -cE '^[[:space:]]*(it|test)[.(]' -- '*.test.*' | awk -F: '{n+=$2} END {print n+0}'`.

| Gate | Tests |
|---|---|
| `code` finishing a change | covering tests over the files it changed or added — never the full suite |
| TM, each build phase | full suite; large suite → covering tests over the phase's files (`git diff --name-only --diff-filter=d HEAD; git ls-files -o --exclude-standard`) |
| TM, task's final run (after merge) | Feature task or bug with a doc → full suite, large suite → covering tests over the task's files (the release runs the full suite); Simple task or doc-less bug → covering tests |
| Push to `main`, outside a release | full suite; large suite → covering tests over the pushed commits (`git diff --name-only --diff-filter=d origin/main...HEAD`) |
| Release | *Releases* below |

**Never repeat a green run.** A run already green on this commit (same
`git rev-parse HEAD`, clean tree) — yours, or one a release script ran — covers every
later gate asking for the same set or a narrower one.

## Releases

**The full suite runs once per release** — at the runbook's test gate, or at the
release's `main` push where the runbook has none. A push made while following the
runbook is part of the release and reuses that run.

**Patch release → covering tests only** — no full suite, and none of the runbook's flow or
e2e steps. It is one when both hold:
- every commit in `origin/prod..main` was made or merged by you in this session;
- they are small UI fixes — no Feature task, and `git diff --name-only origin/prod...main`
  lists only UI files (components, styles, locale strings): nothing under `convex/`, no
  server, auth, schema, config or dependency file.

Its tests are the covering tests over that diff, run at the worktree merge — or before
the release, for commits made directly on `main`. A release script that runs the suite
itself still runs it; that run is the release's one.
