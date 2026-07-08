# Read-by-all gotchas

Cross-project, cross-tool reminders that apply everywhere. Synced to every
project's `docs/guides/read-by-all/`.

## Environment
- macOS. `timeout`/`gtimeout` are NOT installed — bound a command's runtime with the Bash tool's own `timeout` parameter, never the shell command.
- Prefer the dedicated file/search tools over shell `cat`/`sed`/`awk` when one fits.

## Convex projects
- `npx convex deploy` always targets **prod** — there is no dev variant. Dev syncs automatically the instant a `convex/` file is saved, via the `npx convex dev` process already running as a sidecar. Never run or suggest `npx convex deploy` (or "deploy to dev") to sync dev changes.

(Seed file — add cross-cutting, all-agent gotchas here. Code-craft universal rules
also belong in this `read-by-all/` bucket so spawned subagents receive them.)
