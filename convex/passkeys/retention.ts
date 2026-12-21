// THE PASSKEY CHALLENGE PRUNE. Scheduled by `crons.ts`.

import { v } from 'convex/values'
import { internal } from '../_generated/api'
import { systemMutation } from '../gates'

/** Rows deleted per transaction; a fuller page schedules itself again. */
const PAGE = 256

/**
 * Delete passkey ceremony challenges past their lifetime (`challenges.CHALLENGE_TTL_MS`). A
 * `sign_in` challenge is minted by a caller who is not signed in, so a stranger grows this
 * table; every row is dead two minutes after it is written, and a spent one is already gone
 * (`burnChallenge`). The mint budget (`limits.ts`) bounds how fast it grows.
 */
export const prune = systemMutation({
  args: {},
  returns: v.object({ deleted: v.number(), isDone: v.boolean() }),
  handler: async (ctx): Promise<{ deleted: number; isDone: boolean }> => {
    const page = await ctx.db
      .query('webauthnChallenges')
      .withIndex('by_expiry', (q) => q.lte('expiresAt', Date.now()))
      .take(PAGE)
    for (const row of page) await ctx.db.delete(row._id)
    const isDone = page.length < PAGE
    if (!isDone) await ctx.scheduler.runAfter(0, internal.passkeys.retention.prune, {})
    return { deleted: page.length, isDone }
  },
})
