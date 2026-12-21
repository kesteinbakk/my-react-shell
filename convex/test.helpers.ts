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
 * `registration.registerMember` for a person, `signInGate.replaceSignInChallenge`
 * for a challenge — so a test exercises the row shape production writes rather
 * than one the test invented. Only what no function in this backend writes
 * (session rows, library tables) is inserted directly.
 */

import { convexTest } from 'convex-test'
import { vi } from 'vitest'
import { internal } from './_generated/api'
import type { Doc, Id, TableNames } from './_generated/dataModel'
import schema from './schema'
import { hashSignInCode } from './signInChallengeCore'
import { replaceSignInChallenge } from './signInGate'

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
  '!./test.authenticator.ts',
  '!./passkeys/test.fixtures.ts',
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
 * it — until a test advances timers. So a plain `await t.action(…)` comes back with
 * everything it scheduled still pending, which is how a suite observes one hop on
 * its own: `vi.runOnlyPendingTimers()` then `t.finishInProgressScheduledFunctions()`
 * runs the jobs already queued and leaves the ones they queue parked, and
 * `t.finishAllScheduledFunctions(vi.runAllTimers)` runs the whole chain. Never a
 * pump that fires timers while the call is still in flight: it can run what the
 * call scheduled before the test has looked at what the call did.
 *
 * `Date` faked makes expiry, windows and `_creationTime` deterministic.
 * `MessageChannel` and `setImmediate` stay real: they are how `convex-test` yields
 * to the event loop. The caller restores real timers in its `afterEach`.
 */
export function useBackendClock(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(FIXED_NOW)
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

/** Store a challenge for `code` at `email` through the challenge's own writer — the
 *  one `signIn.storeSignInChallenge` calls once it has read the address off a
 *  `sent` row. Returns the expiry it stamped. */
export async function storeChallenge(t: Backend, email: string, code: string): Promise<number> {
  const codeHash = await hashSignInCode(code)
  return await t.run(async (ctx) => await replaceSignInChallenge(ctx, email, codeHash))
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

/** Every job the scheduler holds, in the order they were scheduled — the persisted
 *  arguments and state included, which is what a scan for personal data reads. */
export async function scheduledJobs(t: Backend) {
  return await t.run(async (ctx) => await ctx.db.system.query('_scheduled_functions').collect())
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
