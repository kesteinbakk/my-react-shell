/**
 * PROBES FOR THE GATE BUILDERS — one function per gated builder, so a suite can call
 * the builder itself rather than the helper under it.
 *
 * Nothing in this backend is defined with `memberMutation` or `adminQuery` yet, so
 * without these the builders' wrapper — the `{ ...ctx, user }` hand-off that gives a
 * handler its principal and its database — would have no caller at all.
 * `convex/gatesBehaviour.test.ts` reaches them by name (`test.probes:memberWrite`).
 *
 * THE TWO-DOT FILENAME IS LOAD-BEARING: Convex never bundles a basename with more
 * than one dot, so these public functions exist only under `convex-test` — never on
 * a deployment, and never in `_generated/api.d.ts`.
 */

import { v } from 'convex/values'
import { adminQuery, memberMutation } from './gates'

/**
 * Renames the caller — their own row, the only row a member builder hands over —
 * and returns the id the builder resolved. Reading and then writing through the
 * handler's `ctx.db` is the point: it proves the context the builder assembled is a
 * working mutation context, not only that the gate let the call through.
 */
export const memberWrite = memberMutation({
  args: { name: v.string() },
  returns: v.id('users'),
  handler: async (ctx, { name }) => {
    const row = await ctx.db.get(ctx.user._id)
    if (row === null) throw new Error('memberWrite: the gate handed over a row that is not there')
    await ctx.db.patch(row._id, { name })
    return ctx.user._id
  },
})

/** Returns the id the admin builder resolved, read back through the handler's `ctx.db`. */
export const adminRead = adminQuery({
  args: {},
  returns: v.id('users'),
  handler: async (ctx) => {
    const row = await ctx.db.get(ctx.user._id)
    if (row === null) throw new Error('adminRead: the gate handed over a row that is not there')
    return row._id
  },
})
