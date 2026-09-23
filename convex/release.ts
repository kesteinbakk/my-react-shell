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
 *   pnpm exec convex run --prod release:setCurrentVersion '{"version":"1.4.0","commit":"a1b2c3d"}'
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
    return { version: row.version, commit: row.commit }
  },
})

/** Record the build now being served. Release-time only — never client-reachable. */
export const setCurrentVersion = systemMutation({
  args: { version: v.string(), commit: v.optional(v.string()) },
  handler: async (ctx, { version, commit }) => {
    const existing = await ctx.db.query('releaseMeta').first()
    if (existing === null) {
      await ctx.db.insert('releaseMeta', { version, commit })
    } else {
      await ctx.db.patch(existing._id, { version, commit })
    }
    return { version, commit }
  },
})
