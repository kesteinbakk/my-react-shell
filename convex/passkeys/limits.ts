// THE PASSKEY SIGN-IN'S OWN LIMITS. They REFUSE and never BAN: a mint budget per caller key, and
// a refusal while the key's failed verifications are capped. A passkey sign-in has no guessable
// secret, so nothing here locks a person out beyond the hour; the e-mail-code door is untouched.
//
// Counted on `signInIpCounters` (one row per key per hour), keyed apart from the code door by a
// prefix, so the existing per-IP prune (`crons.pruneSignInIpCounters`) retires every row.

import type { MutationCtx, QueryCtx } from '../_generated/server'
import { attemptWindowStart } from '../signInGate'
import { refuse } from './refusal'

/** Challenges one caller key may mint in an hour. */
export const MINTS_PER_IP_PER_HOUR = 300
/** Failed verifications one caller key may make in an hour. */
export const FAILURES_PER_IP_PER_HOUR = 30

const mintKey = (ipKey: string) => `passkey-mint:${ipKey}`
const failKey = (ipKey: string) => `passkey-fail:${ipKey}`

async function counterRow(ctx: QueryCtx, key: string, now: number) {
  return await ctx.db
    .query('signInIpCounters')
    .withIndex('by_ip_window', (q) => q.eq('ipKey', key).eq('windowStart', attemptWindowStart(now)))
    .first()
}

async function bump(ctx: MutationCtx, key: string, now: number, ceiling?: number): Promise<boolean> {
  const row = await counterRow(ctx, key, now)
  if (row === null) {
    await ctx.db.insert('signInIpCounters', {
      ipKey: key,
      windowStart: attemptWindowStart(now),
      requests: 1,
    })
    return true
  }
  if (ceiling !== undefined && row.requests >= ceiling) return false
  await ctx.db.patch(row._id, { requests: row.requests + 1 })
  return true
}

/** Has this key used the hour's failed verifications? */
export async function failuresCapped(
  ctx: QueryCtx,
  ipKey: string,
  now: number = Date.now(),
): Promise<boolean> {
  const row = await counterRow(ctx, failKey(ipKey), now)
  return row !== null && row.requests >= FAILURES_PER_IP_PER_HOUR
}

/** Count one failed verification against the key. */
export async function noteFailure(ctx: MutationCtx, ipKey: string, now: number = Date.now()): Promise<void> {
  await bump(ctx, failKey(ipKey), now)
}

/**
 * Spend one mint from the key's hour. Refuses (`passkey_refused`, before anything is written)
 * once the hour is used up, or while the key's failures are capped.
 */
export async function spendMint(ctx: MutationCtx, ipKey: string, now: number = Date.now()): Promise<void> {
  if (await failuresCapped(ctx, ipKey, now)) refuse('passkey_refused')
  if (!(await bump(ctx, mintKey(ipKey), now, MINTS_PER_IP_PER_HOUR))) refuse('passkey_refused')
}
