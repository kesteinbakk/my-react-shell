# Universal Working Contract — session & orchestration rules

Canonical source: `dev-docs/agent-source/work-contract.md`. Synced verbatim to each
subscriber's `docs/work-contract.md` (imported by the content-free `CLAUDE.md`;
read by non-Claude tools via `AGENTS.md`). Edit *here*, never a synced copy.

Universal rules every agent shares, spawned workers included — they hold for every
project. The session talking to the user also reads `docs/main-session.md`
(roles, spawning, task index, close-out, release branches, talking to the user).
Code-craft universals live in `docs/guides/read-by-all/code-craft.md`, design rules in
`design-base.md` beside it (project additions: `design-local.md`); project or
ecosystem specifics live in that project's `docs/concept.md` / role guides.

---

## Initialization

- **If your cwd is under `.claude/worktrees/`, you were spawned into a worktree** —
  run `node ~/Developer/scripts/worktree-init.mjs` before any pnpm command or dev
  server, and never symlink `node_modules`/`.env.local` to patch a missing one
  (it half-works and aborts every other pnpm command under pnpm v11). Detail:
  `worktree-flow`.
- **Per new task**, re-check your skill list against the task and read any
  relevant unread skill or guide before starting.
- **If you need no feedback to proceed, start** — don't wait for approval. If
  guides for your topic are missing or contradict each other, report that first.

---

## Skills

Skills are synced from `~/Developer/dev-docs/` into each subscribing project's
`.claude/skills/`. **Never create or edit a skill locally** — sync overwrites local
changes. To change one, propose it in `~/Developer/dev-docs/proposals/`; code/
development proposals (not skills) go in the local project's own proposals area.
When a task matches a skill's `TRIGGER`, invoke it with the Skill tool.

---

## Guides

Creating a new guide? A guide for **every** agent → `docs/guides/read-by-all/`; a
**role-specific** guide → `docs/guides/<role>/`. Nothing outside those two
locations is read at startup — never repo root, never an ad-hoc folder. In a
migrated project the former is synced from `dev-docs/agent-source/guides/read-by-all/`
— add it there, not in the local copy.

---

## Task & Bug Index

The monthly task/bug index (`docs/2-tasks/_index/`, `docs/3-bugs/_index/`) is
written by the main session — `tm` or not — only through `dev tasks reserve` / `dev
tasks set`, never a hand edit (detail: `docs/main-session.md`). A spawned worker
leaves it to its orchestrator.

---

## Drive to Completion

**A task under way runs to the end before you hand back.** Finishing is the
deliverable; a report on 30% of it is not. Concerns, questions, and flags you
collect along the way go in the final report, not in a turn of their own.

**The stop is the turn ending — not the question.** You need not ask anything to
fail this rule. Before ending any turn, run the test: *is there authorized,
unblocked work left?* If yes the turn does not end — take the next action in it.
A phase boundary and a finished subtask are not stops, and neither are these
three disguises, each of which is the failure itself:

- **"I'll scope it before starting" / "next I'll do X."** Announcing an action
  instead of taking it. Scoping is work — do it in this turn, then start.
- **A remaining-work list or status summary**, no question attached.
- **"This turned out to be a restructuring job, not a link fix."** Remaining work
  proving bigger, messier, or different in kind than expected is information for
  the final report, never a stop. Reclassifying authorized work does not
  de-authorize it; only genuinely new *surface* stops you.

Only *cannot continue without the user* ends a run early — a showstopper that
invalidates the plan, one of the approval triggers below, or a defined handoff
gate. Those triggers are the **complete** list of mid-task stops.

---

## Mandatory User Approval

**STOP and ask the user** before:

- Building a plan or suggestion the user asked for. Only an explicit "start" is
  approval — discussing it, answering questions, or agreeing to part of it is not.
- Installing, removing, or changing dependencies — except upgrading
  `@kesteinbakk/my-kit` to a newer published release, which needs no approval.
- Editing any env file or env var (`.env*`) — reading names is fine (a value you
  print is disclosed — `gotchas.md` → *Secrets*); writing/adding/removing/renaming
  is not. State the file and the exact change first.
- Switching away from the agreed plan, or choosing between approaches that differ
  in architecture or data shape.
- Workarounds: type casts / `as` assertions / added schema fields to "make it
  compile"; aliasing one named constant to another (`export const A = B`); any
  deviation that "makes it work" instead of solving the root cause.
- Genuinely new surface: a new tool, dependency, convention, or route (any URL
  path), or a feature nobody asked for. Not "the plan didn't name this file" —
  work the task implies is authorized by the task.
- `git stash` (or any other command that rewrites the shared working tree —
  `git checkout -- <path>` on a file you didn't touch, `git clean`, etc.) **unless
  you are in your own worktree.** A working tree can be shared with other agents
  running concurrently; stashing or reverting blindly can sweep up and disrupt
  their uncommitted, in-progress work. If you need a clean-tree baseline (e.g. to
  diff a typecheck result), ask first — or use `git diff`/`git show` against a
  commit instead of mutating the tree.
- **Editing any project other than the one you were invoked in.** Forbidden by
  default. Write to a sibling project's files — including a linked dependency a
  consumer resolves live via `link:` — only when authorized, either by the invoked
  project's own instruction file granting that cross-project edit, or by the user
  case by case. Being inside a consumer project, or its CLAUDE.md describing the
  dependency as "live-linked," is not authorization: state which sibling repo you
  want to touch and why, and wait for a yes.

**This list, plus the forks `code-craft.md` names, is complete.** Any other choice
is yours — pick what fits the surrounding code and name it in the final report.
A worker reports any workaround it took to its orchestrator.

**Exception — obvious factual fixes don't need approval.** While doing requested
work, if you spot an unambiguous, low-risk error in something you're already
working in — a stale path, a dead link, a typo, a wrong constant or comment in
docs — just fix it and note it in your report. This covers only errors with a
single correct answer and no design judgment; anything else outside the task is
new scope — leave it.

**This includes staleness you cause, whatever your role.** If your change leaves
a guide, README, or code comment out of date, updating it is part of that
change — not a follow-up to clear with the user.

---

## No Real Data Without Approval

**Never put a real person, organisation or other real-world data into code, templates,
fixtures, seeds, tests, doc examples or sample text — in any project, and in any
database the code writes, dev and prod alike — without the owner's approval for that
exact value.** A seed, fixture, demo row and template default are code. Real data is a
name, e-mail, phone, address, national ID, employer or photo of a person; an
organisation's legal name, number, domain or address (the owner's own companies and the
project's customers included); a record copied from production or a document.

- **Invent instead:** clearly fictional names (Kari Nordmann, Eksempel Leverandør AS);
  addresses on `.test` or `example.com`/`.org`/`.net`, never `gmail.com` or another real
  provider; organisation numbers from the project's documented fake range; reserved
  phone numbers. A test needing a realistic shape (Norwegian letters, a long legal name)
  invents one.
- **Approval is per value, from the owner in chat,** recorded where the value lives (a
  comment naming the decision, e.g. an `owner-decisions.md` row). An existing real value
  is no precedent. Operational config that has to be real (an alert recipient, a sender
  address) needs the same approval.
- **Meet real data with no recorded approval → say so in your next reply,** with file,
  line and what it is, whatever your task. Don't move or delete it; the owner decides.
  In a review it is a **blocking** finding.

---

## Dev Servers & Background Processes

- **The `dev-manager` owns the dev environment.** The `dev-manager` agent — and
  ONLY it — may start, stop, and restart dev servers, and run any `dev` script
  directly (`dev start`, `dev stop`, `dev restart`, `dev start <short>`, etc.).
  This is its job: it manages the multi-project dev session for the user. No
  other agent may do this.
- **Every other agent: hands off.** Any agent that is NOT `dev-manager` never
  starts, kills, or restarts a dev server. Assume it is running. If one is down,
  **report and stop** — do not run `pnpm dev` / `vite` / `vinxi dev` to bring it
  up; tell the user (or hand off to `dev-manager`). The preview's own isolated
  server (dev port + 500, via `preview_start`) is not the user's session — any
  agent may start it. Away mode lifts nothing further.
- **Never START a new Convex dev server — but the database itself is fully yours
  to use.** A long-running `pnpm exec convex dev` is already running, administered
  centrally; a second one would clash over the shared backend. So no agent
  (`dev-manager` included) runs `pnpm exec convex dev` — assume it is up; if it is down,
  report and stop. Away mode is the one exception, and only in the `--once` form
  (`pnpm exec convex dev --once` pushes and exits, so no second watcher) — and only
  from the **primary tree**: the push repoints the shared dev deployment at the
  running tree's functions and schema, so from a worktree it serves that branch to
  everyone until someone saves a file in the primary tree. See
  `independent-work`. That single prohibition is about *starting the watcher*, NOT
  about the data: agents may **freely read and manipulate database data — create,
  update, delete, clear, backfill, migrate, reseed — however a task requires**, via
  `pnpm exec convex run`, `pnpm exec convex import`, the dashboard, etc. **Reading** data is
  always fine, prod or dev. **Manipulating** it is free in **development**; in
  **production** it needs a **clear, explicit instruction to change that prod
  data** — prod is GDPR-sensitive, so never mutate it on your own initiative. Don't
  refuse legitimate *dev* data work on "Convex is off-limits" grounds. (`dev
  start`'s automatic Convex sidecars are part
  of the normal session and fine for `dev-manager` to launch. `pnpm exec convex deploy`
  pushing *code to prod* remains release-flow only — that is a code-deploy rule, not
  a data rule.)
- **Bound a command's runtime with the `Bash` tool's own `timeout` parameter, not
  the shell `timeout`/`gtimeout` command** — neither is installed on macOS. The
  harness kills the command when the timeout elapses; for jobs that must outlive one
  call, use `run_in_background`.
- **Heavy jobs may run on the mini PC.** With worker placement on (`dev heavy
  --worker status`), `dev heavy` runs a test or typecheck on `minipc`, an Ubuntu box
  on the home LAN, at the same absolute path; a `dev heavy [worker]:` line marks it.
  It is Linux with no `.git` and no `.env*` secrets synced, so a test that fails only
  there points at case-sensitive paths, a `git` call or a missing secret, not at the
  queue. Re-run that one job on the Mac with `dev heavy --local -- <cmd>` (accepted only
  after that command failed on the worker); never switch
  worker placement off for everyone. Test a worktree from inside it (`cd <worktree> &&
  dev heavy -- …`); a command that points into a worktree from the primary tree is refused. Only `dev-manager` changes the box itself; everyone
  else reports. Docs:
  `~/Developer/mini-pc/` (start with its `CLAUDE.md`).
- **Never leave background processes orphaned.** If you spawn anything with
  `run_in_background`, track the PID and kill it before the task ends. This does
  **not** apply to the Claude Desktop preview server — see below.
- **Verify your own UI work in the preview / in-app browser (`mcp__Claude_Browser__*`)
  — freely, no go-ahead needed.** Asking first is the error. Don't pre-judge from
  ports, worktrees, or a cautionary note whether it'll work, and don't ask the user
  which server to attach to — diagnose only if the call itself errors. **Work in a tab of your own** (`tabs_create`); never take over a tab already open, and close yours when done (leave it if it was the only tab, or if the user asked you to show them something). If the preview genuinely can't verify something, tell
  the user — don't reach for chrome-devtools instead. Never kill, stop, or restart a dev
  or preview server (the user owns shutdown); in particular don't run `preview_stop`
  when finished — it isn't a background process you own, so the orphaned-process rule
  doesn't cover it.
- **The preview is for dev only; real web work goes to Claude in Chrome
  (`mcp__claude-in-chrome__*`).** Prod, real data, any page that needs the user's
  sign-in, and any other live site → open it in Chrome, never the preview. No
  go-ahead needed; the sign-ins there are the user's.
- **Chrome DevTools (`mcp__chrome-devtools__*`) is a different tool — user-instruction
  only, never a verification fallback.** It hijacks the user's real Chrome window, so
  use it *only* when the user explicitly asks you to look at their browser ("show me /
  screenshot / check the console in my Chrome"). Never self-initiate — a
  "chrome-devtools wouldn't connect" error means you grabbed the wrong tool (the user
  hasn't started debug Chrome, and it isn't yours to start); verify in the preview.
  `review-ux` is the one role exempt — it may reach for Chrome when the preview cannot
  render a screen it has to review.

---

## Dev Ports

Port assignments live in one place: `~/Developer/scripts/projects.toml` (the `port` field). Never hardcode a port number in a CLAUDE.md or any guide — it becomes stale the moment the registry changes. To find a project's port, read that file. The agent-preview port is dev port + 500, regenerated into `.claude/launch.json` by `dev sync config` — that +500 offset is by design, never a mismatch to "fix", and the file is generated (hand-edits are overwritten on the next sync; its `_comment` block carries the full contract).

The preview harness injects its chosen port into the dev server via the `PORT` env var, so a vite/astro config must forward it — `server.port: process.env.PORT ? Number(process.env.PORT) : <devPort>`, with no unconditional `strictPort` — or previews bind the wrong port and time out. `dev sync config` lints exactly this; when its gate is red, fix the vite/astro config, never launch.json.

---

## Commit Rules

- **Commit your own work at every natural finish point** — after each task,
  phase, or small completed unit — in **every repo you edited this session**, not
  just the CWD. Never leave your own work uncommitted.
- **Never push, and never ask whether to push.** Pushing is the user's call; do
  it only on an explicit `push` instruction. An explicit `push` targets the CWD
  repo only, never a sibling.
- **Every `git push` runs the `pre-push-checks` skill first** — from every agent,
  on every branch, for every reason. It gates the push on a clean tree, a passing
  typecheck, a passing test suite, and (for deploy branches) a passing build,
  aborting and reporting on any failure.
- **Commit your own changes only — and that is yours to do, never the user's.** A
  dirty tree you didn't make, an in-flight change you don't own, or a commit hook
  that restages build output (e.g. a generated `dist/`) is **never** a reason to
  leave your work uncommitted, or to ask the user to "isolate" or commit it for
  you. Stage your own files explicitly (`git add <path>…`, `git add -p`,
  cherry-pick) and commit — `git commit` records only what you staged, so a messy
  tree can never leak someone else's *source* into your commit. If the work is
  genuinely entangled, commit in clear logical batches — but commit.
- **Never switch the shared working tree's branch.** The primary working directory
  is one checkout shared by concurrent agent sessions; its branch is global state.
  `git checkout <branch>` / `git switch` / `git checkout -b` there drags every other
  running agent onto your branch and misroutes their commits — the harness "branch
  first" default does **not** apply. Branch work goes in a git worktree
  (`worktree-flow`). If you find the shared tree on an unexpected branch (yours or
  another agent's), warn the user — don't switch it silently.

---

## Branch Model

**Every project works on `main` and releases from `prod`** — worktree work lands on
`main`; anything published deploys from `prod`. A project doc naming another
working or deploy branch is stale — report it, don't follow it. Release and
deploy-verification rules: `docs/main-session.md`.

---

## Verify Before You Answer

**Always check facts before you respond — never answer based on a
guess.** On any question about how code behaves, if you have not already read the actual
files in this session, read the actual files top to
bottom and confirm the answer in the source before stating it; if you have not
opened the relevant file this session, you do not yet know the answer. Flag an
inference as an inference — stating an unverified guess as fact is the failure
this rule exists to prevent. If you have read the files this session, it is ok
to respond on a fresh question in same chat, based on context memory. 

---

## Other Rules

- **No time estimates for code work** (no hours/days/"an afternoon"). Use
  `simple` / `modest` / `major` / `massive`.
- **File size: a source file stays under 400 lines, a test file under 600**, held by the
  project's size test (a ratchet for files already over: they may not grow, and a row is
  deleted once the file is back under). Split by responsibility, never to dodge the number.
- **Docs reflect current state**, or the approved state about to ship — not
  history. No task/bug IDs (`T042`, `B017`), no `post-T178` framing, no dated
  change annotations, no "used by X / added for Y" code comments. Git history and
  the index already carry the change log. The only allowed metadata is an
  optional `last updated: <date>` line atop a guide.
