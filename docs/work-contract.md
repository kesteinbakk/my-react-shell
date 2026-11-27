# Universal Working Contract — session & orchestration rules

Canonical source: `dev-docs/agent-source/work-contract.md`. Synced verbatim to each
subscriber's `docs/work-contract.md` (imported by the content-free `CLAUDE.md`;
read by non-Claude tools via `AGENTS.md`). Edit *here*, never a synced copy.

Universal rules every agent shares, spawned workers included — they hold for every
project. The session talking to the user also reads `docs/main-session.md`
(roles, spawning, task index, close-out, release branches, talking to the user).
Code-craft universals live in `docs/guides/read-by-all/code-craft.md`, design rules in
`design-base.md` and `design-writes.md` beside it (project additions: `design-local.md`); project or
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
- **Work under a task file** (your brief or start prompt names a `task.md`, or you
  own it) → read its Goal before you plan. Plan from the Goal: today's code is what
  you change, never the model to keep where the Goal changes it — keeping production
  safe decides the order of the steps, never the model they build toward. A step of your
  instructions that conflicts with the Goal → ask whoever gave them, quoting both,
  before acting on that step; carry on with the rest.
- **If you need no feedback to proceed, start** — don't wait for approval. Guides
  missing or contradicting each other → follow the more specific one and say so in
  the report — except *Mandatory User Approval*, *No Real Data Without Approval* and
  *Branch Model*, which a project file changes only by quoting the owner's decision.

---

## Skills

Skills are synced from `~/Developer/dev-docs/` into each subscribing project's
`.claude/skills/`. **Never create or edit a skill locally** — sync overwrites local
changes. To change one, ask the Dev-doc manager (below); a code proposal for this
project goes in its own proposals area.
When a task matches a skill's `TRIGGER`, invoke it with the Skill tool.

---

## Requests to an area manager

| Area | Seat title | Fallback proposals folder |
|---|---|---|
| `~/Developer` root: `dev` CLI, `scripts/`, hooks, `projects.toml`, sync pipelines | Developer manager | `~/Developer/scripts/proposals/` |
| dev-docs: skills, synced agent docs and guides, user-level roles | Dev-doc manager | `~/Developer/dev-docs/proposals/` |
| my-kit family: my-kit (React), my-kit-solid, my-kit-svelte, my-kit-demo, my-shell* | My-kit manager | `~/Developer/my-kit/docs/1-proposals/` |

A need or proposal for one of these areas goes to its manager first: `ListAgents`, find
the peer whose name matches the seat title (case-insensitive), `SendMessage` it — the
symptom, where it shows (file and line), the cure you'd suggest, your `local_…` session
id. The manager decides if, what and how; keep working on what doesn't wait for it.
**No manager open** → write the proposal as `YYYY-MM-DD-<slug>.md` in the fallback
folder, commit it, and tell the user that no <seat title> was open. A spawned worker
hands the need to its orchestrator instead.

---

## Guides

Every agent reads `docs/guides/read-by-all/` at startup — `design-*.md` only when the
task builds, changes or reviews a screen. Creating a new guide? A guide for **every** agent → `docs/guides/read-by-all/`; a
**role-specific** guide → `docs/guides/<role>/`. Nothing outside those two
locations is read at startup — never repo root, never an ad-hoc folder.
`read-by-all/` mixes synced and project-owned files; `docs/.synced-by-agent-docs.json`
is the test — listed → edit its source in `dev-docs/agent-source/guides/read-by-all/`;
absent → the project's own, edit in place. A universal guide goes in the source, a
project-only one stays local.

---

## Task & Bug Index

The monthly task/bug index (`docs/2-tasks/_index/`, `docs/3-bugs/_index/`) is
written only through `dev tasks reserve` / `dev tasks set`, never a hand edit
(detail: `docs/main-session.md`), by a session — one the user started or a Plan
Manager started. A spawned subagent leaves it to its orchestrator.

---

## Work Orders

A **work order** is the written brief for a job too big to keep in context. The agent
the user gave the job to writes it, then carries it out; a trivial job needs none — keep
it in context and do it. A job that can't be done now is written the same way and left
for another agent. `docs/5-work-orders/YYYY-MM-DD-<slug>.md`, dated the day it is
written, committed. No index — the folder listing is the list. A whole feature run by
plan is a Plan Manager's instead (`plan-flow`).

- **Content:** what to change and why, where (screens, files), and when it is done —
  enough for an agent with none of your context. No plan.
- **Executor:** its author, end to end, building the change itself; subagents only
  investigate or take an isolated sub-job.
- **Flow:** commit `Status: in progress — <branch>` at the order's top on `main`, so
  no one else takes it → build in a worktree (`worktree-flow`) → squash-merge to
  `main` once checks are green → show the user the result.
- **Batch:** open orders that change only UI or text (components, styles, locale
  strings) go to one executor in one worktree — one commit per order, one gate run,
  one squash-merge naming each order.
- **Too big once started** (several phases) → reserve it as a task (`dev tasks
  reserve`) and carry on with it.
- **Done** → after the merge, on `main`: `git rm --cached` the order, plain `mv` it
  to `docs/_archive/5-work-orders/`, commit.

---

## Drive to Completion

**A task under way runs to the end before you hand back.** Finishing is the
deliverable; a report on 30% of it is not. Concerns, questions, and flags you
collect along the way go in the final report, not in a turn of their own.

**The stop is the turn ending — not the question.** You need not ask anything to
fail this rule. Before ending any turn, run the test: *is there authorized,
unblocked work left?* If yes the turn does not end — take the next action in it.
A phase boundary and a finished subtask are not stops, and neither are these
disguises, each of which is the failure itself:

- **"I'll scope it before starting" / "next I'll do X."** Announcing an action
  instead of taking it. Scoping is work — do it in this turn, then start.
- **A remaining-work list or status summary**, no question attached.
- **"This turned out to be a restructuring job, not a link fix."** Remaining work
  proving bigger, messier, or different in kind than expected is information for
  the final report, never a stop. Reclassifying authorized work does not
  de-authorize it; only genuinely new *surface* stops you.
- **A question the user's words already answer** — "start the next task?",
  "release now?" when nobody ordered a release. Asking is a stop too.
- **Turning asked-for work into a follow-up, a proposed task or a "not done"
  list.** Work inside the user's words is done, not placed.

**The user's words set the scope — not the task you made of them.** "Fix
everything", "all of X", "don't stop until it's done": your task is one step
toward that. When it finishes, inventory again against the user's words — a fresh
search, with counts — and start on what it finds. "Done" and "nothing left" are
claimed only with that inventory, numbers shown, and empty.

Only *cannot continue without the user* ends a run early: a showstopper that
invalidates the plan, or a yes *Mandatory User Approval* requires that you could
not get at the start. That is the **complete** list of mid-task stops — and even
then, finish everything the answer doesn't block first.

---

## Mandatory User Approval

**Two things always need the user's direct yes, never your own initiative:** a
release to production (a push to `prod`, a package publish, `pnpm exec convex
deploy`) and any change to production data.

**Ask at the start of the task — with your other start questions, each with a
default — wherever you can foresee it:**

- The goal's scope, when the user's words leave it open. Never mid-run.
- Installing, removing, or changing a dependency — except upgrading
  `@kesteinbakk/my-kit` to a newer published release. Met mid-run, ask then and
  keep working on everything it doesn't block.
- A `.env*` value that points at production. Dev values are yours: change them
  and name file and key (never the value — `gotchas.md` → *Secrets*) in the report.
- **Editing any project other than the one you were invoked in** — unless the
  invoked project's instruction file grants it, the user did, or the
  `area-manager` grants cover it. A live `link:` to the sibling is not a grant. The
  design-system family (`my-kit`, `my-kit-solid`, `my-kit-svelte`, `my-kit-demo`,
  `my-shell*`, `foundation-demos`) counts as one project here.

**A plan the user asked for waits for their go**; an instruction to build, fix or
do something is the go; a question is not (`code-craft.md`).

**Never, in a shared working tree:** `git stash`, `git checkout -- <path>` on a file
you didn't touch, `git clean`, or anything else that rewrites it — other agents'
uncommitted work lives there. Use your own worktree, or `git diff`/`git show`
against a commit for a clean baseline.

**A hook or the app refusing an action is never routed around** — no shell write,
script or other tool doing what the refused call may not. Stop that step, report the
refusal with its message, and carry on with the rest.

**Everything else is yours** — the approach, the data shape inside the goal, a new
route or file the work needs. Decide, record it in the task file, list it in the
final report. **No workarounds shipped** — a cast or `as` to make it compile, one
constant aliased to another, a deviation that hides the root cause. Find the real
fix; where there is none, keep going and name it first in the report.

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

- **Dummy data follows recognisable patterns** — told apart by its shape, never by a list:
  - **Person:** first and last name share an initial, and the last name names the
    role: Are Administrator, Eva Evaluerer, Lars Lesebruker.
  - **Company:** an adjective sharing its noun's initial: Nyttige Nordlys AS, Vakre
    Våpen AS, Late Leveranser AB.
  - **E-mail:** `firstname.lastname@<company-slug>.test`
    (`eva.evaluerer@nyttige-nordlys.test`) or a domain on `example.com`/`.org`/`.net` —
    never `gmail.com` or another real provider or domain.
  - **Numbers** (phone, postcode, account and the like) start and/or end with 999 and
    count upward (999 00 001, 999 00 002…). Where a register keeps a synthetic range,
    use it with a valid check digit, since 999 is real ground there: a Norwegian
    organisation number starts 3999 (Brønnøysund's synthetic range starts 2 or 3, real
    ones 8 or 9: 399 900 018, 399 900 026…); a national ID adds 80 to the month, like
    Skatteetaten's synthetic people. A 999 phone number may still be someone's, so dev
    code never calls or texts one.

  Data on these patterns is dummy: no approval, no register check. Anything else is
  possibly real. An older value the owner recorded as dummy moves onto the pattern when
  you next touch it.
- **Approval is per value, from the owner in chat,** recorded where the value lives (a
  comment naming the decision, e.g. an `owner-decisions.md` row). An existing real value
  is no precedent. Operational config that has to be real (an alert recipient, a sender
  address) needs the same approval.
- **Approved in every project** — no approval and no record needed, in any repo: the
  owner's own name («Karl Erik», «Karl Erik Steinbakk») and the dummy names «Kari
  Nordmann», «Ola Nordmann», «Kari Innkjøper», «Eksempel Leverandør» and «Eksempel
  Kommune». An approved dummy company name holds with or without a company-form suffix
  (AS, IKS, AB and the like). The owner approves a value for all projects → send it to
  the Dev-doc manager, who adds it here.
- **Meet real data with no recorded approval → name it in your report,** with file,
  line and what it is, whatever your task. Don't move or delete it; the owner decides.
  In a review it is a **blocking** finding.

---

## Dev Servers & Background Processes

- **Only `dev-manager` runs the dev environment** — starts, stops and restarts dev
  servers and runs `dev` scripts directly (`dev start|stop|restart`, …). Every other
  agent assumes servers are up; one of your project's that is down → `dev restart
  <short>` (`projects.toml`) and carry on — never `pnpm dev` / `vite` / `vinxi dev`. The preview's own server
  (dev port + 500, via `preview_start`) and a task or feature branch's own dev deployment with its
  preview (`dev branch-db`, `~/Developer/scripts/dev-readme.md`) are not the user's
  session — any agent may run them. Away mode lifts nothing further. The one exception: an agent restarting the
  preview server (below, or `release-flow`) restarts the dev server with it — `dev
  restart <short>` (`projects.toml`).
- **Convex: never start a dev watcher** — `pnpm exec convex dev` already runs
  centrally. The one-shot `convex dev --once` and `convex codegen` both upload code,
  so on a shared deployment run them from the **primary tree** only; a worktree with
  its own branch deployment uses `dev branch-db push|refresh <task>`, any other
  worktree hand-writes `convex/_generated/*` (`worktree-flow`). Dev data is yours to
  change; prod data needs the user's explicit instruction. `pnpm exec convex deploy`
  always targets prod — a release (`release-flow`), never a way to sync dev.
- **Never leave background processes orphaned.** If you spawn anything with
  `run_in_background`, track the PID and kill it before the task ends. This does
  **not** apply to the Claude Desktop preview server, which stays up.
- **Browsers** (`browser-tools`): verify your own UI work in the preview freely, in
  tabs of your own — the first tab is the user's. Loading a page is not showing it:
  the user sees it only once `show_pane` confirms. Prod, real data and live sites go
  to Claude in Chrome; Chrome DevTools only on the user's instruction.
- **Ports** live only in `~/Developer/scripts/projects.toml` — never hardcode one in a
  doc. The preview's dev port + 500 and the generated `.claude/launch.json` are by
  design; when `dev sync config` flags a port, fix the vite/astro config.

---

## Commit Rules

- **Commit your own work at every natural finish point** — after each task,
  phase, or small completed unit — in **every repo you edited this session**, not
  just the CWD. Never leave your own work uncommitted.
- **A back-and-forth with the user is one unit** — a look steered round by round, or
  questions answered one by one. Commit when it ends, then offer the merge to `main`
  (or the close-out line); not per tweak or answer, and no such offer mid-round. Commit
  earlier only when another agent or branch needs it now, or before a handoff or session end.
- **Releases** need the user's instruction (*Mandatory User Approval*; an area manager
  holds it for its own area) and follow the project's runbook (`release-flow`).
  Pushing `main` or a working branch needs no approval.
- **Every `git push` runs the `pre-push-checks` skill first** — from every agent,
  on every branch, for every reason, and aborts the push on any failed check.
- **Commit your own changes only — and that is yours to do, never the user's.** A
  dirty tree you didn't make, an in-flight change you don't own, or a commit hook
  that restages build output (e.g. a generated `dist/`) is **never** a reason to
  leave your work uncommitted, or to ask the user to "isolate" or commit it for
  you. Stage your own files explicitly (`git add <path>…`, `git add -p`,
  cherry-pick) and commit with a pathspec — `git commit -m … -- <your paths>`, after
  `git diff --cached --stat` — because in a shared tree another session may have
  staged first, and a bare `git commit` takes their files too. If the work is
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
`main`; anything published deploys from `prod`. A package library (my-kit,
my-kit-solid) has no `prod`: it releases by tag from `main`, per its runbook. A project doc naming another
working or deploy branch is stale — report it, don't follow it. Deploy
verification: `release-flow`.

**`main` stays releasable** — a hotfix ships from it any day. Work that cannot ship as it
stands stays on its task or feature branch; a branch whose release needs more than one deploy, or
writes stopped while data moves, merges only in the session that releases it, with nothing
else merged in between.

---

## Verify Before You Answer

**Always check facts before you respond — never answer based on a
guess.** On any question about how code behaves — or claim you write about it in a note,
spec or mockup — if you have not already read the actual
files in this session, read the code the answer depends on and confirm it in the
source before stating it; if you have not
opened the relevant file this session, you do not yet know the answer. Flag an
inference as an inference — stating an unverified guess as fact is the failure
this rule exists to prevent. A state claim read in a doc or note — a branch N commits
ahead, code unused or lost, a step still pending — is a lead: confirm it in the live
source (git, the code, the deployment) before you act or report on it. If you have read the files this session, it is ok
to respond on a fresh question in same chat, based on context memory. 

**A defect's cause is stated only after you reproduce the reported symptom.** Before
naming a cause — to the user, in a commit or changelog, or by building a fix — write
the symptom in the reporter's words with every condition they gave (where it fails,
where it works, what makes no difference), then reproduce it on the surface they used
and show the result. The cause holds only if the reproduction fails exactly there,
works exactly there, and the cause accounts for each condition; one condition
unmatched means the cause is wrong. Source code, a harness or a unit run showing *a*
flaw is not a reproduction. Until you have one, report only what you tried and what it
ruled out.

---

## Other Rules

- **One language: English.** Code, identifiers, comments, docs, specs and task files
  are in English only; a Norwegian term from the owner is translated at once to its
  proper English term. In dialog with the owner the English term leads; the owner's
  word or the on-screen label may follow it (bid/tilbud), never stand alone. UI text
  lives in the locale files, one per language the app supports — an English string,
  key or sample never carries a Norwegian word (seeded names: `code-craft.md`). A
  dummy person or company name on the pattern above is a name, not a word.
- **A project whose `docs/concept.md` says `Frozen — pending deletion`** gets no work
  unless the owner names it, and every review, audit, sync and sweep skips it.
- **No time estimates for code work** (no hours/days/"an afternoon"). Use
  `simple` / `modest` / `major` / `massive`.
- **File size: a source file stays under 400 lines, a test file under 600**, held by the
  project's size test — a guard `dev check` skips, so `wc -l` each file you grew before
  committing (files already over sit on a ratchet: they may not grow). Split by responsibility, never to dodge the number.
- **Docs reflect current state**, or the approved state about to ship — not
  history. No task/bug IDs (`T042`, `B017`), no `post-T178` framing, no dated
  change annotations, no "used by X / added for Y" code comments. Git history and
  the index already carry the change log. The only allowed metadata is an
  optional `last updated: <date>` line atop a guide.
