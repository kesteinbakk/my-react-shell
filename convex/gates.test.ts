// THE GATE VOCABULARY, PINNED — the part of `convex/gates.ts` TypeScript cannot express.
//
// A function defined straight from `_generated/server` bypasses `gates.ts` entirely
// and looks ordinary in review: `export const listAll = query({ … })` is valid,
// deployable and unauthenticated. No type forbids it, so it is asserted as TEXT:
//
//   pin 3 — every function is defined with a builder from `gates.ts`: no module but
//           `gates.ts` imports a raw builder, from `_generated/server` or as a
//           `*Generic` from `convex/server`.
//   pin 4 — no unauthenticated write: `gates.ts` has no `publicMutation` and exposes
//           no raw public builder without an audience check except `publicAction`
//           and `publicQuery`; those two are used by exactly the pinned functions; and
//           this app mounts no HTTP route of its own. Together with the library's own
//           `auth:*` functions, that is the whole unauthenticated surface.
//
// ADDING AN ENTRY TO ONE OF THE PINNED LISTS BELOW IS THE REVIEWABLE ACT. A new
// unauthenticated endpoint fails here until somebody writes down why it has to exist.
//
// NO EDGE-RUNTIME DIRECTIVE, unlike the `convex-test` suites: this suite reads source
// files with `node:fs` and runs no Convex function, so it wants the `node` default.
// (Vitest honours that directive ANYWHERE in a test file's text, so this comment does
// not spell it out.) What the builders DO when called is
// `convex/gatesBehaviour.test.ts`.

import { describe, expect, it } from 'vitest'
import {
  convexRuntimeModules,
  lineOf,
  maskComments,
  maskNonCode,
  moduleReferences,
  topLevelChunks,
  withoutModuleReferences,
  type SourceFile,
} from './test.sourceScan'

/** What `_generated/server` exports that defines a function. */
const RAW_BUILDERS = [
  'query',
  'mutation',
  'action',
  'internalQuery',
  'internalMutation',
  'internalAction',
  'httpAction',
]

/** The same builders, as `convex/server` exports them. */
const GENERIC_BUILDERS = RAW_BUILDERS.map((name) => `${name}Generic`)

/**
 * EVERY FUNCTION THIS APP DEFINES THAT A STRANGER CAN CALL — `module:export`, the
 * builder it is defined with, and why it may be unauthenticated. The library's own
 * `auth:signIn`, `auth:signOut` and `auth:isAuthenticated` are the rest of the
 * surface and are pinned separately below.
 */
const PINNED_UNAUTHENTICATED = new Map<string, { builder: string; why: string }>([
  [
    'signIn.ts:requestSignInCode',
    {
      builder: 'publicAction',
      why: 'the sign-in code request — a person who is not signed in yet is its only caller; it reads nothing about the address — only the caller’s own per-IP counter — queues the request for a scheduled decision, and answers every address identically',
    },
  ],
  [
    'passkeys/signIn.ts:begin',
    {
      builder: 'publicAction',
      why: 'the passkey sign-in challenge — a person who is not signed in yet is its only caller; it reads no member, takes the origin only from the deployment’s own list, stores only a hash, spends a per-IP mint budget and names a passkey only when the browser already holds its id',
    },
  ],
  [
    'passkeys/enrol.ts:beginRegistration',
    {
      builder: 'publicAction',
      why: 'an action only because the challenge must be drawn outside a mutation; it refuses a caller with no identity and writes nothing itself — its one effect is an internal mutation that runs requireMember and takes the person and session from the token, never from an argument',
    },
  ],
  [
    'release.ts:getCurrentVersion',
    {
      builder: 'publicQuery',
      why: 'the build version a stale tab compares itself against, needed before anybody signs in; a version string is not personal data',
    },
  ],
])

/** The builders `gates.ts` exposes WITHOUT an audience check, and the raw builder
 *  each one is. Neither is a write. */
const UNGUARDED_BUILDERS = { publicAction: 'action', publicQuery: 'query' }

/** HTTP routes this app mounts itself, as `"<METHOD> <path>"`. None: `convex/http.ts`
 *  mounts only the library's two `.well-known` routes. */
const PINNED_HTTP_ROUTES: string[] = []

const EVERY_FUNCTION_THROUGH_GATES = [
  'Every Convex function is defined with a builder from convex/gates.ts — choosing the builder is how a function declares who may call it.',
  'Import memberMutation, adminQuery, systemMutation, systemAction, publicQuery or publicAction from "./gates" instead of a raw builder.',
  'If none of them fits, that is a new audience and a decision: add the builder to gates.ts (and to this suite) with its argument — never a raw builder in a module.',
].join('\n')

const NO_UNAUTHENTICATED_WRITE = [
  'This backend has NO unauthenticated write, and the absence of a publicMutation in convex/gates.ts is the statement of it.',
  'A function that needs one is a webhook: an httpAction carrying a shared secret, mounted in convex/http.ts and added to PINNED_HTTP_ROUTES in this file with its argument.',
].join('\n')

const SECOND_UNAUTHENTICATED_ENDPOINT = [
  'An unauthenticated endpoint is reachable by everybody, forever, and cannot be walked back once a client depends on it.',
  'This app defines exactly the ones in PINNED_UNAUTHENTICATED. A new one is a security decision with a written argument: add it there with that argument,',
  'and allowlist it wherever a copied project pins its unauthenticated set. If the caller is a signed-in person it is memberMutation; if it is the deployment, systemMutation or systemAction.',
].join('\n')

function backendModule(file: string): SourceFile {
  const found = convexRuntimeModules().find((module) => module.file === file)
  if (found === undefined) {
    throw new Error(`convex/${file} is not among the backend modules — was it moved? This suite reads it by name.`)
  }
  return found
}

/* -------------------------------------------------------------------------- */
/* Pin 3                                                                       */
/* -------------------------------------------------------------------------- */

describe('pin 3 — every function is defined with a builder from gates.ts', () => {
  it('gates.ts is where the raw builders are imported (the scan sees them)', () => {
    const gates = backendModule('gates.ts')
    const imported = moduleReferences(maskComments(gates.src))
      .filter((ref) => ref.specifier === './_generated/server')
      .flatMap((ref) => ref.names.filter((name) => !name.typeOnly).map((name) => name.imported))
    expect(imported).toEqual(expect.arrayContaining(['action', 'internalAction', 'internalMutation', 'mutation', 'query']))
  })

  it('no other module imports a raw builder', () => {
    const modules = convexRuntimeModules()
    expect(modules.map((module) => module.file)).toEqual(
      expect.arrayContaining(['auth.ts', 'crons.ts', 'http.ts', 'otpRedeem.ts', 'registration.ts', 'release.ts', 'signIn.ts']),
    )

    const offenders: string[] = []
    for (const module of modules) {
      if (module.file === 'gates.ts') continue
      const text = maskComments(module.src)
      for (const ref of moduleReferences(text)) {
        const fromGenerated = /(^|\/)_generated\/server(\.js)?$/.test(ref.specifier)
        const fromConvexServer = ref.specifier === 'convex/server'
        if (!fromGenerated && !fromConvexServer) continue
        const where = `convex/${module.file}:${lineOf(module.src, ref.start)}`
        if (fromGenerated && (ref.kind === 'dynamic' || ref.kind === 'side-effect')) {
          offenders.push(`${where} loads ${ref.specifier} (${ref.kind})`)
          continue
        }
        for (const name of ref.names) {
          if (name.typeOnly) continue
          const builders = fromGenerated ? RAW_BUILDERS : GENERIC_BUILDERS
          if (builders.includes(name.imported) || name.imported === '*') {
            offenders.push(`${where} imports ${name.imported} from ${ref.specifier}`)
          }
        }
      }
    }
    expect(offenders, EVERY_FUNCTION_THROUGH_GATES).toEqual([])
  })
})

/* -------------------------------------------------------------------------- */
/* Pin 4                                                                       */
/* -------------------------------------------------------------------------- */

describe('pin 4 — no unauthenticated write', () => {
  it('gates.ts defines no publicMutation', () => {
    expect(maskNonCode(backendModule('gates.ts').src), NO_UNAUTHENTICATED_WRITE).not.toMatch(/\bpublicMutation\b/)
  })

  it('the only builders gates.ts exposes without an audience check are publicAction and publicQuery, and neither writes', () => {
    const structure = maskNonCode(backendModule('gates.ts').src)
    const unguarded: Record<string, string> = {}
    const guarded: string[] = []
    for (const chunk of topLevelChunks(structure)) {
      const text = structure.slice(chunk.start, chunk.end)
      if (!/^export\s+const\b/.test(text)) continue
      // A raw PUBLIC builder named in the definition — not `internalMutation`, not a
      // property access like `ctx.db.query`.
      const raw = /(?<![\w$.])(query|mutation|action|httpAction)(?![\w$])/.exec(text)
      if (raw === null) continue
      if (/\brequire(?:Member|Admin)\s*\(/.test(text)) {
        guarded.push(chunk.name)
        continue
      }
      unguarded[chunk.name] = raw[1]
    }
    // The scan saw the gated builders, or its silence below would mean nothing.
    expect(guarded).toEqual(expect.arrayContaining(['memberMutation', 'adminQuery']))
    expect(unguarded, `${NO_UNAUTHENTICATED_WRITE}\n\n${SECOND_UNAUTHENTICATED_ENDPOINT}`).toEqual(UNGUARDED_BUILDERS)
  })

  it('publicAction and publicQuery define exactly the pinned functions, and are referenced nowhere else', () => {
    const defined: string[] = []
    const strays: string[] = []
    for (const module of convexRuntimeModules()) {
      if (module.file === 'gates.ts') continue
      const refs = moduleReferences(maskComments(module.src))
      const code = withoutModuleReferences(maskNonCode(module.src), refs)
      const definitionSites = new Set<number>()
      for (const def of code.matchAll(/^export const ([\w$]+)\s*=\s*(publicAction|publicQuery)\s*\(/gm)) {
        defined.push(`${module.file}:${def[1]} ← ${def[2]}`)
        definitionSites.add(def.index + def[0].lastIndexOf(def[2]))
      }
      for (const use of code.matchAll(/\b(?:publicAction|publicQuery)\b/g)) {
        if (!definitionSites.has(use.index)) strays.push(`convex/${module.file}:${lineOf(module.src, use.index)}`)
      }
    }
    const pinned = [...PINNED_UNAUTHENTICATED].map(([site, { builder }]) => `${site} ← ${builder}`)
    expect(defined.sort(), SECOND_UNAUTHENTICATED_ENDPOINT).toEqual(pinned.sort())
    // Aliased or passed along, a builder defines functions this list cannot see.
    expect(strays, SECOND_UNAUTHENTICATED_ENDPOINT).toEqual([])
  })

  it('every pinned endpoint carries its argument', () => {
    const thin = [...PINNED_UNAUTHENTICATED].filter(([, { why }]) => why.trim().length < 60).map(([site]) => site)
    expect(thin).toEqual([])
  })

  it('this app mounts no HTTP route of its own — only the library’s', () => {
    const routes: string[] = []
    for (const module of convexRuntimeModules()) {
      const code = maskNonCode(module.src)
      for (const route of code.matchAll(/\.route\s*\(/g)) {
        routes.push(`convex/${module.file}:${lineOf(module.src, route.index)}`)
      }
    }
    expect(routes, NO_UNAUTHENTICATED_WRITE).toEqual(PINNED_HTTP_ROUTES)
    // The library's `.well-known` routes are what `convex/http.ts` mounts — and says it mounts.
    expect(maskNonCode(backendModule('http.ts').src)).toMatch(/\bauth\.addHttpRoutes\s*\(\s*http\s*\)/)
  })

  it('the library’s own functions are exactly the five convexAuth returns', () => {
    const structure = maskNonCode(backendModule('auth.ts').src)
    const destructure = /^export const \{([^}]*)\}\s*=\s*convexAuth\s*\(/m.exec(structure)
    if (destructure === null) {
      throw new Error('convex/auth.ts must export the destructure of convexAuth(…) — the library addresses these by name')
    }
    const names = destructure[1]
      .split(',')
      .map((name) => name.trim())
      .filter((name) => name !== '')
      .sort()
    // `signIn`, `signOut` and `isAuthenticated` are public by the library's design;
    // `store` is internal; `auth` is the HTTP-route helper.
    expect(names).toEqual(['auth', 'isAuthenticated', 'signIn', 'signOut', 'store'])
  })
})
