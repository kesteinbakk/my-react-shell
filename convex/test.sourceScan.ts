/**
 * SOURCE SCANNING FOR THE STRUCTURAL SUITES.
 *
 * `convex/gates.test.ts` and `convex/signInInvariants.test.ts` assert over the TEXT
 * of `convex/` and `src/`, because what they forbid is a line of code existing at
 * all — a second `users` insert, a second provider, a raw builder — and no amount of
 * running functions proves a line does not exist. This module is the one place that
 * reads those files and neutralises the parts of them that are not code.
 *
 * NODE ONLY. It reads the filesystem, so the suites that import it carry no
 * `@vitest-environment edge-runtime` header and run in the `node` default of
 * `vitest.config.ts`. The `convex-test` suites never import it.
 *
 * THE TWO-DOT FILENAME IS LOAD-BEARING. Convex's bundler and codegen skip any
 * basename with more than one dot, so this module is never deployed and never
 * appears in `_generated/api.d.ts`; and it does not end in `.test.ts`, so Vitest
 * never runs it as a suite.
 *
 * PATHS COME FROM `process.cwd()`, NOT `import.meta.url`. Under a Vite-transformed
 * test `import.meta.url` is not guaranteed to be a `file:` URL, and when it is not,
 * `fileURLToPath` throws at import time — which makes the importing suite register
 * ZERO tests while the run reports green. `pnpm test` runs from the repo root, and
 * every suite that uses these paths first asserts that it found the files it is
 * about, so a wrong root fails loudly instead.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

/* -------------------------------------------------------------------------- */
/* Where                                                                       */
/* -------------------------------------------------------------------------- */

export const REPO_ROOT = process.cwd()
export const CONVEX_DIR = join(REPO_ROOT, 'convex')
export const SRC_DIR = join(REPO_ROOT, 'src')

/** One source file: its path relative to the directory it was found under (always
 *  `/`-separated), its absolute path, and its text. */
export interface SourceFile {
  file: string
  path: string
  src: string
}

export function readSource(dir: string, file: string): SourceFile {
  const path = join(dir, file)
  return { file, path, src: readFileSync(path, 'utf8') }
}

function walk(dir: string, prefix: string, keep: (relPath: string, base: string) => boolean): string[] {
  const found: string[] = []
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  )
  for (const entry of entries) {
    const relPath = prefix === '' ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory()) {
      if (entry.name === '_generated' || entry.name === 'node_modules') continue
      found.push(...walk(join(dir, entry.name), relPath, keep))
      continue
    }
    if (entry.isFile() && keep(relPath, entry.name)) found.push(relPath)
  }
  return found
}

/** How many dots a basename carries. Convex skips anything with more than one. */
function dotCount(base: string): number {
  return (base.match(/\./g) ?? []).length
}

/**
 * Every module under `convex/` that is part of the running backend: `.ts`, outside
 * `_generated`, with a single-dot basename. That excludes exactly what Convex itself
 * never bundles — `*.test.ts`, the `test.*.ts` support modules, `*.d.ts`, and
 * `auth.config.ts`, which Convex reads as configuration rather than as functions.
 * `schema.ts` is included: it defines no function, but the scans read it.
 *
 * Recursive, so a module in a subdirectory is in scope the moment it lands.
 */
export function convexRuntimeModules(): SourceFile[] {
  return walk(CONVEX_DIR, '', (relPath, base) => relPath.endsWith('.ts') && dotCount(base) === 1).map(
    (file) => readSource(CONVEX_DIR, file),
  )
}

/** Every `.ts`/`.tsx` under `src/` that can ship to the browser: tests and
 *  declaration files excluded. */
export function srcModules(): SourceFile[] {
  return walk(
    SRC_DIR,
    '',
    (relPath, base) =>
      (relPath.endsWith('.ts') || relPath.endsWith('.tsx')) &&
      !base.endsWith('.d.ts') &&
      !/\.test\.[jt]sx?$/.test(base),
  ).map((file) => readSource(SRC_DIR, file))
}

/* -------------------------------------------------------------------------- */
/* What `convex codegen` would list                                            */
/* -------------------------------------------------------------------------- */

/** The extensions Convex accepts as entry points (`bundler/index.js`,
 *  `ENTRY_POINT_EXTENSIONS`, convex 1.41). */
const ENTRY_POINT_EXTENSIONS = ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts', '.jsx']

/**
 * The module paths `convex codegen` puts in `_generated/api.d.ts`, relative to
 * `convex/` and sorted as codegen sorts them.
 *
 * A restatement of Convex's own `entryPoints` rule (`convex/dist/cjs/bundler/index.js`
 * and `cli/lib/codegen.js` → `doApiCodegen`, convex 1.41): every file with an entry
 * point extension, recursively, except anything under `_generated/`, a dotfile, an
 * editor `#` file, `schema.ts`/`schema.js`, a basename with more than one dot, a
 * path with a space, a directory holding a `convex.config.ts` (a nested component),
 * and a `.ts`/`.tsx` file with no `import`/`export` near a line start. The result is
 * a plain `.sort()` of the relative paths.
 */
export function codegenModulePaths(): string[] {
  const found: string[] = []
  const visit = (dir: string, prefix: string) => {
    const entries = readdirSync(dir, { withFileTypes: true })
    for (const entry of entries) {
      const relPath = prefix === '' ? entry.name : `${prefix}/${entry.name}`
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (existsSync(join(full, 'convex.config.ts'))) continue
        visit(full, relPath)
        continue
      }
      if (!entry.isFile()) continue
      const base = entry.name
      if (!ENTRY_POINT_EXTENSIONS.some((ext) => relPath.endsWith(ext))) continue
      if (relPath.startsWith('_generated/')) continue
      if (base.startsWith('.') || base.startsWith('#')) continue
      if (base === 'schema.ts' || base === 'schema.js') continue
      if (dotCount(base) > 1) continue
      if (relPath.includes(' ')) continue
      if (
        (relPath.endsWith('.ts') || relPath.endsWith('.tsx')) &&
        !/^\s{0,100}(import|export)/m.test(readFileSync(full, 'utf8'))
      ) {
        continue
      }
      found.push(relPath)
    }
  }
  visit(CONVEX_DIR, '')
  return found.sort()
}

/** `auth.ts` → `auth`; `model/foo.ts` → `model/foo` (codegen's `importPath`). */
export function codegenImportPath(modulePath: string): string {
  const lastDot = modulePath.lastIndexOf('.')
  return lastDot === -1 ? modulePath : modulePath.slice(0, lastDot)
}

const CODEGEN_RESERVED = new Set([
  'fullApi', 'api', 'internal', 'components',
  'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default',
  'delete', 'do', 'else', 'export', 'extends', 'false', 'finally', 'for', 'function',
  'if', 'import', 'in', 'instanceof', 'new', 'null', 'return', 'super', 'switch',
  'this', 'throw', 'true', 'try', 'typeof', 'var', 'void', 'while', 'with', 'let',
  'static', 'yield', 'await', 'enum', 'implements', 'interface', 'package',
  'private', 'protected', 'public',
])

/** The identifier codegen imports a module under (codegen's `moduleIdentifier`). */
export function codegenModuleIdentifier(modulePath: string): string {
  const safe = codegenImportPath(modulePath).replace(/\//g, '_').replace(/-/g, '_')
  return CODEGEN_RESERVED.has(safe) ? `${safe}_` : safe
}

/* -------------------------------------------------------------------------- */
/* Masking — comments (and, on request, literals) blanked, length preserved     */
/* -------------------------------------------------------------------------- */

/*
 * WHY A CHARACTER WALK AND NOT TWO REGEXES. The obvious
 * `src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')` removes block comments
 * first, so a `/*` inside a line comment — a path glob is the usual way — opens a
 * "comment" that runs to the next `*\/` and deletes the code between. A scan over that
 * text reports green because it has nothing left to look at. Walking left to right,
 * whichever of `//`, `/*`, a quote or a regex literal opens first wins.
 *
 * BLANK, NEVER DELETE. Masked characters become spaces and newlines are kept, so the
 * result has the same length and line structure as the input, and an index into the
 * masked text is an index into the original.
 *
 * REGEX LITERALS ARE RECOGNISED, heuristically: a `/` starts one where an expression
 * can start (after punctuation such as `(`, `=`, `,` or a keyword such as `return`),
 * and only if the literal closes on the same line. Without that, a quote inside a
 * character class — `authGate.ts`'s `/[:;,<>"\\]/` is one — opens a string that
 * swallows everything after it. A single- or double-quoted string also ends at a line
 * break (it cannot legally contain one), which bounds the damage an apostrophe in JSX
 * text can do to one line. The canary in `signInInvariants.test.ts` is what notices
 * when a heuristic here eats code anyway.
 */

type MaskMode = 'comments' | 'all'

const REGEX_MAY_FOLLOW_PUNCTUATION = new Set([
  '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', ';', '+', '-', '*', '%', '~', '^',
])
const REGEX_MAY_FOLLOW_KEYWORD = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw',
  'case', 'do', 'else', 'yield', 'await',
])

/** The index just past a regex literal starting at `start` (its flags included), or
 *  `-1` when no literal closes on this line. */
function regexLiteralEnd(src: string, start: number): number {
  let inClass = false
  for (let j = start + 1; j < src.length; j++) {
    const ch = src[j]
    if (ch === '\n' || ch === '\r') return -1
    if (ch === '\\') {
      j++
      continue
    }
    if (inClass) {
      if (ch === ']') inClass = false
      continue
    }
    if (ch === '[') {
      inClass = true
      continue
    }
    if (ch === '/') {
      let end = j + 1
      while (end < src.length && /[a-z]/i.test(src[end])) end++
      return end
    }
  }
  return -1
}

function mask(src: string, mode: MaskMode): string {
  const out = src.split('')
  const n = src.length
  const blank = (k: number) => {
    if (src[k] !== '\n' && src[k] !== '\r') out[k] = ' '
  }
  const blankLiteral: (k: number) => void = mode === 'all' ? blank : () => {}

  // The last significant code character, and the word ending there if it ended one —
  // what decides whether a `/` opens a regex literal. `''` is the start of the file.
  let prevChar = ''
  let prevWord = ''

  let i = 0
  while (i < n) {
    const c = src[i]

    if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') blank(i++)
      continue
    }

    if (c === '/' && src[i + 1] === '*') {
      blank(i++)
      blank(i++)
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) blank(i++)
      if (i < n) {
        blank(i++)
        blank(i++)
      }
      continue
    }

    if (c === '"' || c === "'" || c === '`') {
      blankLiteral(i++)
      while (i < n) {
        const ch = src[i]
        if (ch === '\\') {
          blankLiteral(i++)
          if (i < n) blankLiteral(i++)
          continue
        }
        if (ch === c) {
          blankLiteral(i++)
          break
        }
        if (c !== '`' && ch === '\n') break
        blankLiteral(i++)
      }
      prevChar = c
      prevWord = ''
      continue
    }

    if (c === '/') {
      const regexMayStart =
        prevWord !== ''
          ? REGEX_MAY_FOLLOW_KEYWORD.has(prevWord)
          : prevChar === '' || REGEX_MAY_FOLLOW_PUNCTUATION.has(prevChar)
      if (regexMayStart) {
        const end = regexLiteralEnd(src, i)
        if (end !== -1) {
          while (i < end) blankLiteral(i++)
          prevChar = '/'
          prevWord = ''
          continue
        }
      }
    }

    if (/[\w$]/.test(c)) {
      let end = i
      while (end < n && /[\w$]/.test(src[end])) end++
      prevWord = src.slice(i, end)
      prevChar = src[end - 1]
      i = end
      continue
    }

    if (!/\s/.test(c)) {
      prevChar = c
      prevWord = ''
    }
    i++
  }
  return out.join('')
}

/** Comments blanked; string, template and regex literals left intact. For scans
 *  whose subject is a string — an import specifier, a table name. */
export function maskComments(src: string): string {
  return mask(src, 'comments')
}

/** Comments AND literals blanked. For scans whose subject is code — a call, an
 *  identifier, a bracket — so a name inside a string cannot stand in for it. */
export function maskNonCode(src: string): string {
  return mask(src, 'all')
}

/* -------------------------------------------------------------------------- */
/* The canary                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Top-level export markers, anchored at column 0 — a structure that exists only in
 * code. A block comment's lines start with ` * ` and a line comment's with `//`, so
 * neither can put `export` in column 0, and a correct mask leaves the count alone.
 */
const TOP_LEVEL_EXPORT = /^export\s+(const|function|async function|default|type|interface|class|\{)/gm

export function countTopLevelExports(src: string): number {
  return (src.match(TOP_LEVEL_EXPORT) ?? []).length
}

export interface MaskCanaryResult {
  files: number
  markers: number
  /** `file: before -> after` for every file the mask took code out of. */
  eaten: string[]
  /** `file: before -> after` for every file whose length the mask changed. */
  resized: string[]
}

/**
 * ANTI-VACUITY: a masker defect does not make the structural suites fail, it makes
 * them stop covering — silently and green. This counts a structure that exists only
 * in code and demands it survive masking, file by file, plus the length check the
 * index arithmetic depends on. The caller asserts floors on `files` and `markers`,
 * or an empty corpus reads as clean.
 */
export function maskCanary(sources: SourceFile[], masker: (src: string) => string): MaskCanaryResult {
  const eaten: string[] = []
  const resized: string[] = []
  let markers = 0
  for (const { file, src } of sources) {
    const masked = masker(src)
    const before = countTopLevelExports(src)
    const after = countTopLevelExports(masked)
    markers += before
    if (after !== before) eaten.push(`${file}: ${before} -> ${after}`)
    if (masked.length !== src.length) resized.push(`${file}: ${src.length} -> ${masked.length}`)
  }
  return { files: sources.length, markers, eaten, resized }
}

/* -------------------------------------------------------------------------- */
/* Structure                                                                   */
/* -------------------------------------------------------------------------- */

export interface Chunk {
  name: string
  start: number
  end: number
}

/**
 * Split a MASKED source into top-level declarations — `const`, `let`, `function`,
 * `type`, `interface`, `class`, `enum` — each running to the next one. Coarse on
 * purpose: a ratchet over-reports rather than under-reports, because a missed site
 * is what it exists to catch.
 */
export function topLevelChunks(masked: string): Chunk[] {
  const re =
    /^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:const|let|var|type|interface|class|enum|(?:async\s+)?function\*?)\s+([\w$]+)/gm
  const marks: Array<{ name: string; start: number }> = []
  for (const m of masked.matchAll(re)) marks.push({ name: m[1], start: m.index })
  return marks.map((mark, i) => ({
    name: mark.name,
    start: mark.start,
    end: i + 1 < marks.length ? marks[i + 1].start : masked.length,
  }))
}

/**
 * The span strictly inside the first `open` at or after `from` and its matching
 * `close`, counted over `structure` — which must be `maskNonCode` output, so that a
 * bracket inside a string or comment is not counted. `null` when there is none.
 */
export function enclosedSpan(
  structure: string,
  from: number,
  open: '(' | '[' | '{',
  close: ')' | ']' | '}',
): { start: number; end: number } | null {
  const first = structure.indexOf(open, from)
  if (first === -1) return null
  let depth = 0
  for (let k = first; k < structure.length; k++) {
    if (structure[k] === open) depth++
    else if (structure[k] === close) {
      depth--
      if (depth === 0) return { start: first + 1, end: k }
    }
  }
  return null
}

/** Split `text[start, end)` on the commas at bracket depth zero, measured over
 *  `structure` (masked the same way). Entries are trimmed; empty ones dropped. */
export function topLevelEntries(text: string, structure: string, start: number, end: number): string[] {
  const entries: string[] = []
  let depth = 0
  let from = start
  for (let k = start; k < end; k++) {
    const ch = structure[k]
    if (ch === '(' || ch === '[' || ch === '{') depth++
    else if (ch === ')' || ch === ']' || ch === '}') depth--
    else if (ch === ',' && depth === 0) {
      entries.push(text.slice(from, k))
      from = k + 1
    }
  }
  entries.push(text.slice(from, end))
  return entries.map((entry) => entry.trim()).filter((entry) => entry !== '')
}

/* -------------------------------------------------------------------------- */
/* Imports                                                                     */
/* -------------------------------------------------------------------------- */

export interface ImportedName {
  /** The exported name, `'default'` for a default import, `'*'` for a namespace. */
  imported: string
  local: string
  /** `type` on the specifier, or on the whole declaration. */
  typeOnly: boolean
}

export interface ModuleReference {
  kind: 'import' | 'export-from' | 'side-effect' | 'dynamic'
  specifier: string
  /**
   * `import type …` / `export type … from` — the WHOLE declaration is erased.
   *
   * Under `verbatimModuleSyntax` (the app's tsconfig) that is the only form that
   * is: `import { type A } from 'x'` drops `A` but keeps `import {} from 'x'`, so
   * the module is still loaded and evaluated. A reference with every specifier
   * marked `type` is therefore still a load, and is NOT `typeOnly` here.
   */
  typeOnly: boolean
  names: ImportedName[]
  start: number
  end: number
}

const WS = '[ \\t\\r\\n]'
const IDENT = '[\\w$]+'
const NAMED = '\\{[^}]*\\}'
const NAMESPACE = `\\*${WS}+as${WS}+${IDENT}`
const IMPORT_CLAUSE = `(?:${NAMED}|${NAMESPACE}|${IDENT}(?:${WS}*,${WS}*(?:${NAMED}|${NAMESPACE}))?)`
const EXPORT_CLAUSE = `(?:${NAMED}|\\*(?:${WS}+as${WS}+${IDENT})?)`

const STATIC_IMPORT = new RegExp(
  `(^|[;\\n])[ \\t]*import${WS}+(type${WS}+)?(${IMPORT_CLAUSE})${WS}*from${WS}*(['"])([^'"\\n]+)\\4`,
  'g',
)
const SIDE_EFFECT_IMPORT = /(^|[;\n])[ \t]*import[ \t]*(['"])([^'"\n]+)\2/g
const EXPORT_FROM = new RegExp(
  `(^|[;\\n])[ \\t]*export${WS}+(type${WS}+)?(${EXPORT_CLAUSE})${WS}*from${WS}*(['"])([^'"\\n]+)\\4`,
  'g',
)
const DYNAMIC_IMPORT = /\bimport[ \t\r\n]*\([ \t\r\n]*(['"])([^'"\n]+)\1[ \t\r\n]*\)/g

function parseClause(clause: string, declarationTypeOnly: boolean): ImportedName[] {
  const names: ImportedName[] = []
  let rest = clause.trim()

  const leading = /^([\w$]+)[ \t\r\n]*(?:,[ \t\r\n]*|$)/.exec(rest)
  if (leading !== null && rest[0] !== '{' && rest[0] !== '*') {
    names.push({ imported: 'default', local: leading[1], typeOnly: declarationTypeOnly })
    rest = rest.slice(leading[0].length).trim()
  }

  if (rest.startsWith('*')) {
    const namespace = /^\*[ \t\r\n]+as[ \t\r\n]+([\w$]+)/.exec(rest)
    names.push({
      imported: '*',
      local: namespace === null ? '*' : namespace[1],
      typeOnly: declarationTypeOnly,
    })
    return names
  }

  const braces = /^\{([^}]*)\}/.exec(rest)
  if (braces !== null) {
    for (const raw of braces[1].split(',')) {
      const part = raw.trim()
      if (part === '') continue
      const typeOnly = declarationTypeOnly || /^type[ \t\r\n]+/.test(part)
      const parts = part.replace(/^type[ \t\r\n]+/, '').split(/[ \t\r\n]+as[ \t\r\n]+/)
      const imported = parts[0].trim()
      const local = parts.length > 1 ? parts[1].trim() : imported
      names.push({ imported, local, typeOnly })
    }
  }
  return names
}

/**
 * Every module a source file references: static imports, side-effect imports,
 * `export … from`, and dynamic `import('…')`. Takes `maskComments` output, so an
 * import written in a comment is not one — and specifiers, being strings, survive.
 */
export function moduleReferences(commentMasked: string): ModuleReference[] {
  const refs: ModuleReference[] = []
  for (const m of commentMasked.matchAll(STATIC_IMPORT)) {
    const typeOnly = m[2] !== undefined
    refs.push({
      kind: 'import',
      specifier: m[5],
      typeOnly,
      names: parseClause(m[3], typeOnly),
      start: m.index + m[1].length,
      end: m.index + m[0].length,
    })
  }
  for (const m of commentMasked.matchAll(SIDE_EFFECT_IMPORT)) {
    refs.push({
      kind: 'side-effect',
      specifier: m[3],
      typeOnly: false,
      names: [],
      start: m.index + m[1].length,
      end: m.index + m[0].length,
    })
  }
  for (const m of commentMasked.matchAll(EXPORT_FROM)) {
    const typeOnly = m[2] !== undefined
    refs.push({
      kind: 'export-from',
      specifier: m[5],
      typeOnly,
      names: parseClause(m[3], typeOnly),
      start: m.index + m[1].length,
      end: m.index + m[0].length,
    })
  }
  for (const m of commentMasked.matchAll(DYNAMIC_IMPORT)) {
    refs.push({
      kind: 'dynamic',
      specifier: m[2],
      typeOnly: false,
      names: [],
      start: m.index,
      end: m.index + m[0].length,
    })
  }
  return refs.sort((a, b) => a.start - b.start)
}

/** `text` with every module reference's span blanked — what is left is the code
 *  that USES what was imported. Length-preserving. */
export function withoutModuleReferences(text: string, refs: ModuleReference[]): string {
  const out = text.split('')
  for (const ref of refs) {
    for (let k = ref.start; k < ref.end; k++) if (out[k] !== '\n') out[k] = ' '
  }
  return out.join('')
}

/**
 * Where a relative specifier in `fromPath` points, as a module path relative to
 * `convex/` with its extension dropped (`_generated/api`, `authGate`) — or `null`
 * when it is a package, or points outside `convex/`.
 */
export function convexModuleTarget(fromPath: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null
  const target = resolve(dirname(fromPath), specifier)
  const rel = relative(CONVEX_DIR, target)
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return null
  return rel.split('\\').join('/').replace(/\.(?:d\.ts|tsx?|jsx?|mjs|cjs)$/, '')
}

/** The 1-based line an index falls on — for failure messages. */
export function lineOf(src: string, index: number): number {
  let line = 1
  for (let k = 0; k < index && k < src.length; k++) if (src[k] === '\n') line++
  return line
}
