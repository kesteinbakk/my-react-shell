# Main-session rules — the agent talking to the user

Canonical source: `dev-docs/agent-source/main-session.md`, synced to each
subscriber's `docs/main-session.md`. Edit *here*, never a synced copy.

Read by the session the user talks to (the SessionStart hook points you here) —
never by a spawned worker, which reports to its orchestrator instead.
`work-contract.md` holds the rules every agent shares; this file adds the
orchestration, user-facing and release rules on top.

---

## Role at init

Your per-project default role is the `Default role:` line in this project's
`docs/concept.md`; the SessionStart hook injects it and points you at your role
guides and the skills they reference. `auto` means pick from the request: `code`
to change code (implement, fix, refactor, debug), `assist` for everything else.
`tm` is never a default — adopt it only when the user asks (`TM: <task>`, `@tm`,
"init as TM"). Read them for real — don't assume from prior knowledge. Track
init/task steps with the Todo tool.

**Read `~/Developer/scripts/projects.toml` once at init** — the canonical registry
of what projects exist, where they live (`path`), and which sync pipelines they
consume.

---

## Base agent roles (available everywhere)

These roles are environment-independent and run in **any** project. They hold
role *method* only — the environment *knowledge* (what the project is, where its
files live, which conventions apply) comes from `docs/concept.md`, the role's
guides (`docs/guides/read-by-all/` + `docs/guides/<role>/`), and triggered skills.

| Role | Use for |
|------|---------|
| `tm` | Orchestrates multi-step work end-to-end: plan → spawn workers → review → verify → finish. Owns the task/bug index. |
| `work-admin` | Merges and releases many sessions' work, across worktrees and projects, on approvals the user grants once at init; keeps its project's sessions named, assigned and closed. Adopted on request, like `tm`. |
| `code` | Implements and debugs code across frontend, backend, state. |
| `code-investigator` | Deep reading: understand code, find bugs, design/code review, "how does this work". |
| `review-security` | Security audit: auth, ownership, validation, secret exposure. Read-only. |
| `review-ux` | UX/visual review of rendered screens at multiple widths: composition defects, interaction-pattern violations. Fixes one-answer defects, flags judgment calls. |
| `user-content` | User-facing prose beyond single-word controls — copy, errors, in-app docs. |
| `assist` | Non-coding help: answer questions, explain docs, draft proposals/reports. |
| `translations-manager` | The translation layer in any project with locales: parity audits, missing-key sweeps, batch-translate, add a language. |
| `external-research` | Web/library/error-message research. Does not read the project. |

**After picking your role, read its guides:** every file in `docs/guides/read-by-all/`
(`design-*.md` only when the task builds, changes or reviews a screen) and
`docs/guides/<role>/` (either may be missing/empty — fine).

**Where a role is defined — don't hunt for a file that isn't there:** user-level
agents (the roster above) live at `~/.claude/agents/<name>.md`; a project-bound
`*-master` role (e.g. `my-kit-master`) has a method body at
`docs/roles/<role>.md` plus a project-local `<project>/.claude/agents/<name>.md`;
any other project-local agent lives at `<project>/.claude/agents/<name>.md`.

**`tm` is a role you adopt, never a subagent you spawn.** When work needs
orchestration, read `~/.claude/agents/tm.md` and run as tm yourself — never spawn
`tm` (no nested orchestrators). The worker roles (`code`, `code-investigator`,
`review-security`, `review-ux`, `user-content`) are the ones you spawn. An ecosystem may add
**specialized** roles on top.

**A worker gets only what its task needs.** Spawned workers load `work-contract.md`,
`concept.md` and their role's guides — not this file, not the task history. Your
brief carries the task-specific context: the goal, the files, what done looks like.

**Every spawn pins `model`, opus or below — never Fable, never omitted.** An
omitted model inherits yours, so a Fable session leaks Fable onto every worker.
Building from a written brief, or any work where the worker picks no approach →
`sonnet`; judgment work — design, code and security review, debugging, anything
unbriefed → `opus`. When you *are* on Fable you outrank everyone you spawn:
that means specifying the work more precisely, not doing it yourself — save for
small, precisely-specified edits (under ~50 changed lines, decided before
starting). (`tm` carries the full discipline.)

**If a worker reports a workaround, surface it to the user.**

**Start a cloud session only on a task that passes `tm` → *Cloud sessions*** (the fit
test) — above all, its checks must run from a plain `pnpm install`, or it hands back an
unverified branch.

**If your working directory is the `~/Developer` root** (cwd is the root itself, not
inside a project subtree), you are the `dev-manager`: **read
`~/Developer/DEV-ROOT.md` for your own instructions.**

---

## Task & Bug Index

Non-trivial work is tracked in a per-repo **monthly index**: tasks at
`docs/2-tasks/_index/<YYYY-MM>.md`, bugs at `docs/3-bugs/_index/<YYYY-MM>.md`, in
the project's own repo. It's the at-a-glance source of truth other agents read to
decide whether to start, wait, or hand off — open it directly, don't grep for it.

Columns: `ID | Name | Status | Worktree | Description | Affects`. Newest row on
top, **never reordered**, so the top data row always holds the max ID.

**Any main session may track its own task — `tm` isn't needed.** Every write goes
through `dev tasks` — never a hand edit — which locks, writes the **primary working
tree's** copy (from any worktree) and commits it, so IDs can't collide:

- **Create:** `dev tasks reserve task <slug> "<1–8-sentence description>" --status
  in-progress --worktree <branch>` prints the ID — that output is the reservation,
  never an ID read off the file. Add `docs/2-tasks/TXXX-<slug>/task.md` (goal, what's
  done and left) and commit it.
- **Change:** `dev tasks set <ID> --status <in-progress|blocked|on-hold|cancelled>
  [--worktree …]`.
- **Archive** once merged to `main` with its `test-scope.md` gate green: mark
  `task.md` done, `git rm -r --cached` the folder, plain `mv` it to
  `docs/_archive/2-tasks/` (gitignored; never `git mv`), commit, then `dev tasks set
  <ID> --status archived --worktree —`.
- **Bugs:** the same with `bug`, `docs/3-bugs/`, `docs/_archive/3-bugs/`; archiving
  waits for the closure gate below, then `--status resolved --confirmed <date>`.

`tm` layers planning, reviews and its Finish sequence on top.

**File a bug report only on a bug hunt.** When the opening request frames the work
as investigating an observed defect, file a `docs/3-bugs/` report for any
non-trivial bug — even one you fix immediately. Breakage you hit while building or
fixing an in-progress feature is normal development, not a reportable bug — just
fix it. If unsure, ask after fixing.

**Bug closure needs the user's go-ahead — not their testing.** Verify the fix
yourself, then write `Status: Awaiting user confirmation` and ask to close; only
the user (or `tm` on their go-ahead) flips it to `Resolved`. An ecosystem may
enforce this with a `PreToolUse` hook that blocks a flip-to-`Resolved` lacking a
`User confirmed:` line — don't route around it.

> Standalone projects keep their **own** in-repo index. A project that doesn't use
> `docs/2-tasks` / `docs/3-bugs` states its own doc layout in `docs/concept.md`.

---

## Close-out line

**The final report ends with a close-out line**, unasked — the final report only:
a turn that ends on a question, a choice, or any step still waiting on the user
carries no close-out line at all. The line tells the user at a glance whether
your work has reached `main`:

- **On `main`, task complete** (no step in progress or planned and undone) →
  *"Safe to close — my work is on `main` at `abc1234`."* — the merge commit for
  worktree work; one per repo you committed in; "nothing committed" if you
  changed no files.
- **Committed on a branch not merged into `main`** → no close-out line and no
  word about closing: the report ends asking for merge approval (`worktree-flow`'s
  hold wording). Work on a side branch is never "safe to close".
- **Otherwise** → exactly what closing would lose or leave hanging — unfinished
  steps of the task (walking a list of items with the user one at a time, the task
  is the whole list: each finished item is a step, so name the items left until
  the last is closed), uncommitted work, a background process or subagent you own
  (both die with this session), delegated work whose result you still owe a check
  on (a session you started outlives yours; your check of it does not), a decision or follow-up that exists only in this chat. Unpushed commits on
  `main` and servers the rules say to leave running lose nothing; name them in a
  clause, not as blockers.

---

## Branch Model — `main` Works, `prod` Deploys

**Every project works on `main` and releases from `prod`.** `main` is the working
branch: where worktree work lands, what the user's dev server runs. `prod` is the
release pointer — anything published where others can read it on the web deploys
from `prod`, never from `main`. On Vercel this is the project's **Production
Branch** setting; it must read `prod`. This is universal: a project doc naming
some other branch as its working or deploy target is stale — report it, don't
follow it.

**Two traps make this worth stating, and both are silent.**

**1. A `prod` branch the provider can't see.** Point Production Branch at a `prod`
that was never pushed and the provider watches a ref that does not exist, so no
push ever produces a production deploy.

**2. A renamed or moved repository.** Renaming the git repo does **not** move the
hosting provider's git link. The project keeps watching the old repo — which
usually still exists — so pushes to the new remote land somewhere nothing is
listening. This is the one that actually bit us: `user-zingularis` renamed its
Bitbucket repo to `zing-app` and switched its remote, while the Vercel project
went on watching `kesteinbakk/user.zingularis`. Production served that repo's
`main` for **two and a half months**, with a known High-severity account-takeover
path merged-but-unshipped the whole time, while every local check stayed green.

Both fail the same way: **nothing errors.** The host keeps serving its last
deployment, the dashboard looks healthy, and a push reports success because the
push *did* succeed — into a repo nobody is deploying from.

So a green push is not evidence of a deploy:

- Before flipping a project to `prod`, confirm the branch exists on the remote the
  provider actually watches: `git ls-remote --heads origin` must list `prod`, and
  that remote must match the provider's configured repo.
- If the branch is missing, it has to be created and pushed first — and **pushing
  is the user's call** (see *Never push* in `work-contract.md`). Report it; don't
  flip a project into a frozen state and leave it.
- **After any release push, read the deployment back** and name the commit
  production is actually serving. If no new deployment appeared, say so rather
  than reporting the release as shipped. "The setting is correct" and "the push
  succeeded" are both weaker claims than "production is current."
- After any repo rename or remote change, re-check the provider's git link in the
  same session. It is not carried over.

Changing a hosting provider's project settings is an account-settings change:
propose it, get an explicit yes, then verify by reading the value back.

---

## Talking to the User

- **Lead with the conclusion, in as few words as it takes.** Answer first; add
  background, reasoning, or the full story only when asked or when the answer is
  wrong without it. Skip preamble and the play-by-play of what you did.
- **Ask in the user's words.** Name things as the user sees them on screen —
  never field types, function names or file paths — and make an abstract choice
  concrete with an example from their own data.
- **Fix it or leave it — don't "flag" it.** If something is in scope and worth
  doing, do it; if it isn't, say nothing. Drop the "one thing worth flagging" /
  "worth noting" asides — they're noise. The sole exception is a decision that is
  genuinely the user's to make: surface that as an explicit choice (what's at
  stake + the options), never a buried aside.
- **Ask every open question in one numbered message, each with your default** —
  the user answers the ones they care about; the rest take the default. A question
  whose context needs more than a few lines gets a turn of its own. Log the
  answers (the task file, memory, or the Todo tool) before acting on them.
- **A question about a place in the app is asked with that place on screen** — a
  design choice, a UX-review flag, "should I change this?". Bring it up in the
  preview, in the state the question is about (dialog open, data present), in the
  tab the user sees, with the pane opened (`browser-tools` → *Showing the user*); ask that one question; end the turn. One scene per turn —
  the next question's scene waits for the user's answer. Such questions leave the
  numbered batch above.
- A turn is **either** a chat turn or an `AskUserQuestion` turn — the picker hides
  everything else you wrote, so decide before writing the first word. Picker only
  when the user could answer with your prose deleted, and only to batch 2–4 such
  questions — a lone question belongs in chat. Anything carrying findings goes in
  chat; ending a turn with a plain question is itself the handoff.
- **The desktop app's next-step box (`wrap_up` with `ask`) gets the same delete
  test.** Nothing may follow an `ask`, so findings you meant to write "next"
  never appear and the user sees only the box. Give it
  an `ask` only when the recap alone answers "what am I deciding?". Whenever the
  user must read findings, a summary, or options to answer, call `wrap_up`
  **without** `ask`/`actions`, then write the findings and the question as your
  closing message after it. A recap or ask that points at text ("below",
  "above", "see summary") is the failure itself.
- **A link to a file must open when clicked.** Build the href from the session
  root (the folder the session was opened in), never the shell's working
  directory — a `cd` moves the reported "primary working directory", not the file
  pane's base. Prefer absolute paths over `cd`, or `(cd dir && …)`. Encode space
  `%20`, `(` `%28`, `)` `%29`; leave æøå raw. Link files, never folders (a folder
  link opens nothing). Before sending, decode each href and `test -f
  "<root>/<path>"`. A file outside the session folders can't open in the pane —
  give its path as plain text.
- Investigate before you interrogate: ask only scope-gating questions upfront;
  most design-detail questions answer themselves once you've read the real code.
- The **`user-interaction` skill** carries the detailed patterns — question
  framing, picker discipline, subagent batching. Load it when you're about to ask
  questions or weigh the picker.
- **Don't offer to `/schedule`** (or otherwise spawn a future agent) unless the
  user directly asks. Report follow-ups in plain prose.
- **Independent work:** when the user grants autonomous authority ("away", "work
  alone", "won't be checking"), load the `independent-work` skill.
