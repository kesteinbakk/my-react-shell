# Test scope — which tests run at each gate

Synced to every project's `docs/guides/read-by-all/`. Outside a release only the tests
covering your own change run; the release runs the full suite once.

**Enforced, not advised.** The `heavy-guard` hook blocks, in every project:
- any test run, typecheck or knip not prefixed `dev heavy --` — a machine-wide queue.
  A job runs on the mini PC worker when one of its three slots is free, else in one of
  two Mac slots (efficiency cores, several times slower). Give the Bash call
  `timeout: 600000`. A job still queued after 9 min gives up with exit 75 and names the
  jobs holding the slots; nothing ran, so run it again later. Keep the `dev heavy:` lines
  visible: a job that waited ends with one line (wait, run time, slot holders), and a
  filter like `grep -v queued` hides why a call is slow.
- `dev heavy --local` only for a job that just failed on the worker because it needs
  `.git`, an env secret or macOS — never as a habit, worktrees included. It queues for
  the two Mac slots, which is where nearly all waiting comes from.
- every whole-suite or whole-project run — `vitest` with no test files, `--project` or a
  directory alone, `pnpm test`, `eslint .`/`pnpm lint`, `pnpm build` — unless the owner
  told this session to release. Lint the files you changed with
  `pnpm exec eslint <files>`.

**The worker** (`minipc`, marked by a `dev heavy [worker]:` line) is Linux at the same
absolute path with no `.git` and no `.env*` secrets: a job failing only there points at
case-sensitive paths, a `git` call or a missing secret. Test a worktree from inside it
(`cd <worktree> && dev heavy -- …`). Never switch worker placement off (`dev heavy
--worker status`); only `dev-manager` changes the box — others report
(`~/Developer/mini-pc/CLAUDE.md`).

**Covering tests** over a set of files — each test that is one of them or imports one:
`dev heavy -- pnpm exec vitest related --run --passWithNoTests <files>`. Static imports
only: dynamic imports, shared setup, mocks and config are invisible to it — and so is
every **guard**, a test that reads source as text (`readFileSync`, `readdirSync`, `?raw`,
a glob; the size test is one). A gate that runs covering tests runs the guards with them,
by name: the test files under `src/`, `convex/`, `scripts/` that `grep -lE` finds those
words in. `related` follows imports transitively, so a change to a hub file (locales,
error maps, shared helpers) selects nearly the whole suite. A `related` run that dies on
the worker (heap, `SIGABRT`) is too big, not red: re-run the same list in pieces of 8 files. A named test file runs with
`dev heavy -- pnpm exec vitest run <file.test.ts>`; to update its snapshots, `-u` goes
**after** the file (`vitest run <file.test.ts> -u`) — `-u` takes an optional value and
swallows a file named after it, running the whole suite. A file list from `git diff` in zsh
goes in as an array (`files=( ${(f)"$(git diff --name-only …)"} )`) — an unquoted
newline string reaches vitest as one filter. Green means a `Test Files N passed` line
with N above 0; zero files found also exits 0.

**Translation-only change** — the diff lists only locale files and changes only values
(no key added, removed or renamed): every gate, release included, runs just the
project's locale tests plus any test file containing an old string (`grep -rlF`), by
name — no `related`, no typecheck. A key change takes the normal row.

| Gate | Runs |
|---|---|
| `code` invoked directly, task done (before its merge) | typecheck + covering tests over every file the task changed or added |
| Role on a TM task team, once, right before it reports `Status: done` — never per commit or unit | typecheck + covering tests + `pnpm exec eslint` over the files it changed or added + `pnpm preflight` where the project defines one |
| `code` spawned by TM (Simple, Urgent) | the test files it added or edited, by name. No covering tests: they run once, at the merge gate |
| Worktree merge, TM's final run, push to `main` outside a release | typecheck on the merged tip + covering tests over the merged / pushed files (`git diff --name-only --diff-filter=d origin/main...HEAD`) + `pnpm exec eslint` over those files + `pnpm preflight` where the project defines one (it runs the guards and the release-only checks; no build) |
| Release | *Releases* below |

**`pnpm preflight` runs bare, never under `dev heavy --`** — it finds the guards with `git`
on the Mac and queues its own test run; on the worker it dies on the missing `.git`.

**One suite-sized run per task.** A later run — after fixes to a red gate, or the final run
after the merge — covers only what changed since the last gate run: typecheck, covering
tests over `git diff --name-only --diff-filter=d <gate sha>..HEAD`, the tests that failed,
and `pnpm preflight`.

**A spawned worker runs only what its brief's verification line names** — through `dev
heavy --`, once; no line, nothing. Never a dev server, a watcher, `convex dev` / `deploy`,
a migration or a `run_in_background` job, spawned or not.

**Only these rows are gates.** A step inside a task — a dependency bump, a turn's
report while the user steers the work, a round of a look being iterated — runs no
typecheck and no tests; the task's gate covers it.

**Never repeat a green run.** A run already green on this commit (same
`git rev-parse HEAD`, clean tree) covers every later gate asking for the same set or a
narrower one.

## Releases

*Told* is a hook's reading: an owner prompt that names release or ship and has no `?` (or
`/release-flow`) grants this session a release for 6 hours. A question, or an accepted
default, grants nothing — when a run will release, check the gate right away and ask for
the words while the owner is there. A granted session runs whole-suite commands, its build
and the release script as `dev heavy --release -- <cmd>` (`dev heavy --release -- pnpm release`). It
stops new agent jobs from starting, waits for running ones to finish, then runs alone
on the Mac. A `dev heavy -- <cmd>` call inside it skips the queue and runs on the mini PC,
so a release script runs its test gate that way; a test that times out only in a release
points at Mac load, not at the test.

**The full suite runs once per release** — at the runbook's test gate (or inside its
release script), or at the release's `main` push where the runbook has none. A push made
while following the runbook is part of the release and reuses that run.

**Patch release → covering tests only** — no full suite, and none of the runbook's flow or
e2e steps. It is one when both hold:
- every commit in `origin/prod..main` was made or merged by you in this session;
- they are small UI fixes — no Feature task, and `git diff --name-only origin/prod...main`
  lists only UI files (components, styles, locale strings): nothing under `convex/`, no
  server, auth, schema, config or dependency file.

Its tests are the covering tests over that diff, run at the worktree merge — or before
the release, for commits made directly on `main`. A release script that runs the suite
itself still runs it; that run is the release's one.
