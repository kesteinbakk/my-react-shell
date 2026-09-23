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
//   pin 5 — one normaliser, called by the registration write and the redemption read;
//   pin 6 — no index on the challenge's code hash;
//   pin 7 — `_generated/api.d.ts` lists exactly what codegen would;
//   pin 8 — no `noValidate` in the browser code;
//   pin 9 — the browser loads no server code;
//   and the retention crons exist.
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
        'signIn.ts',
        'signInChallengeCore.ts',
        'signInGate.ts',
      ]),
    )
    expect(srcModules().map((module) => module.file)).toEqual(
      expect.arrayContaining(['auth/sign-in-form.tsx', 'components/AppVersionFooter.tsx', 'routes/login.tsx']),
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
  'convex/auth.ts must register exactly one provider — `OtpRedeem`, the `otp-redeem` ConvexCredentials in convex/otpRedeem.ts — and no module may import another.',
  'Four properties of this backend rest on that one fact, and registering ResendOTP, or any e-mail, phone or OAuth provider, flips all four in the same line:',
  '  1. authVerificationCodes and authVerifiers get writers — convex/crons.ts must then prune them and convex/memberRemoval.ts must walk them;',
  "  2. the library's bare-`?code=` route (auth:signIn with params.code and no provider) stops being inert;",
  "  3. createOrUpdateUser in convex/auth.ts starts running — its unconditional throw must become the spec's closed set (ticket, .take(2), exactly one row or throw);",
  "  4. auth:signIn becomes a second code-request front door that inserts `users` + `authAccounts` BEFORE the send — so the spec's ticket becomes MANDATORY, in the same change.",
  'Set signIn.maxFailedAttempsPerHour in convex/auth.ts in that change too. Read docs/specifications/sign-in-identity.md and the header of convex/auth.ts first.',
].join('\n')

describe('pin 1 — the provider list is credentials-only', () => {
  it('convex/auth.ts registers exactly one provider, the otp-redeem ConvexCredentials', () => {
    const auth = backendModule('auth.ts')
    const structure = maskNonCode(auth.src)
    const text = maskComments(auth.src)

    const lists = [...structure.matchAll(/\bproviders\s*:\s*\[/g)]
    expect(lists, PROVIDER_LIST_BROKEN).toHaveLength(1)
    const span = enclosedSpan(structure, lists[0].index, '[', ']')
    if (span === null) throw new Error(PROVIDER_LIST_BROKEN)
    expect(topLevelEntries(text, structure, span.start, span.end), PROVIDER_LIST_BROKEN).toEqual(['OtpRedeem'])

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
    const modules = [...SIGN_IN_PATH.map(backendModule), browserModule('auth/sign-in-form.tsx')]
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

  it('the request path normalises through it before the decision', () => {
    const request = backendModule('signIn.ts')
    expect(importsNormaliser(request), ONE_NORMALISER).toBe(true)
    const action = declaration(maskNonCode(request.src), 'requestSignInCode')
    expect(callsBefore(action, 'normalizeEmail', /\bopenSignInAttempt\b/), ONE_NORMALISER).toBe(true)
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
  'see the header of src/auth/sign-in-form.tsx for how the form reports the server rule through the browser’s own mechanism.',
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
/* Retention                                                                   */
/* -------------------------------------------------------------------------- */

describe('retention is scheduled, not only declared', () => {
  it('crons.ts schedules a prune for each table a stranger can grow', () => {
    const code = maskNonCode(backendModule('crons.ts').src)
    for (const prune of ['pruneSignInChallenges', 'pruneSignInAttempts', 'pruneAuthRateLimits']) {
      expect(
        code,
        `convex/crons.ts must schedule internal.crons.${prune}. A retention in this backend is real only while its cron entry exists — delete the entry and the table keeps what strangers typed for as long as it lives.`,
      ).toMatch(new RegExp(`\\bcrons\\.(?:interval|hourly|daily|weekly|monthly|cron)\\s*\\([^)]*\\binternal\\.crons\\.${prune}\\b`))
    }
  })
})
