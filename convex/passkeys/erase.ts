// A PERSON'S PASSKEY ROWS, ERASED: the credentials, the offer's answer and the session links.
// Called by `memberRemoval.eraseMember`; defines no Convex function. A challenge row bound to
// the person expires within minutes and is swept by the prune.

import type { Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'

/** Delete every passkey row keyed on `userId`; returns how many passkeys went. */
export async function erasePasskeysOf(ctx: MutationCtx, userId: Id<'users'>): Promise<number> {
  const passkeys = await ctx.db
    .query('passkeys')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .collect()
  for (const row of passkeys) await ctx.db.delete(row._id)
  const links = await ctx.db
    .query('passkeySessions')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .collect()
  for (const row of links) await ctx.db.delete(row._id)
  const settings = await ctx.db
    .query('passkeySettings')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .collect()
  for (const row of settings) await ctx.db.delete(row._id)
  return passkeys.length
}
