/**
 * Which build the deployment is serving.
 *
 * A tab bakes its own build in at compile time; this is the only thing that can
 * tell it the deployment has moved on beneath it. One row, rewritten per release.
 *
 * Publishing is a **release** step, not something the app does — `setCurrentVersion`
 * is a `systemMutation` (an internal mutation), so no client can reach it; only the
 * CLI or a deploy key can. Wire it into the deploy (see README → "Publishing a release"):
 *
 *   pnpm exec convex run --prod release:setCurrentVersion '{"version":"1.4.0"}'
 */

import { v } from 'convex/values'
import { publicQuery, systemMutation } from './gates'

/**
 * The build a tab should be running. Public and unauthenticated on purpose: a
 * stale tab that crashed *before* signing in still has to be able to learn that a
 * newer build exists and offer the reload out of it.
 *
 * `null` is the known-empty case — no release has been published yet — and the
 * footer treats it as "nothing to compare against", not as version zero.
 */
export const getCurrentVersion = publicQuery({
  args: {},
  handler: async (ctx) => {
    const row = await ctx.db.query('releaseMeta').first()
    if (row === null) return null
    return { version: row.version }
  },
})

/** Record the build now being served. Release-time only — never client-reachable. */
export const setCurrentVersion = systemMutation({
  args: { version: v.string() },
  handler: async (ctx, { version }) => {
    const existing = await ctx.db.query('releaseMeta').first()
    if (existing === null) {
      await ctx.db.insert('releaseMeta', { version })
    } else {
      await ctx.db.patch(existing._id, { version })
    }
    return { version }
  },
})
