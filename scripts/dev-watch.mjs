#!/usr/bin/env node
// dev-watch — the shell's single dev-loop watcher, run by the `dev start`
// `rs:watch` sidecar (registry `watch = true` → `pnpm run build:lib:watch`).
//
// It runs `tsc -p tsconfig.lib.json --watch`, rebuilding dist/ (the JS a `link:`
// consumer reads) on every src edit — so the demos and evaluering see shell changes
// without a tag or reinstall. The palettes are the KIT's now (it vendors `themes`
// and runs the themes mirror in its own `rk:watch` sidecar), so there is only this
// one watcher here. One process, so `dev stop rs` / Ctrl-C cleans it up — no orphans.

import { spawn } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SHELL_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const tsc = spawn('pnpm', ['exec', 'tsc', '-p', 'tsconfig.lib.json', '--watch'], {
  cwd: SHELL_ROOT,
  stdio: 'inherit',
})

let shuttingDown = false
function shutdown(code = 0) {
  if (shuttingDown) return
  shuttingDown = true
  if (!tsc.killed) tsc.kill('SIGTERM')
  process.exit(code)
}

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))
tsc.on('exit', (code) => shutdown(code ?? 0))
