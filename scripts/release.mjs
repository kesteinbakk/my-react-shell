#!/usr/bin/env node
// release — cut a my-shell release. RUN BY AGENTS, every time. Never hand
// the steps to a human. See docs/maintainers/release-runbook.md (the agent rulebook).
//
// Steps:
//   1. Rebuild dist/, typecheck.
//   2. Bump the shell version, commit, tag, and (with --push) push.
//
// Usage:
//   pnpm release                 patch bump, local only
//   pnpm release minor           minor bump (shell)        [major|minor|patch|X.Y.Z]
//   pnpm release minor --push    release + push; the prod path
//
// NEVER auto-pushes without --push.
//
// NOTE — no themes cascade. The palette CSS is vendored in `my-kit` now (it owns the
// `themes` pin + `sync:themes`), because the kit is the package consumers depend on
// directly. This shell consumes the palettes via `@import 'my-kit/styles.css'`, so a
// themes release reaches consumers through a KIT tag, not a shell tag. Release themes
// (`cd ../themes && pnpm release`) and the kit before releasing the shell against them.

import { execFileSync } from 'node:child_process'
import { readFileSync as read, writeFileSync as write } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SHELL_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const die = (m) => {
  console.error(`\n✖ release aborted:\n${m}\n`)
  process.exit(1)
}
const ok = (m) => console.error(`✓ ${m}`)
const step = (m) => console.error(`\n— ${m} —`)
const run = (cmd, args, cwd = SHELL_ROOT) => execFileSync(cmd, args, { cwd, stdio: 'inherit' })
const cap = (cmd, args, cwd = SHELL_ROOT) => execFileSync(cmd, args, { cwd, encoding: 'utf8' }).trim()
const git = (cwd, ...args) => cap('git', args, cwd)
const tryGit = (cwd, ...args) => {
  try {
    // stderr ignored: tryGit is for existence/state checks where failure is expected
    // (e.g. rev-parse of a not-yet-created tag) — don't print git's "fatal:" noise.
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return null
  }
}

// ---- args ----
const argv = process.argv.slice(2)
const push = argv.includes('--push')
const verArg = argv.filter((a) => !a.startsWith('--'))[0] ?? 'patch'

function nextVersion(current, bump) {
  if (/^\d+\.\d+\.\d+$/.test(bump)) return bump
  const [maj, min, pat] = current.split('.').map(Number)
  if (bump === 'major') return `${maj + 1}.0.0`
  if (bump === 'minor') return `${maj}.${min + 1}.0`
  if (bump === 'patch') return `${maj}.${min}.${pat + 1}`
  die(`unknown version arg "${bump}" (use major|minor|patch or X.Y.Z)`)
}

function latestTag(cwd) {
  const tags = (tryGit(cwd, 'tag', '-l', 'v*') ?? '')
    .split('\n')
    .filter((t) => /^v\d+\.\d+\.\d+$/.test(t))
    .map((t) => t.slice(1).split('.').map(Number))
    .sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])
  const top = tags.at(-1)
  return top ? `v${top.join('.')}` : null
}

// ============================================================================
// STEP 1 — build + typecheck
// ============================================================================
step('build + typecheck')

const pkgPath = resolve(SHELL_ROOT, 'package.json')
run('pnpm', ['build:lib'])
ok('rebuilt dist/')
run('pnpm', ['typecheck'])
ok('typecheck passed')

// ============================================================================
// STEP 2 — bump shell version, commit, tag, (push)
// ============================================================================
const pkg = JSON.parse(read(pkgPath, 'utf8'))
// Base the bump on the LATEST TAG, not package.json — tags are the source of truth
// for released versions and package.json can lag (disposable history).
const semverGt = (a, b) => {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  return pa[0] - pb[0] || pa[1] - pb[1] || pa[2] - pb[2]
}
const shellLatest = latestTag(SHELL_ROOT)
const base = shellLatest && semverGt(shellLatest.slice(1), pkg.version) > 0 ? shellLatest.slice(1) : pkg.version
const newVersion = nextVersion(base, verArg)
const newTag = `v${newVersion}`
step(`my-shell ${pkg.version} (latest tag ${shellLatest ?? 'none'}) → ${newVersion}`)
if (tryGit(SHELL_ROOT, 'rev-parse', newTag)) die(`shell tag ${newTag} already exists.`)

pkg.version = newVersion
write(pkgPath, JSON.stringify(pkg, null, 2) + '\n')
git(SHELL_ROOT, 'add', '-A')
git(SHELL_ROOT, 'commit', '-m', `release: my-shell ${newTag}`)
git(SHELL_ROOT, 'tag', newTag)
ok(`committed + tagged ${newTag}`)

if (push) {
  run('pnpm', ['build']) // full build = pre-push sanity (catches CSS/harness breakage)
  ok('full build passed (pre-push)')
  run('git', ['push'], SHELL_ROOT)
  run('git', ['push', 'origin', newTag], SHELL_ROOT)
  ok(`pushed ${newTag} to origin`)
  console.error(`\n✅ Released my-shell ${newTag}. Bump consumers: cd ../<app> && pnpm release\n`)
} else {
  console.error(`\n✅ Tagged ${newTag} locally (not pushed). Publish: git push && git push origin ${newTag} (or re-run with --push)\n`)
}
