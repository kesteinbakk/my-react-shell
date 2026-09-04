import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'

export default defineSchema({
  /**
   * The build the deployment is currently serving — one row, rewritten on each
   * release. A tab compares its own baked-in build against this to notice that it
   * has been overtaken; nothing else reads or writes it.
   */
  releaseMeta: defineTable({
    /** Package version of the released build, e.g. `1.4.0`. */
    version: v.string(),
    /**
     * Commit the released build was cut from. Optional because it only exists
     * where the build pipeline can supply one — with it, a redeploy of the same
     * version is still recognised as a new build.
     */
    commit: v.optional(v.string()),
  }),
})
