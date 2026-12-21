// THE SIGN-IN CONTRACT'S STRUCTURAL PINS — assertions about SOURCE, not behaviour.
//
// `docs/specifications/sign-in-identity.md` is the contract; `convex/auth.ts`,
// `convex/otpRedeem.ts`, `convex/signInGate.ts` and `convex/registration.ts` carry it.
// Several of its guarantees are a line of code NOT existing — a second provider, a
// second `users` insert, an index on the code hash — and no amount of running
// functions proves a line does not exist. So they are read off the text:
//
//   pin 1 — the provider list is credentials-only (the highest-value pin here);
//   pin 2 — sign-in never inserts: one `users` insert, no after-hook, a callback
//           that throws;
//   pin 5 — one normaliser, called by the registration write, the request path and
//           the redemption read;
//   pin 6 — no index on the challenge's code hash;
//   pin 7 — `_generated/api.d.ts` lists exactly what codegen would;
//   pin 8 — no `noValidate` in the browser code;
//   pin 9 — the browser loads no server code;
//   pin 10 — the sign-in request path reads nothing about the address: the
//            caller's IP read at the entry point and nowhere else, one per-IP
//            guard that touches only its own table, then two calls;
//   pin 11 — every scheduled function takes ids and numbers only, so no address
//            reaches `_scheduled_functions`;
//   and the retention crons exist.
//
// Pins 10 and 11 are ALLOWLISTS — what the code may do, not what it may not — and
// each carries a case showing it fails on the shape it exists to refuse.
//
// Pins 3 and 4 — the gate vocabulary — are `convex/gates.test.ts`. The behaviour
// these pins protect is exercised by the `convex-test` suites beside this one.
//
// EVERY FAILURE MESSAGE NAMES WHAT ELSE HAS TO CHANGE, because the person reading a
// failing ratchet is the copier who just tripped it.
//
// NO EDGE-RUNTIME DIRECTIVE, unlike the `convex-test` suites: this suite reads files
// with `node:fs` and wants the `node` default. (Vitest honours that directive ANYWHERE
// in a test file's text, so this comment does not spell it out.)

import { describe, expect, it } from 'vitest'
import {
  CONVEX_DIR,
  codegenImportPath,
  codegenModuleIdentifier,
  codegenModulePaths,
  convexModuleTarget,
  convexRuntimeModules,
  enclosedSpan,
  lineOf,
  maskCanary,
  maskComments,
  maskNonCode,
  moduleReferences,
  readSource,
  srcModules,
  topLevelChunks,
  topLevelEntries,
  type SourceFile,
} from './test.sourceScan'

function backendModule(file: string): SourceFile {
  const found = convexRuntimeModules().find((module) => module.file === file)
  if (found === undefined) {
    throw new Error(`convex/${file} is not among the backend modules — was it moved? The pins that read it must follow it.`)
  }
  return found
}

function browserModule(file: string): SourceFile {
  const found = srcModules().find((module) => module.file === file)
  if (found === undefined) {
    throw new Error(`src/${file} is not among the browser modules — was it moved? The pins that read it must follow it.`)
  }
  return found
}

/** The text of the named top-level declaration in a masked source. */
function declaration(masked: string, name: string): string {
  const chunk = topLevelChunks(masked).find((candidate) => candidate.name === name)
  if (chunk === undefined) throw new Error(`no top-level declaration named ${name}`)
  return masked.slice(chunk.start, chunk.end)
}

/** The named top-level declaration of a source, three ways: as written, with
 *  comments masked, and with comments and literals masked. The masks keep length,
 *  so one span serves all three. */
function declarationViews(src: string, name: string): { raw: string; text: string; code: string } {
  const code = maskNonCode(src)
  const chunk = topLevelChunks(code).find((candidate) => candidate.name === name)
  if (chunk === undefined) throw new Error(`no top-level declaration named ${name}`)
  return {
    raw: src.slice(chunk.start, chunk.end),
    text: maskComments(src).slice(chunk.start, chunk.end),
    code: code.slice(chunk.start, chunk.end),
  }
}

/* -------------------------------------------------------------------------- */
/* The scans read what they are about                                          */
/* -------------------------------------------------------------------------- */

describe('the scans are not vacuous', () => {
  it('finds the backend and the browser code', () => {
    expect(
      convexRuntimeModules().map((module) => module.file),
      `no backend modules found under ${CONVEX_DIR} — is the suite running from the repository root?`,
    ).toEqual(
      expect.arrayContaining([
        'auth.ts',
        'authGate.ts',
        'crons.ts',
        'gates.ts',
        'memberRemoval.ts',
        'otpRedeem.ts',
        'registration.ts',
        'schema.ts',
        'requestIp.ts',
        'signIn.ts',
        'signInChallengeCore.ts',
        'signInGate.ts',
        'signInIpGuard.ts',
      ]),
    )
    expect(srcModules().map((module) => module.file)).toEqual(
      expect.arrayContaining(['auth/passkeys.ts', 'components/AppVersionFooter.tsx', 'routes/login.tsx']),
    )
  })

  it('the masks keep every top-level export, and the length, of every scanned file', () => {
    // A masker defect does not make a pin fail; it makes it stop covering. This
    // counts a structure that exists only in code and demands it survive.
    for (const masker of [maskComments, maskNonCode]) {
      const backend = maskCanary(convexRuntimeModules(), masker)
      expect(backend.files).toBeGreaterThanOrEqual(10)
      expect(backend.markers).toBeGreaterThanOrEqual(60)
      expect(backend.eaten).toEqual([])
      expect(backend.resized).toEqual([])

      const browser = maskCanary(srcModules(), masker)
      expect(browser.files).toBeGreaterThanOrEqual(10)
      expect(browser.markers).toBeGreaterThanOrEqual(15)
      expect(browser.eaten).toEqual([])
      expect(browser.resized).toEqual([])
    }
  })

  it('the masks survive the shapes that break a two-regex stripper', () => {
    // The canary guards today's files; these guard shapes that are not in them yet.
    const cases: Array<{ src: string; keeps: string; drops: string }> = [
      // A `/*` inside a line comment must not open a block comment.
      { src: 'const a = 1 // globs like convex/*.ts\nexport const b = 2\n/* x */\n', keeps: 'export const b = 2', drops: 'globs' },
      // A `//` inside a string is not a comment.
      { src: "const u = 'https://x' // gone\nexport const c = 3\n", keeps: 'export const c = 3', drops: 'gone' },
      // A quote inside a regex literal does not open a string.
      { src: 'const R = /[:"]/\n// noValidate\nexport const d = 4\n', keeps: 'export const d = 4', drops: 'noValidate' },
      // Division is not a regex literal.
      { src: 'const x = a / b // "quoted\nexport const e = 5\n', keeps: 'export const e = 5', drops: 'quoted' },
      // An apostrophe in JSX text costs at most its own line.
      { src: "const j = <p>Don't</p>\n// noValidate\nexport const f = 6\n", keeps: 'export const f = 6', drops: 'noValidate' },
    ]
    for (const { src, keeps, drops } of cases) {
      const masked = maskComments(src)
      expect(masked).toContain(keeps)
      expect(masked).not.toContain(drops)
      expect(masked).toHaveLength(src.length)
      expect(masked.split('\n')).toHaveLength(src.split('\n').length)
    }
    expect(maskComments("insert('users')")).toContain("'users'")
    expect(maskNonCode("insert('users')")).not.toContain('users')
  })
})

/* -------------------------------------------------------------------------- */
/* Pin 1                                                                       */
/* -------------------------------------------------------------------------- */

const PROVIDER_LIST_BROKEN = [
  'convex/auth.ts must register exactly two providers — `OtpRedeem`, the `otp-redeem` ConvexCredentials in convex/otpRedeem.ts, and `PasskeyCredentials`, the `passkey` ConvexCredentials in convex/passkeys/provider.ts — and no module may import another.',
  'Four properties of this backend rest on that one fact, and registering ResendOTP, or any e-mail, phone or OAuth provider, flips all four in the same line:',
  '  1. authVerificationCodes and authVerifiers get writers — convex/crons.ts must then prune them and convex/memberRemoval.ts must walk them;',
  "  2. the library's bare-`?code=` route (auth:signIn with params.code and no provider) stops being inert;",
  "  3. createOrUpdateUser in convex/auth.ts starts running — its unconditional throw must become the spec's closed set (ticket, .take(2), exactly one row or throw);",
  "  4. auth:signIn becomes a second code-request front door that inserts `users` + `authAccounts` BEFORE the send — so the spec's ticket becomes MANDATORY, in the same change.",
  'Set signIn.maxFailedAttempsPerHour in convex/auth.ts in that change too. Read docs/specifications/sign-in-identity.md and the header of convex/auth.ts first.',
].join('\n')

describe('pin 1 — the provider list is credentials-only', () => {
  it('convex/auth.ts registers exactly two providers, the otp-redeem and the passkey ConvexCredentials', () => {
    const auth = backendModule('auth.ts')
    const structure = maskNonCode(auth.src)
    const text = maskComments(auth.src)

    const lists = [...structure.matchAll(/\bproviders\s*:\s*\[/g)]
    expect(lists, PROVIDER_LIST_BROKEN).toHaveLength(1)
    const span = enclosedSpan(structure, lists[0].index, '[', ']')
    if (span === null) throw new Error(PROVIDER_LIST_BROKEN)
    expect(topLevelEntries(text, structure, span.start, span.end), PROVIDER_LIST_BROKEN).toEqual(['OtpRedeem', 'PasskeyCredentials'])

    // The entry is the redemption module's provider, not a local of the same name.
    const imported = moduleReferences(text).some(
      (ref) =>
        ref.specifier === './otpRedeem' &&
        ref.names.some((name) => name.imported === 'OtpRedeem' && name.local === 'OtpRedeem' && !name.typeOnly),
    )
    expect(imported, PROVIDER_LIST_BROKEN).toBe(true)

    // …and that provider is a ConvexCredentials with the id the form signs in with.
    const provider = declaration(maskNonCode(backendModule('otpRedeem.ts').src), 'OtpRedeem')
    expect(provider, PROVIDER_LIST_BROKEN).toMatch(/^export const OtpRedeem\b[^=]*=\s*ConvexCredentials\s*(?:<[^>]*>)?\s*\(/)
    expect(provider, PROVIDER_LIST_BROKEN).toMatch(/\bid\s*:\s*OTP_REDEEM_PROVIDER_ID\b/)

  })

  it('convexAuth is called once, in auth.ts', () => {
    const calls = convexRuntimeModules().flatMap((module) =>
      [...maskNonCode(module.src).matchAll(/\bconvexAuth\s*\(/g)].map(() => module.file),
    )
    expect(calls, PROVIDER_LIST_BROKEN).toEqual(['auth.ts'])
  })

  it('no module imports an e-mail, phone, OAuth or password provider', () => {
    const offenders: string[] = []
    for (const module of convexRuntimeModules()) {
      for (const ref of moduleReferences(maskComments(module.src))) {
        const authjsProvider = /^@auth\/core\/providers(?:\/|$)/.test(ref.specifier)
        const otherLibraryProvider =
          /^@convex-dev\/auth\/providers\//.test(ref.specifier) &&
          ref.specifier !== '@convex-dev/auth/providers/ConvexCredentials'
        if (authjsProvider || otherLibraryProvider) {
          offenders.push(`convex/${module.file}:${lineOf(module.src, ref.start)} imports ${ref.specifier}`)
        }
      }
    }
    expect(offenders, PROVIDER_LIST_BROKEN).toEqual([])
  })

  it('nothing calls createAccount or signInViaProvider', () => {
    // `createAccount` is the one call that runs `createOrUpdateUser` on a credentials
    // path (`dist/server/types.d.ts:143-144`), and it inserts `users`;
    // `signInViaProvider` re-enters sign-in through ANOTHER provider — an e-mail one
    // included. Either reopens what the provider list closes.
    const offenders = convexRuntimeModules().flatMap((module) =>
      [...maskNonCode(module.src).matchAll(/\b(createAccount|signInViaProvider)\b/g)].map(
        (use) => `convex/${module.file}:${lineOf(module.src, use.index)} names ${use[1]}`,
      ),
    )
    expect(offenders, PROVIDER_LIST_BROKEN).toEqual([])
  })
})

/* -------------------------------------------------------------------------- */
/* Pin 2                                                                       */
/* -------------------------------------------------------------------------- */

const USERS_WRITTEN_ELSEWHERE = [
  'A `users` row is created by registration and nowhere else: convex/registration.ts → registerMemberRow, reached through the registerMember systemMutation.',
  'Sign-in FINDS a row; it never creates one — that is the whole of docs/specifications/sign-in-identity.md.',
  'A second insert is a second answer to "who may become a person of this app". If something needs a `users` row, it calls registerMemberRow, in convex/registration.ts.',
].join('\n')

const AFTER_HOOK = [
  '`afterUserCreatedOrUpdated` and `createOrUpdateUser` are mutually exclusive: the library calls the after-hook only when the callback is ABSENT.',
  "An after-hook here means the callback is gone, and with it the throw that keeps the library's own account-linking default unreachable.",
  'A project that needs after-hook stamping has to close that default another way — see convex/auth.ts.',
].join('\n')

const CALLBACK_MUST_THROW = [
  '`callbacks.createOrUpdateUser` in convex/auth.ts must be defined, and its body must be a single unconditional throw.',
  "Defined, because its presence is what keeps the library's defaultCreateOrUpdateUser — which links a sign-in to an existing row by e-mail address — out of reach.",
  'A throw, because on this provider list it never runs; if it ever does, a provider was added and the spec\'s closed set (ticket, .take(2), exactly one row or throw) replaces it, in the same change.',
].join('\n')

describe('pin 2 — sign-in never inserts into users', () => {
  it('the one `users` insert is registerMemberRow, in registration.ts', () => {
    const found: string[] = []
    for (const module of convexRuntimeModules()) {
      const text = maskComments(module.src)
      for (const chunk of topLevelChunks(text)) {
        if (/\.insert\(\s*(['"`])users\1/.test(text.slice(chunk.start, chunk.end))) {
          found.push(`${module.file}:${chunk.name}`)
        }
      }
    }
    expect(found, USERS_WRITTEN_ELSEWHERE).toEqual(['registration.ts:registerMemberRow'])
  })

  it('no module names afterUserCreatedOrUpdated', () => {
    const offenders = convexRuntimeModules()
      .filter((module) => /\bafterUserCreatedOrUpdated\b/.test(maskComments(module.src)))
      .map((module) => `convex/${module.file}`)
    expect(offenders, AFTER_HOOK).toEqual([])
  })

  it('createOrUpdateUser is defined in auth.ts, and its body throws unconditionally', () => {
    const auth = backendModule('auth.ts')
    const structure = maskNonCode(auth.src)
    const text = maskComments(auth.src)

    const definitions = [...structure.matchAll(/\bcreateOrUpdateUser\s*\(/g)]
    expect(definitions, CALLBACK_MUST_THROW).toHaveLength(1)
    const params = enclosedSpan(structure, definitions[0].index, '(', ')')
    if (params === null) throw new Error(CALLBACK_MUST_THROW)
    const body = enclosedSpan(structure, params.end, '{', '}')
    if (body === null) throw new Error(CALLBACK_MUST_THROW)
    // The first statement is a `throw`, so nothing after it can run: that is
    // "unconditionally", and it is the whole assertion.
    expect(text.slice(body.start, body.end).trim(), CALLBACK_MUST_THROW).toMatch(/^throw\s/)
  })
})

/* -------------------------------------------------------------------------- */
/* Pin 5                                                                       */
/* -------------------------------------------------------------------------- */

const ONE_NORMALISER = [
  'There is exactly one address normaliser, `normalizeEmail` in convex/authGate.ts, and every path that turns a typed address into a key calls it.',
  'The SHARING is the security property: a registration that stored another form admits nobody, and a lookup that normalised differently',
  'hands an attacker a fresh failed-attempt counter per casing variant while every variant reaches the same inbox.',
  'Import it from "./authGate" (the browser: "../../convex/authGate"); never re-implement it, inline or named.',
].join('\n')

/** Every module on the sign-in path — none of them may lowercase an address itself. */
const SIGN_IN_PATH = ['registration.ts', 'otpRedeem.ts', 'signIn.ts', 'signInGate.ts', 'memberRemoval.ts']

function importsNormaliser(module: SourceFile): boolean {
  return moduleReferences(maskComments(module.src)).some(
    (ref) =>
      ref.specifier === './authGate' &&
      ref.names.some((name) => name.imported === 'normalizeEmail' && !name.typeOnly),
  )
}

/** `first` is called before `then` inside the declaration — the key is normalised
 *  before it is used. */
function callsBefore(text: string, first: string, then: RegExp): boolean {
  const call = text.search(new RegExp(`\\b${first}\\s*\\(`))
  const use = text.search(then)
  return call !== -1 && use !== -1 && call < use
}

describe('pin 5 — one normaliser', () => {
  it('normalizeEmail is defined once, in convex/authGate.ts', () => {
    const definitions = [
      ...convexRuntimeModules().map((module) => ({ where: `convex/${module.file}`, module })),
      ...srcModules().map((module) => ({ where: `src/${module.file}`, module })),
    ]
      .filter(({ module }) =>
        /\bfunction\s+normalizeEmail\b|\b(?:const|let|var)\s+normalizeEmail\b/.test(maskNonCode(module.src)),
      )
      .map(({ where }) => where)
    expect(definitions, ONE_NORMALISER).toEqual(['convex/authGate.ts'])
  })

  it('no module on the sign-in path lowercases anything itself', () => {
    const modules = [...SIGN_IN_PATH.map(backendModule), browserModule('routes/login.tsx')]
    const offenders = modules
      .filter((module) => /\.to(?:Locale)?LowerCase\s*\(/.test(maskNonCode(module.src)))
      .map((module) => module.file)
    expect(offenders, ONE_NORMALISER).toEqual([])
  })

  it('the registration write normalises through it before the insert', () => {
    const registration = backendModule('registration.ts')
    expect(importsNormaliser(registration), ONE_NORMALISER).toBe(true)
    const code = maskNonCode(registration.src)
    expect(declaration(code, 'registrationEmail'), ONE_NORMALISER).toMatch(/\bnormalizeEmail\s*\(/)
    expect(callsBefore(declaration(code, 'registerMemberRow'), 'registrationEmail', /\.insert\s*\(/), ONE_NORMALISER).toBe(true)
  })

  it('the redemption read normalises through it before the lookup', () => {
    const redemption = backendModule('otpRedeem.ts')
    expect(importsNormaliser(redemption), ONE_NORMALISER).toBe(true)
    const provider = declaration(maskNonCode(redemption.src), 'OtpRedeem')
    expect(callsBefore(provider, 'normalizeEmail', /\bconsumeSignInChallenge\b/), ONE_NORMALISER).toBe(true)
  })

  it('the request path normalises through it before it enqueues, and the enqueue before it stores', () => {
    const request = backendModule('signIn.ts')
    expect(importsNormaliser(request), ONE_NORMALISER).toBe(true)
    const code = maskNonCode(request.src)
    expect(
      callsBefore(declaration(code, 'requestSignInCode'), 'normalizeEmail', /\benqueueSignInRequest\b/),
      ONE_NORMALISER,
    ).toBe(true)
    expect(callsBefore(declaration(code, 'enqueueSignInRequest'), 'normalizeEmail', /\.insert\s*\(/), ONE_NORMALISER).toBe(
      true,
    )
  })
})

/* -------------------------------------------------------------------------- */
/* Pin 6                                                                       */
/* -------------------------------------------------------------------------- */

const NO_CODE_HASH_INDEX = [
  'signInChallenges is indexed on the normalised address (and on the expiry, for the prune) and NEVER on codeHash.',
  'An index on the hash is a lookup key for a bare code: a caller who sends only ?code=NNNNNNNN could walk the keyspace against every live challenge at once.',
  'Without one, the hash is compared inside a row that can only be found by naming the address — the property is structural. See the table in convex/schema.ts.',
].join('\n')

describe('pin 6 — no index on the challenge code hash', () => {
  it('schema.ts indexes signInChallenges by address and expiry, never by codeHash', () => {
    const schema = backendModule('schema.ts')
    const structure = maskNonCode(schema.src)
    const text = maskComments(schema.src)

    const call = /\bdefineSchema\s*\(/.exec(structure)
    if (call === null) throw new Error('convex/schema.ts has no defineSchema( call')
    const tables = enclosedSpan(structure, call.index, '{', '}')
    if (tables === null) throw new Error('convex/schema.ts: defineSchema is not given an object')
    const entries = topLevelEntries(text, structure, tables.start, tables.end)
    const challenges = entries.filter((entry) => /^signInChallenges\s*:/.test(entry))
    expect(challenges).toHaveLength(1)

    const indexArguments = [...challenges[0].matchAll(/\.(?:index|searchIndex|vectorIndex)\s*\(([^)]*)\)/g)].map((m) => m[1])
    // The scan found the table's indexes, or the next assertion would be empty.
    expect(indexArguments.some((args) => /['"`]email['"`]/.test(args))).toBe(true)
    expect(indexArguments.filter((args) => /codeHash/.test(args)), NO_CODE_HASH_INDEX).toEqual([])

    // And nowhere else in the schema: the field is the column's one mention in code.
    expect((text.match(/\bcodeHash\b/g) ?? []).length, NO_CODE_HASH_INDEX).toBe(1)
  })
})

/* -------------------------------------------------------------------------- */
/* Pin 7                                                                       */
/* -------------------------------------------------------------------------- */

const API_DTS_DRIFT = [
  "convex/_generated/api.d.ts is maintained by hand in this repo — `convex codegen` needs a deployment — and it no longer lists what codegen would write.",
  'A module missing here is missing from `api` / `internal` for every caller; one listed that codegen would skip (a test, a two-dot support module, schema.ts) is typed but never deployed.',
  'Codegen lists every module under convex/ except _generated/, schema.ts and any basename with more than one dot, sorted: one `import type * as <id> from "../<path>.js";` line',
  'and one `<path>: typeof <id>;` key each. Edit it to match, or run `pnpm exec convex codegen` in a copy with a deployment — it rewrites this file identically.',
].join('\n')

describe('pin 7 — _generated/api.d.ts lists exactly the modules codegen would', () => {
  it('its imports and its fullApi keys match codegen, in codegen’s order', () => {
    const expected = codegenModulePaths()
    expect(expected).toEqual(expect.arrayContaining(['auth.ts', 'gates.ts', 'signIn.ts']))

    const api = readSource(CONVEX_DIR, '_generated/api.d.ts').src
    const imports = [...api.matchAll(/^import type \* as ([\w$]+) from "\.\.\/([^"]+)\.js";\s*$/gm)].map(
      (m) => `${m[1]} <- ${m[2]}`,
    )
    const block = /declare const fullApi: ApiFromModules<\{([\s\S]*?)\}>;/.exec(api)
    if (block === null) throw new Error(`${API_DTS_DRIFT}\n\n(no \`declare const fullApi: ApiFromModules<{ … }>;\` block found)`)
    const keys = [...block[1].matchAll(/^\s*(?:"([^"]+)"|([\w$]+))\s*:\s*typeof\s+([\w$]+)\s*[;,]?\s*$/gm)].map(
      (m) => `${m[1] === undefined ? m[2] : m[1]}: ${m[3]}`,
    )

    expect(imports, API_DTS_DRIFT).toEqual(
      expected.map((path) => `${codegenModuleIdentifier(path)} <- ${codegenImportPath(path)}`),
    )
    expect(keys, API_DTS_DRIFT).toEqual(
      expected.map((path) => `${codegenImportPath(path)}: ${codegenModuleIdentifier(path)}`),
    )
  })
})

/* -------------------------------------------------------------------------- */
/* Pin 8                                                                       */
/* -------------------------------------------------------------------------- */

const NO_VALIDATE = [
  '`noValidate` makes `type="email"` inert: a pasted `mailto:` link or URL reaches the request endpoint as an address, and the person waits for a code that never comes.',
  'Every project this scaffold was copied into shipped it. Keep native validation, and run authGate.isValidEmail before calling requestSignInCode —',
  'see src/routes/login.tsx — the kit’s SignInForm keeps native validation, and onRequestCode runs authGate.isValidEmail before it calls the server.',
].join('\n')

describe('pin 8 — the browser keeps native form validation', () => {
  it('no noValidate anywhere under src/', () => {
    const offenders = srcModules().flatMap((module) =>
      [...maskComments(module.src).matchAll(/\bnovalidate\b/gi)].map(
        (use) => `src/${module.file}:${lineOf(module.src, use.index)}`,
      ),
    )
    expect(offenders, NO_VALIDATE).toEqual([])
  })
})

/* -------------------------------------------------------------------------- */
/* Pin 9                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * The backend modules the browser may load, and why each is safe to. Each defines
 * no Convex function — the two hand-written ones import nothing at all, so they
 * cannot — and each is pinned to stay that way below.
 */
const BROWSER_SAFE = new Map<string, string>([
  ['_generated/api', 'function references only — `anyApi` — with no function bodies behind them'],
  ['authGate', 'the one normaliser and the shape check the form validates with — pure string functions'],
  ['signInChallengeCore', 'the provider id and the code length the form signs in with — pure, no ctx'],
])

const SERVER_CODE_IN_BROWSER = [
  'A value import from convex/ ships that module to the browser. A module that defines a Convex function is evaluated there (Convex refuses it with assertNotBrowser)',
  "and puts the handler's code in the login chunk. The browser may value-import only the function-free modules in BROWSER_SAFE in this file.",
  'For a type, use `import type { … }` — under verbatimModuleSyntax `import { type X }` still loads the module. To share a constant, move it into a function-free module.',
].join('\n')

describe('pin 9 — the browser loads no server code', () => {
  it('src/ value-imports only the function-free backend modules', () => {
    const seen = new Set<string>()
    const offenders: string[] = []
    for (const module of srcModules()) {
      for (const ref of moduleReferences(maskComments(module.src))) {
        const target = convexModuleTarget(module.path, ref.specifier)
        if (target === null) continue
        if (ref.typeOnly) continue
        seen.add(target)
        if (!BROWSER_SAFE.has(target)) {
          offenders.push(`src/${module.file}:${lineOf(module.src, ref.start)} loads convex/${target}`)
        }
      }
    }
    // The form's three imports were seen, or the scan read nothing.
    expect([...seen].sort()).toEqual(expect.arrayContaining(['_generated/api', 'authGate', 'signInChallengeCore']))
    expect(offenders, SERVER_CODE_IN_BROWSER).toEqual([])
  })

  it('each browser-safe module stays function-free', () => {
    for (const file of ['authGate.ts', 'signInChallengeCore.ts']) {
      const references = moduleReferences(maskComments(backendModule(file).src)).map((ref) => ref.specifier)
      expect(
        references,
        `convex/${file} is loaded by the browser, so it imports nothing — an import is how a Convex function, or the server code under one, would arrive in the login chunk.\n${SERVER_CODE_IN_BROWSER}`,
      ).toEqual([])
    }
    const api = readSource(CONVEX_DIR, '_generated/api.js').src
    expect(moduleReferences(maskComments(api)).map((ref) => ref.specifier), SERVER_CODE_IN_BROWSER).toEqual(['convex/server'])
  })
})

/* -------------------------------------------------------------------------- */
/* Pin 10                                                                      */
/* -------------------------------------------------------------------------- */

const REQUEST_PATH_READS = [
  'The sign-in request path reads NOTHING about the address — that is what makes it constant-time by construction rather than by measurement:',
  '  requestSignInCode: read the caller IP (requestIp(ctx)), coerce and normalise its argument, ONE ctx.runMutation(internal.signIn.enqueueSignInRequest, …), return null; its catch logs a line with no address and makes no call.',
  '  enqueueSignInRequest: FIRST `if (!(await admitRequestFromIp(ctx, ip))) return null` — the per-IP ceiling, the one decision allowed, handed the IP and never the address —',
  "  then ONE ctx.db.insert('signInRequests', …) and ONE ctx.scheduler.runAfter(0, internal.signIn.processSignInRequest, { requestId }), no other branch, return null.",
  'A read of any kind — a query, a get, a runQuery, db.system, a helper handed ctx, a second write — gives a caller a branch to time, or an upsert whose cost says the address was asked for recently.',
  'Whatever the decision needs to know it reads in processSignInRequest, behind the scheduler, where nobody is timing it. See the header of convex/signIn.ts.',
].join('\n')

const IP_GUARD_SCOPE = [
  'The per-IP ceiling is allowed on the request path ONLY because it reads nothing keyed on an address: its one table is signInIpCounters, found by the caller IP key.',
  'admitRequestFromIp takes (ctx, ip, now) and nothing else; it may query, insert into and patch signInIpCounters, and touch no other table; signInIpGuard.ts imports only types and signInGate constants.',
  'A read of the registry, the attempt record or the request queue there is a timing oracle on the address, moved in front of the reply. See the header of convex/signInIpGuard.ts.',
].join('\n')

const IP_READ_AT_ENTRY_ONLY = [
  'The caller IP is read by convex/requestIp.ts alone, and requestIp is called by the public entry points alone — requestSignInCode, and the passkey sign-in\'s begin and provider, which have no code request to ride.',
  'A function reached through runMutation inherits its parent request metadata and a scheduled one has none, so a read below the entry point is right only by accident. Pass the IP down as an argument.',
].join('\n')

/** Every `ctx` token with up to two member accesses (`ctx`, `ctx.runMutation`,
 *  `ctx.db.insert`) — so a bare `ctx` handed to a helper or destructured shows as
 *  one more `ctx`, and `ctx.db.system` or `ctx.db.query` as what it is. */
function ctxUses(code: string): string[] {
  return [...code.matchAll(/\bctx\b(?:\s*\.\s*[\w$]+){0,2}/g)].map((use) => use[0].replace(/\s+/g, ''))
}

/** Every name called — `normalizeEmail(`, `.insert(`, and `catch (`, `if (` too. */
function callNames(code: string): string[] {
  return [...new Set([...code.matchAll(/([\w$]+)\s*\(/g)].map((call) => call[1]))].sort()
}

/** What every `return` in the code returns. */
function returned(code: string): string[] {
  return [...code.matchAll(/\breturn\b\s*([^\s;}]*)/g)].map((value) => value[1])
}

const ACTION_CTX_USES = ['ctx', 'ctx', 'ctx.runMutation']
const ACTION_CALLS = ['String', 'any', 'async', 'catch', 'error', 'normalizeEmail', 'null', 'optional', 'publicAction', 'requestIp', 'runMutation']
/** Every name the action's `catch` may mention: the error and how it is logged. No address, no `ctx`. */
const ACTION_CATCH_NAMES = ['ConvexError', 'Error', 'String', 'console', 'data', 'err', 'error', 'instanceof', 'message', 'reason', 'undefined']

/** Past the guard: the same allowlist as a path with no guard at all. */
const ENQUEUE_CTX_USES = ['ctx', 'ctx.db.insert', 'ctx.scheduler.runAfter']
const ENQUEUE_CALLS = ['async', 'insert', 'normalizeEmail', 'null', 'runAfter', 'signInRequestEmail', 'string', 'systemMutation', 'union']

/** The handler's opening, then the one guard statement it may hold, as its FIRST statement. */
const ENQUEUE_GUARD =
  /\bhandler\s*:\s*async\s*\(\s*ctx\s*,[^)]*\)\s*(?::\s*Promise\s*<\s*null\s*>\s*)?=>\s*\{\s*(if\s*\(\s*!\s*\(\s*await\s+admitRequestFromIp\s*\(\s*ctx\s*,\s*ip\s*\)\s*\)\s*\)\s*return\s+null\b)/

/** What is wrong with `requestSignInCode` in this source — empty when it is the one call it must be. */
function requestActionViolations(src: string): string[] {
  const { code } = declarationViews(src, 'requestSignInCode')
  const out: string[] = []
  if (!/\bhandler\s*:\s*async\s*\(\s*ctx\s*,/.test(code)) out.push('its handler does not call its context `ctx`, so its uses cannot be read')
  const uses = ctxUses(code)
  if (uses.join() !== ACTION_CTX_USES.join()) out.push(`uses ctx as [${uses.join(', ')}] — allowed: exactly [${ACTION_CTX_USES.join(', ')}]`)
  if (!/\bctx\.runMutation\(\s*internal\.signIn\.enqueueSignInRequest\s*,/.test(code)) {
    out.push('its one runMutation is not internal.signIn.enqueueSignInRequest')
  }
  const strayCalls = callNames(code).filter((name) => !ACTION_CALLS.includes(name))
  if (strayCalls.length > 0) out.push(`calls ${strayCalls.join(', ')} — allowed: ${ACTION_CALLS.join(', ')}`)

  const caught = code.search(/\bcatch\s*\(\s*err\s*\)/)
  const body = caught === -1 ? null : enclosedSpan(code, caught, '{', '}')
  if (body === null) {
    out.push('has no `catch (err) { … }` — a throw must never escape the handler')
  } else {
    const names = [...code.slice(body.start, body.end).matchAll(/[A-Za-z_$][\w$]*/g)].map((name) => name[0])
    const stray = [...new Set(names.filter((name) => !ACTION_CATCH_NAMES.includes(name)))]
    if (stray.length > 0) out.push(`its catch mentions ${stray.join(', ')} — it may log the error and nothing else`)
  }

  if (!/\breturns\s*:\s*v\.null\(\s*\)/.test(code)) out.push('does not declare `returns: v.null()`')
  const values = returned(code)
  if (values.length === 0 || values.some((value) => value !== 'null')) out.push(`returns [${values.join(', ')}] — every return is \`return null\``)
  return out
}

/** What is wrong with `enqueueSignInRequest` in this source — empty when it is the guard, one insert and one schedule. */
function enqueueViolations(src: string): string[] {
  const views = declarationViews(src, 'enqueueSignInRequest')
  const out: string[] = []
  // The guard, first and once; then it is blanked, and the rest is held to the
  // allowlist a path with no decision at all would be.
  const guard = ENQUEUE_GUARD.exec(views.code)
  const guardCalls = [...views.code.matchAll(/\badmitRequestFromIp\b/g)].length
  if (guard === null) out.push('does not open with `if (!(await admitRequestFromIp(ctx, ip))) return null` — the per-IP ceiling must run first, before the row and the job exist')
  if (guardCalls !== 1) out.push(`mentions admitRequestFromIp ${guardCalls} times — exactly one guard`)
  const blank = (view: string): string => {
    if (guard === null) return view
    const start = guard.index + guard[0].length - guard[1].length
    return view.slice(0, start) + ' '.repeat(guard[1].length) + view.slice(start + guard[1].length)
  }
  const text = blank(views.text)
  const code = blank(views.code)
  if (!/\bhandler\s*:\s*async\s*\(\s*ctx\s*,/.test(code)) out.push('its handler does not call its context `ctx`, so its uses cannot be read')
  const uses = ctxUses(code)
  if (uses.join() !== ENQUEUE_CTX_USES.join()) out.push(`uses ctx as [${uses.join(', ')}] — allowed: exactly [${ENQUEUE_CTX_USES.join(', ')}]`)
  const strayCalls = callNames(code).filter((name) => !ENQUEUE_CALLS.includes(name))
  if (strayCalls.length > 0) out.push(`calls ${strayCalls.join(', ')} — allowed: ${ENQUEUE_CALLS.join(', ')}`)
  // The same work for every input: nothing to branch on, and nothing that branches.
  const branch = /\b(?:if|else|switch|case|for|while|do|try|catch)\b|\?|&&|\|\|/.exec(code)
  if (branch !== null) out.push(`branches (\`${branch[0]}\`) — its work must not depend on its input`)
  if (!/\bctx\.db\.insert\(\s*(['"`])signInRequests\1\s*,/.test(text)) out.push("its insert is not into 'signInRequests'")
  if (!/\bctx\.scheduler\.runAfter\(\s*0\s*,\s*internal\.signIn\.processSignInRequest\s*,\s*\{\s*requestId\s*\}\s*\)/.test(code)) {
    out.push('its schedule is not runAfter(0, internal.signIn.processSignInRequest, { requestId })')
  }
  if (!/\breturns\s*:\s*v\.null\(\s*\)/.test(code)) out.push('does not declare `returns: v.null()` — the request id must not leave it')
  const values = returned(code)
  if (values.length === 0 || values.some((value) => value !== 'null')) out.push(`returns [${values.join(', ')}] — every return is \`return null\``)
  return out
}

describe('pin 10 — the sign-in request path reads nothing about the address', () => {
  it('requestSignInCode reads the caller IP, makes one call, to the enqueue, and returns null on every path', () => {
    expect(requestActionViolations(backendModule('signIn.ts').src), REQUEST_PATH_READS).toEqual([])
  })

  it('enqueueSignInRequest opens with the per-IP guard, then is one insert and one schedule, and returns null', () => {
    expect(enqueueViolations(backendModule('signIn.ts').src), REQUEST_PATH_READS).toEqual([])
  })

  it('fails on a write added to the action’s catch', () => {
    // The shape this pin exists to refuse: an attempt row filed from the catch, which
    // is a read-then-write keyed on the address, on the path a caller times.
    const { raw } = declarationViews(backendModule('signIn.ts').src, 'requestSignInCode')
    const restored = raw.replace(
      /\}\s*catch\s*\(\s*err\s*\)\s*\{/,
      (opening) =>
        `${opening}\n      try {\n        await ctx.runMutation(internal.signIn.recordAttempt, { email, outcome: 'send-failed' })\n      } catch {}\n`,
    )
    expect(restored).not.toBe(raw)
    expect(requestActionViolations(restored)).toEqual([
      expect.stringMatching(/^uses ctx as \[ctx, ctx, ctx\.runMutation, ctx\.runMutation\]/),
      expect.stringMatching(/^its catch mentions .*\bemail\b/),
    ])
  })

  it('fails on a read in the enqueue, however it is reached', () => {
    const { raw } = declarationViews(backendModule('signIn.ts').src, 'enqueueSignInRequest')
    for (const read of [
      "await ctx.db.query('signInRequests').first()",
      'await ctx.db.system.get(requestId)',
      'await ctx.runQuery(internal.signIn.anything, {})',
      'await lookUp(ctx)',
    ]) {
      // Before the LAST `return null` — past the guard, where the path must read nothing.
      const at = raw.lastIndexOf('return null')
      const withRead = `${raw.slice(0, at)}${read}\n    ${raw.slice(at)}`
      expect(withRead).not.toBe(raw)
      expect(enqueueViolations(withRead), read).not.toEqual([])
    }
  })

  it('fails on a guard that is moved, handed the address, doubled or removed', () => {
    const { raw } = declarationViews(backendModule('signIn.ts').src, 'enqueueSignInRequest')
    const GUARD = 'if (!(await admitRequestFromIp(ctx, ip))) return null'
    expect(raw).toContain(GUARD)
    const unguarded = raw.replace(GUARD, '')
    const at = unguarded.lastIndexOf('return null')
    for (const [shape, variant] of [
      // Behind the insert: the row and the job already exist when it refuses.
      ['moved after the insert', `${unguarded.slice(0, at)}${GUARD}\n    ${unguarded.slice(at)}`],
      ['handed the address', raw.replace(GUARD, 'if (!(await admitRequestFromIp(ctx, email))) return null')],
      ['doubled', raw.replace(GUARD, `${GUARD}\n    ${GUARD}`)],
      ['removed', unguarded],
    ]) {
      expect(variant, shape).not.toBe(raw)
      expect(enqueueViolations(variant), shape).not.toEqual([])
    }
  })
})

/** What is wrong with the per-IP guard module — empty when it touches only its own table. */
function ipGuardViolations(src: string): string[] {
  const out: string[] = []
  const text = maskComments(src)
  const code = maskNonCode(src)

  const imports = moduleReferences(text).map((ref) => `${ref.specifier}${ref.typeOnly ? ' (type)' : ''}`)
  const allowedImports = ['./_generated/server (type)', './signInGate']
  const strayImports = imports.filter((ref) => !allowedImports.includes(ref))
  if (strayImports.length > 0) out.push(`imports ${strayImports.join(', ')} — allowed: ${allowedImports.join(', ')}`)

  const guard = declaration(code, 'admitRequestFromIp')
  const params = /\badmitRequestFromIp\s*\(([^)]*)\)/.exec(guard)
  const names = params === null ? [] : [...params[1].matchAll(/(?:^|,)\s*([\w$]+)\s*:/g)].map((m) => m[1])
  if (names.join() !== 'ctx,ip,now') out.push(`takes (${names.join(', ')}) — allowed: exactly (ctx, ip, now)`)

  const uses = [...new Set(ctxUses(code))].sort()
  const allowedUses = ['ctx', 'ctx.db.insert', 'ctx.db.patch', 'ctx.db.query']
  const strayUses = uses.filter((use) => !allowedUses.includes(use))
  if (strayUses.length > 0) out.push(`uses ctx as ${strayUses.join(', ')} — allowed: ${allowedUses.join(', ')}`)

  const tables = [...text.matchAll(/\bctx\.db\s*\.\s*(?:query|insert)\(\s*(['"`])([^'"`]*)\1/g)].map((m) => m[2])
  const tableCalls = [...code.matchAll(/\bctx\.db\s*\.\s*(?:query|insert)\(/g)].length
  if (tableCalls === 0) out.push('reads no table at all — the scan is not looking at the guard')
  if (tables.length !== tableCalls) out.push('names a table by something other than a literal — the scan cannot read it')
  const strayTables = [...new Set(tables.filter((table) => table !== 'signInIpCounters'))]
  if (strayTables.length > 0) out.push(`touches ${strayTables.join(', ')} — allowed: signInIpCounters`)
  return out
}

describe('pin 10 — the per-IP guard reads only its own table, and only the entry point reads the IP', () => {
  it('signInIpGuard.ts touches signInIpCounters and nothing else', () => {
    expect(ipGuardViolations(backendModule('signInIpGuard.ts').src), IP_GUARD_SCOPE).toEqual([])
  })

  it('fails on a guard that reads the registry, the attempt record or anything by id', () => {
    const src = backendModule('signInIpGuard.ts').src
    const ANCHOR = '  const windowStart = attemptWindowStart(now)'
    expect(src).toContain(ANCHOR)
    for (const [shape, variant] of [
      ['a registry read', src.replace(ANCHOR, `  await ctx.db.query('users').first()\n${ANCHOR}`)],
      ['an attempt-record read', src.replace(ANCHOR, `  await ctx.db.query('signInAttempts').first()\n${ANCHOR}`)],
      ['a get by id', src.replace(ANCHOR, `  await ctx.db.get(someId)\n${ANCHOR}`)],
      ['an import of the registry', src.replace('import type { MutationCtx }', "import { findMemberByEmail } from './registration'\nimport type { MutationCtx }")],
      ['handed the address', src.replace('  ip: string | null,\n', '  ip: string | null,\n  email: string,\n')],
    ]) {
      expect(variant, shape).not.toBe(src)
      expect(ipGuardViolations(variant), shape).not.toEqual([])
    }
  })

  it('the request metadata is read in requestIp.ts alone, and requestIp is called by the entry points alone', () => {
    const readers: string[] = []
    const callers: string[] = []
    for (const module of convexRuntimeModules()) {
      const code = maskNonCode(module.src)
      if (/\bgetRequestMetadata\b/.test(code)) readers.push(module.file)
      if (module.file === 'requestIp.ts') continue
      for (const call of code.matchAll(/\brequestIp\s*\(/g)) {
        const chunk = topLevelChunks(code).find((candidate) => candidate.start <= call.index && call.index < candidate.end)
        callers.push(`${module.file}:${chunk === undefined ? '?' : chunk.name}`)
      }
    }
    expect(readers, IP_READ_AT_ENTRY_ONLY).toEqual(['requestIp.ts'])
    expect(callers, IP_READ_AT_ENTRY_ONLY).toEqual(['passkeys/provider.ts:PasskeyCredentials', 'passkeys/signIn.ts:begin', 'signIn.ts:requestSignInCode'])
  })
})

/* -------------------------------------------------------------------------- */
/* Pin 11                                                                      */
/* -------------------------------------------------------------------------- */

const SCHEDULER_CARRIES_AN_ADDRESS = [
  '`_scheduled_functions` persists the arguments of every scheduled call for days, and no app code can delete a row in it — the erase path cannot reach it.',
  'So every function this backend schedules validates its arguments as ids or numbers ONLY — v.id(…), v.number(), v.optional(v.number()) — none of which can hold an address; and v.id makes passing one a type error at every call site.',
  'Hand the scheduled function the id of a row that holds the value, and read it back inside — as processSignInRequest({ requestId }) and deliverSignInCode({ sentAttemptId }) do. See convex/memberRemoval.ts.',
  'Schedule only as ctx.scheduler.runAfter(…) / runAt(…) with an internal.<module>.<function> target and an object literal, so this pin can read what is scheduled.',
].join('\n')

/** An argument entry a scheduled function may declare. Read off `maskNonCode`
 *  output, where `v.id('table')` has become `v.id(   …   )`. */
const SCHEDULABLE_ARG = /^[\w$]+\s*:\s*(?:v\.id\(\s*\)|v\.number\(\s*\)|v\.optional\(\s*v\.number\(\s*\)\s*\))$/

/** The entries of an `args` validator that could hold anything but an id or a number. */
function unschedulableArgs(entries: string[]): string[] {
  return entries.map((entry) => entry.replace(/\s+/g, ' ').trim()).filter((entry) => !SCHEDULABLE_ARG.test(entry))
}

describe('pin 11 — no scheduled function can be handed an address', () => {
  it('every function this backend schedules validates ids and numbers only', () => {
    const modules = convexRuntimeModules()
    const targets = new Set<string>()
    const offenders: string[] = []

    for (const module of modules) {
      const code = maskNonCode(module.src)
      const references = [...code.matchAll(/\bscheduler\b/g)].length
      const calls = [...code.matchAll(/\bctx\s*\.\s*scheduler\s*\.\s*(?:runAfter|runAt)\s*\(/g)]
      if (calls.length !== references) {
        offenders.push(
          `convex/${module.file}: ${references} uses of the scheduler, ${calls.length} of them ctx.scheduler.runAfter/runAt calls — an alias or a helper hides what is scheduled`,
        )
      }
      for (const call of calls) {
        const where = `convex/${module.file}:${lineOf(module.src, call.index)}`
        const span = enclosedSpan(code, call.index, '(', ')')
        const entries = span === null ? [] : topLevelEntries(code, code, span.start, span.end)
        const target = entries.length === 3 ? /^internal\.([\w$]+(?:\.[\w$]+)*)\.([\w$]+)$/.exec(entries[1].replace(/\s+/g, '')) : null
        if (target === null || !/^\{[\s\S]*\}$/.test(entries[2])) {
          offenders.push(`${where}: not (delay, internal.<module>.<function>, { … })`)
          continue
        }
        const [, moduleName, functionName] = target
        targets.add(`${moduleName}.${functionName}`)
        const home = modules.find((candidate) => candidate.file === `${moduleName.replaceAll('.', '/')}.ts`)
        if (home === undefined) {
          offenders.push(`${where}: schedules ${moduleName}.${functionName}, and convex/${moduleName}.ts is not a backend module`)
          continue
        }
        const definition = declaration(maskNonCode(home.src), functionName)
        const args = /\bargs\s*:\s*\{/.exec(definition)
        const argSpan = args === null ? null : enclosedSpan(definition, args.index, '{', '}')
        if (argSpan === null) {
          offenders.push(`${where}: ${moduleName}.${functionName} declares no args validator object`)
          continue
        }
        for (const entry of unschedulableArgs(topLevelEntries(definition, definition, argSpan.start, argSpan.end))) {
          offenders.push(`${where}: ${moduleName}.${functionName} takes \`${entry}\``)
        }
      }
    }

    // The scan found the hand-offs it is about, or its silence means nothing.
    expect([...targets]).toEqual(
      expect.arrayContaining([
        'signIn.processSignInRequest',
        'signIn.deliverSignInCode',
        'crons.pruneSignInChallenges',
        'crons.pruneSignInAttempts',
        'crons.pruneSignInRequests',
        'crons.pruneSignInIpCounters',
        'crons.pruneAuthRateLimits',
      ]),
    )
    expect(offenders, SCHEDULER_CARRIES_AN_ADDRESS).toEqual([])
  })

  it('fails on a scheduled function that takes an address', () => {
    // The deliver's argument, were it handed the address itself.
    const structure = maskNonCode('args: { email: v.string() }')
    const span = enclosedSpan(structure, 0, '{', '}')
    if (span === null) throw new Error('unreadable fixture')
    expect(unschedulableArgs(topLevelEntries(structure, structure, span.start, span.end))).toEqual(['email: v.string()'])
    expect(unschedulableArgs(['sentAttemptId: v.id(      )', 'after: v.optional(v.number())'])).toEqual([])
  })
})

/* -------------------------------------------------------------------------- */
/* Retention                                                                   */
/* -------------------------------------------------------------------------- */

describe('retention is scheduled, not only declared', () => {
  it('crons.ts schedules a prune for each table a stranger can grow', () => {
    const code = maskNonCode(backendModule('crons.ts').src)
    for (const prune of [
      'pruneSignInChallenges',
      'pruneSignInAttempts',
      'pruneSignInRequests',
      'pruneSignInIpCounters',
      'pruneAuthRateLimits',
    ]) {
      expect(
        code,
        `convex/crons.ts must schedule internal.crons.${prune}. A retention in this backend is real only while its cron entry exists — delete the entry and the table keeps what strangers typed for as long as it lives.`,
      ).toMatch(new RegExp(`\\bcrons\\.(?:interval|hourly|daily|weekly|monthly|cron)\\s*\\([^)]*\\binternal\\.crons\\.${prune}\\b`))
    }
  })
})
