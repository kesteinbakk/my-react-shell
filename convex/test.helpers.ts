/**
 * THE `convex-test` HARNESS — shared by every suite that runs Convex functions.
 *
 * THE TWO-DOT FILENAME IS LOAD-BEARING. Convex's bundler and codegen skip any
 * basename with more than one dot, so this module (which imports `convex-test` and
 * `vitest`) is never deployed and never appears in `_generated/api.d.ts`; and it
 * does not end in `.test.ts`, so Vitest never runs it as a suite. Keep two dots if
 * it is renamed.
 *
 * Fixtures go through the backend's own writers wherever one exists —
 * `registration.registerMember` for a person, `signIn.storeSignInChallenge` for a
 * challenge — so a test exercises the row shape production writes rather than one
 * the test invented. Only what no function in this backend writes (session rows,
 * library tables) is inserted directly.
 */

import { convexTest } from 'convex-test'
import { vi } from 'vitest'
import { internal } from './_generated/api'
import type { Doc, Id, TableNames } from './_generated/dataModel'
import schema from './schema'
import { hashSignInCode } from './signInChallengeCore'

/**
 * The function modules `convex-test` resolves a function path against. The
 * `_generated` directory has to be in the map — `convex-test` finds the functions
 * root by it — and the suites and the other test-support modules are left out;
 * `test.probes.ts` is deliberately IN, because the gate suite calls into it.
 */
export const modules = import.meta.glob([
  './**/*.*s',
  '!./**/*.test.*',
  '!./**/*.d.ts',
  '!./test.helpers.ts',
  '!./test.sourceScan.ts',
])

/** A fresh, empty deployment. One per test: nothing leaks between tests. */
export function newBackend() {
  return convexTest(schema, modules)
}
export type Backend = ReturnType<typeof newBackend>

/* -------------------------------------------------------------------------- */
/* Time                                                                        */
/* -------------------------------------------------------------------------- */

/** Mid-window, so an hour-bucketed counter never rolls over during a test by accident. */
export const FIXED_NOW = Date.UTC(2026, 8, 23, 12, 10, 0)

/**
 * Fake `setTimeout` and `Date`, with the clock at {@link FIXED_NOW}.
 *
 * `setTimeout` faked holds every scheduled function — `convex-test` schedules with
 * it — until a test advances timers, and it holds the request action's latency pad
 * too. `Date` faked makes expiry, windows and `_creationTime` deterministic.
 * `MessageChannel` and `setImmediate` stay real: they are how {@link settle} and
 * `convex-test` itself yield to the event loop. The caller restores real timers in
 * its `afterEach`.
 */
export function useBackendClock(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(FIXED_NOW)
}

/** One full turn of the real event loop — `MessageChannel`, which no fake replaces. */
export async function nextMacrotask(): Promise<void> {
  await new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port2.onmessage = () => {
      port1.close()
      port2.close()
      resolve()
    }
    port1.postMessage(null)
  })
}

const MAX_PUMPS = 10_000

/**
 * Drive a function call that sleeps on a faked `setTimeout` to completion.
 *
 * Each pump fires the timers already pending and then yields one real macrotask, so
 * module loading and Web Crypto — which resolve on the real event loop — make
 * progress between pumps. Only pending timers fire, so the fake clock moves exactly
 * as far as the timers the call set: a call padded to a one-second floor comes back
 * with the clock exactly one second later, which is what lets a suite compare
 * latencies.
 */
export async function settle<T>(pending: Promise<T>): Promise<T> {
  let settled = false
  pending.then(
    () => {
      settled = true
    },
    () => {
      settled = true
    },
  )
  for (let pump = 0; pump < MAX_PUMPS; pump++) {
    if (settled) return await pending
    vi.runOnlyPendingTimers()
    await nextMacrotask()
  }
  throw new Error(`settle: the call did not complete after ${MAX_PUMPS} timer pumps`)
}

/* -------------------------------------------------------------------------- */
/* People                                                                      */
/* -------------------------------------------------------------------------- */

/** Register a person through the one `users` insert. `isAdmin` is required here for
 *  the reason it is required there: absent must not mean either answer. */
export async function register(
  t: Backend,
  email: string,
  options: { isAdmin: boolean },
): Promise<Id<'users'>> {
  return await t.mutation(internal.registration.registerMember, {
    email,
    isAdmin: options.isAdmin,
  })
}

/**
 * Act as a person who has signed in: a real `authSessions` row, and the identity
 * Convex Auth issues for it. The subject is `<userId>|<sessionId>` — what
 * `getAuthUserId` splits — so every gate resolves the caller exactly as it does in
 * production. The row is inserted directly because minting one through `auth:signIn`
 * needs a signing key this repo does not carry.
 */
export async function signedInAs(t: Backend, userId: Id<'users'>) {
  const sessionId = await t.run(
    async (ctx) =>
      await ctx.db.insert('authSessions', {
        userId,
        expirationTime: Date.now() + 30 * 24 * 60 * 60 * 1000,
      }),
  )
  return t.withIdentity({ subject: `${userId}|${sessionId}` })
}

/* -------------------------------------------------------------------------- */
/* Challenges and reads                                                        */
/* -------------------------------------------------------------------------- */

/** Store a challenge for `code` at `email` through the request path's own writer.
 *  Returns the expiry it stamped. */
export async function storeChallenge(t: Backend, email: string, code: string): Promise<number> {
  return await t.mutation(internal.signIn.storeSignInChallenge, {
    email,
    codeHash: await hashSignInCode(code),
  })
}

/** The challenge rows for one address, read by the only index a caller has. */
export async function challengesFor(t: Backend, email: string): Promise<Doc<'signInChallenges'>[]> {
  return await t.run(
    async (ctx) =>
      await ctx.db
        .query('signInChallenges')
        .withIndex('by_email', (q) => q.eq('email', email))
        .collect(),
  )
}

/** Every row of a table. */
export async function all<Table extends TableNames>(t: Backend, table: Table): Promise<Doc<Table>[]> {
  return await t.run(async (ctx) => await ctx.db.query(table).collect())
}

/* -------------------------------------------------------------------------- */
/* Refusals                                                                    */
/* -------------------------------------------------------------------------- */

/** What a caller learns from a refusal: the error's data and its message. */
export interface Refusal {
  data: unknown
  message: string
}

/** Await a call that must be refused, and return what the refusal carries. */
export async function refusalOf(call: Promise<unknown>): Promise<Refusal> {
  try {
    await call
  } catch (err) {
    return {
      data: typeof err === 'object' && err !== null && 'data' in err ? err.data : undefined,
      message: err instanceof Error ? err.message : String(err),
    }
  }
  throw new Error('expected the call to be refused, and it resolved')
}
