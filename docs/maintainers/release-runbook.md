# Release rulebook (for agents)

last updated: 2026-06-22

**This is an instruction set for agents, not a how-to for the human.** Releasing
`themes` / `my-shell` / a consumer is an **agent responsibility** — you run
the commands, every time. Never hand a list of release steps to the user and never
say "here's your runbook." The user expects 100% dev↔prod visual parity and an
unfailable, fully-scripted release; the scripts below enforce it. This file must
make sense to an agent that has none of this conversation's context.

## Model in one paragraph

A consumer depends on **only `my-kit`**. The shared `themes` palette CSS is
**vendored into the kit's shipped `src/themes/`**, so there is no transitive `themes`
git-dep for a consumer to resolve or authenticate to.

**The shell no longer owns the themes release.** The palettes moved to `my-kit` (it owns
the `themes` pin + `sync:themes`), so a themes change reaches consumers through a **kit**
tag: release `themes`, then `my-kit`, then anything pinned to the kit. `pnpm release` here
only builds, typechecks, bumps, commits, and tags the shell — no themes cascade. See
[distribution-model.md](../guides/distribution-model.md).

## The chain

```
themes  ──(vendored at shell release)──►  my-shell  ──(git-dep tag)──►  consumer (offansk)
```

## Rule 1 — to ship shell and/or themes changes, run ONE command

```bash
cd ~/Developer/my-shell && pnpm release minor --push    # [major|minor|patch|X.Y.Z]
```

`pnpm release` (script: `scripts/release.mjs`) does, in order, automatically:

1. **Cascades themes.** Inspects the sibling `../themes` checkout. If it has
   unreleased commits (or no tag), it **releases themes** (`pnpm release` in
   `../themes`) and — with `--push` — pushes it. If themes is already at its latest
   tag, it just makes sure that tag is on origin. Bump level for a cascade themes
   release defaults to `patch`; override with `--themes minor`.
2. **Pins** the shell's `devDependencies.themes` to the resolved themes tag and
   reconciles the lockfile.
3. Rebuilds `dist/`, runs typecheck (and a full build before pushing).
4. **Bumps** the shell version (based on the latest shell **tag**), commits, tags,
   and — with `--push` — pushes branch + tag.

So you do **not** release themes separately. Releasing the shell handles it.

**It aborts only when a human must decide** — and you relay the message, you don't
work around it:
- `../themes` has **uncommitted** changes → a person must commit them with a real
  message (the release won't author themes content commits).
- `../themes` is **behind/divergent** from its latest tag → reconcile the checkout.

`--push` is required to publish. Without it, everything is local (tag not pushed) —
use that only for a dry run. **Pushing is still the user's call** — only run `--push`
on an explicit instruction to release/publish; the local (no-`--push`) form is fine
to run when preparing. Pushing is gated by the `pre-push-checks` skill (clean tree,
typecheck, build); the script performs the equivalent.

## Rule 2 — to release themes ALONE (rare)

Only when you want a themes tag without a shell release (e.g. for `foundation`):

```bash
cd ~/Developer/themes && pnpm release minor --push
```

Normally you don't — Rule 1 cascades it.

## Rule 3 — to deploy a consumer (offansk)

```bash
cd ~/Developer/offansk && pnpm release v0.X.Y --push   # the my-shell tag to pin
```

Pins `my-shell` to the tag (the consumer's only foundation dep — no themes),
updates the lockfile, commits, pushes → triggers a **Vercel preview build** from the
real pinned tag.

**Then the parity gate (do not skip):** open the Vercel **preview** URL and look at
it. It is the actual production artifact, so it is what prod will be. When it matches
dev, **promote the preview to production**. This is how parity is *seen*, not trusted.

## One-time setup (NOT a per-release step — ops/human, can't be scripted from here)

- **Vercel project:** `my-shell` is a **public** repo, so a consumer needs **no
  token and no Install Command override** — the default `pnpm install` clones the
  `git+https://github.com/kesteinbakk/my-shell.git#<tag>` spec over HTTPS. (Only a
  *private* shell fork needs a `GITHUB_TOKEN` (fine-grained PAT, Contents: Read) + an
  install-command SSH→HTTPS rewrite.)
- **Each consumer repo:** copy the committed-link pre-commit guard
  (`cp ~/Developer/my-shell/.githooks/pre-commit .githooks/ && git config core.hooksPath .githooks`).
- **Each dev clone:** check out `themes` at `~/Developer/themes` (the shell's vendor
  + watcher read `../themes`).

## Development (no releases, no tags)

The `link:` loop shows every shell edit live with **no tagging**: the `rs:watch`
sidecar rebuilds `dist/` on save. Colour edits live in the **kit's** loop — its
`rk:watch` sidecar mirrors `../themes` → `my-kit/src/themes/`, which HMRs through to link
consumers of the kit. Tags exist only for releases.
