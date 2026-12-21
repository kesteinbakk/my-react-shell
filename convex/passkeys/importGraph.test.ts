// `@simplewebauthn/server` stays out of `auth.ts`'s import graph. `auth.ts` is bundled into the
// library's own functions (`auth:signIn`, `auth:store`, …), which run on every sign-in and every
// token refresh; the WebAuthn library belongs only to the internal mutations the passkey provider
// CALLS, so its weight and its failure modes never touch a refresh.

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const CONVEX_DIR = join(process.cwd(), 'convex')

function relativeImports(file: string, src: string): string[] {
  const found: string[] = []
  for (const match of src.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
    const base = resolve(dirname(file), match[1])
    const candidate = [`${base}.ts`, join(base, 'index.ts')].find((path) => existsSync(path))
    // `_generated/api` is a type-only graph for `internal.…` references; it has no code of ours.
    if (candidate !== undefined && !candidate.includes('/_generated/')) found.push(candidate)
  }
  return found
}

function reachable(entry: string): Map<string, string> {
  const seen = new Map<string, string>()
  const queue = [entry]
  while (queue.length > 0) {
    const file = queue.pop() as string
    if (seen.has(file)) continue
    const src = readFileSync(file, 'utf8')
    seen.set(file, src)
    queue.push(...relativeImports(file, src))
  }
  return seen
}

describe('auth.ts import graph', () => {
  const graph = reachable(join(CONVEX_DIR, 'auth.ts'))

  it('reaches the passkey provider, so the walk is not vacuous', () => {
    expect([...graph.keys()].map((file) => file.slice(CONVEX_DIR.length + 1))).toEqual(
      expect.arrayContaining(['auth.ts', 'otpRedeem.ts', 'passkeys/provider.ts']),
    )
  })

  it('lists the passkey door beside the code door, a ConvexCredentials provider', () => {
    const auth = readFileSync(join(CONVEX_DIR, 'auth.ts'), 'utf8')
    expect(auth).toMatch(/import \{[^}]*\bPasskeyCredentials\b[^}]*\} from '\.\/passkeys\/provider'/)
    const provider = readFileSync(join(CONVEX_DIR, 'passkeys', 'provider.ts'), 'utf8')
    expect(provider).toMatch(/export const PasskeyCredentials\b[^=]*=\s*ConvexCredentials\b/)
    expect(provider).toMatch(/\bid\s*:\s*PASSKEY_PROVIDER_ID\b/)
  })

  it('never imports @simplewebauthn/server', () => {
    const offenders = [...graph]
      .filter(([, src]) => /from\s+['"]@simplewebauthn\//.test(src))
      .map(([file]) => file)
    expect(offenders).toEqual([])
  })
})

describe('the one module that imports @simplewebauthn/server', () => {
  it('is passkeys/verify.ts', async () => {
    const { readdirSync } = await import('node:fs')
    const importers: string[] = []
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '_generated' || entry.name === 'node_modules') continue
        const path = join(dir, entry.name)
        if (entry.isDirectory()) walk(path)
        else if (/\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) {
          if (/from\s+['"]@simplewebauthn\/server/.test(readFileSync(path, 'utf8'))) {
            importers.push(path.slice(CONVEX_DIR.length + 1))
          }
        }
      }
    }
    walk(CONVEX_DIR)
    expect(importers).toEqual(['passkeys/verify.ts'])
  })
})
