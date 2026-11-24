# Test scope — what runs while working and at each gate

Synced to every project's `docs/guides/read-by-all/`. Outside a release only the tests
covering your change run; the release runs the full suite once.

**While working, check with `dev check`**, from inside the project or worktree. It takes
the scope from the git diff (merge-base with `main`, plus uncommitted and untracked files)
and runs the tests covering it, a typecheck of the projects it reaches and eslint over the
changed files, each as a `dev heavy` job. The header says what it picked and why, the last line is the verdict, and a
repeat on unchanged code is reused in a second. A branch cut from another branch than
`main` passes `--base <that branch>`; `--dry-run` shows the plan without running it. It is
not the release gate: a bare whole suite (`vitest run` with no files) or `pnpm typecheck`
runs only where a gate below, `worktree-flow` or `pre-push-checks` names it. The queue
refuses a whole suite outside `dev heavy --release`; `dev heavy --full` is for the user
asking for one in words, never a way past a refusal.

**Guard sets.** A test that reads the source tree instead of importing it (a scan, a size or
shape ratchet) goes in a vitest project whose name ends in `-guards`; a project without one
adds it with that test. `dev check` never runs those projects and says so in its header; a
bare `vitest run` in `pnpm preflight` or the release does.

**When its pick falls short:**
- A covering test it missed runs by name beside it: `dev heavy -- pnpm exec vitest run
  <file.test.ts>`. To update snapshots, `-u` goes **after** the file — before it, `-u`
  swallows the file and the whole suite runs. Green is `Test Files N passed` with N above 0.
- A job that dies on the worker (heap, `SIGABRT`) is too big, not red: take its command
  from `--dry-run` and run the file list in pieces of 8, a whole project in shards
  (`--shard=1/4` … `4/4`).
- A suspected flaky test: `dev check --fresh` (or `dev heavy --fresh -- <cmd>`) ignores the
  stored result — never as a habit.

**The queue.** The `heavy-guard` hook blocks any test run, typecheck, knip, `eslint .`/`pnpm
lint`, build or playwright not prefixed `dev heavy --` (`dev check` queues its own jobs).
- Give the Bash call `timeout: 600000`. A job still queued after 9 min exits 75 naming the
  slot holders; nothing ran, so run it again later. Keep the `dev heavy:` lines visible.
- The exact command already completed on exactly the same code (uncommitted changes,
  `.env*` and installed packages included), in any worktree of the repo within a day, is
  reused: its stored output between `dev heavy: reused …` lines, its exit code, pass or
  fail. Releases, builds, `preflight` and file-writing jobs always run.
- The worker (`dev heavy [worker]:`) is Linux at the same path with no `.git` and no
  `.env*` secrets — a job failing only there points at case-sensitive paths, `git` or a
  secret; only one that needs `.git`, a secret or macOS reruns with `dev heavy --local`,
  never as a habit. Never switch worker placement off;
  only `dev-manager` changes the box — others report (`~/Developer/mini-pc/CLAUDE.md`).

**Translation-only change** — only locale files, only values changed (no key added,
removed or renamed): every gate, release included, runs just the locale tests plus any
test file containing an old string (`grep -rlF`), by name — no `dev check`. A key change
takes the normal row.

| Gate | Runs |
|---|---|
| `code` invoked directly, task done (before its merge) | `dev check` |
| Role on a TM task team, once, right before `Status: done` — never per commit or unit | `dev check` + `pnpm preflight` where defined |
| `code` spawned by a TM | the test files it added or edited, by name |
| Worktree merge (a TM's into its feature branch, a plan's into `main`), push to `main` outside a release | `dev check` once the target branch is integrated (`--base <target>` when it is not `main`; on `main` itself: `--base origin/main`) + `pnpm preflight` where defined; the merged tip's typecheck per `worktree-flow` |
| Release | *Releases* below |

**`pnpm preflight` runs bare, never under `dev heavy --`** — it needs `git` on the Mac and
queues its own test run.

**A gate's verdict is its own exit code.** A pipe reports its last command's status, so a
gate piped into `tail` or `grep` never stops a chained commit, merge or push — run the
gate alone and read its result, or `set -o pipefail` first.

**One suite-sized run per task.** A rerun after fixing a red gate: `dev check --base <the
sha the gate ran on>`, the failed tests by name, and `pnpm preflight`.

**A spawned worker runs only what its brief's verification line names**, once; no line,
nothing. Never a dev server, a watcher, `convex dev` / `deploy`, a migration or a
`run_in_background` job.

**A step inside a task needs no check** — a dependency bump, a turn's report while the
user steers, a round of a look; the task's gate covers it.

## Releases

*Told* is the `release-grant` hook's reading: `/release-flow`, or an owner sentence naming
release or ship that is not itself a question, grants the session a release until it ends;
an accepted default grants nothing, so ask for the words while the owner is there. The
grant lets `prod-gate` run the push to `prod`, `pnpm release` and `convex deploy`
unprompted; a prod data change prompts every time. Suite, build and release script run as
`dev heavy --release -- <cmd>`: it stops new agent jobs, waits for running ones, then runs
alone on the Mac. A `dev heavy -- <cmd>` inside it skips the queue onto the mini PC; a test
timing out only in a release points at Mac load, not the test.

**The full suite runs once per release** — at the runbook's test gate (or inside its
release script), else at the release's `main` push. A push made while following the
runbook reuses that run.

**Patch release → covering tests only**, no full suite, no flow or e2e steps, when both
hold: every commit in `origin/prod..main` was made or merged by you this session; and
`git diff --name-only origin/prod...main` lists only UI files (components, styles, locale
strings) — nothing under `convex/`, no server, auth, schema, config or dependency file, no
Feature task. Its tests are the `dev check` at the worktree merge — for commits made on
`main`, `dev check --base origin/prod`. A release script that runs the suite itself still
runs it; that run is the release's one.
