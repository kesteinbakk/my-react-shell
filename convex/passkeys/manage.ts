// A PERSON'S OWN PASSKEYS: the list, what the offer needs, a rename, a removal and a
// «Don't ask again» to the offer. Every row touched is the caller's own (`ownPasskey`).
//
// Removing a passkey ends the sessions it signed in (sparing the caller's own) — a person who
// removes a passkey because a device is lost expects that device to be out. It needs a recent
// sign-in, like adding one.

import { getAuthSessionId } from '@convex-dev/auth/server'
import { ConvexError, v } from 'convex/values'
import type { Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { memberMutation, memberQuery } from '../gates'
import { refuse } from './refusal'
import { cleanPasskeyName, ownPasskey, passkeysOf, settingsOf, signInIsFresh } from './store'

/** The caller's passkeys, and which one (if any) the current session signed in with. */
export const myPasskeys = memberQuery({
  args: {},
  returns: v.object({
    passkeys: v.array(
      v.object({
        _id: v.id('passkeys'),
        name: v.string(),
        createdAt: v.number(),
        lastUsedAt: v.union(v.number(), v.null()),
      }),
    ),
    currentSessionPasskeyId: v.union(v.id('passkeys'), v.null()),
  }),
  handler: async (ctx) => {
    const rows = await passkeysOf(ctx, ctx.user._id)
    const sessionId = await getAuthSessionId(ctx)
    const link =
      sessionId === null
        ? null
        : await ctx.db
            .query('passkeySessions')
            .withIndex('by_session', (q) => q.eq('sessionId', sessionId))
            .first()
    return {
      passkeys: rows.map((p) => ({
        _id: p._id,
        name: p.name,
        createdAt: p.createdAt,
        lastUsedAt: p.lastUsedAt ?? null,
      })),
      currentSessionPasskeyId:
        link !== null && rows.some((p) => p._id === link.passkeyId) ? link.passkeyId : null,
    }
  },
})

/**
 * What the browser needs to decide whether the offer is due on this device: a stored
 * «Don't ask again», and the caller's passkey ids (the ids «this device» marks).
 */
export const myPasskeyOffer = memberQuery({
  args: {},
  returns: v.object({ declined: v.boolean(), passkeyIds: v.array(v.id('passkeys')) }),
  handler: async (ctx) => ({
    declined: (await settingsOf(ctx, ctx.user._id)) !== null,
    passkeyIds: (await passkeysOf(ctx, ctx.user._id)).map((p) => p._id),
  }),
})

/** Rename one of the caller's own passkeys. */
export const renamePasskey = memberMutation({
  args: { passkeyId: v.id('passkeys'), name: v.string() },
  returns: v.null(),
  handler: async (ctx, { passkeyId, name }) => {
    const passkey = await ownPasskey(ctx, ctx.user._id, passkeyId)
    if (passkey === null) refuse('passkey_not_found')
    const label = cleanPasskeyName(name)
    if (label === null) refuse('invalid_input')
    await ctx.db.patch(passkey._id, { name: label })
    return null
  },
})

/** End the sessions one passkey signed in, except `spare`; delete their links. */
async function endPasskeySessions(
  ctx: MutationCtx,
  passkeyId: Id<'passkeys'>,
  spare: Id<'authSessions'>,
): Promise<void> {
  const links = await ctx.db
    .query('passkeySessions')
    .withIndex('by_passkey', (q) => q.eq('passkeyId', passkeyId))
    .collect()
  for (const link of links) {
    if (link.sessionId !== spare) {
      const tokens = await ctx.db
        .query('authRefreshTokens')
        .withIndex('sessionId', (q) => q.eq('sessionId', link.sessionId))
        .collect()
      for (const token of tokens) await ctx.db.delete(token._id)
      if ((await ctx.db.get(link.sessionId)) !== null) await ctx.db.delete(link.sessionId)
    }
    await ctx.db.delete(link._id)
  }
}

/** Remove one of the caller's own passkeys, at once: the sessions it signed in end. */
export const removePasskey = memberMutation({
  args: { passkeyId: v.id('passkeys') },
  returns: v.null(),
  handler: async (ctx, { passkeyId }) => {
    const passkey = await ownPasskey(ctx, ctx.user._id, passkeyId)
    if (passkey === null) refuse('passkey_not_found')
    const sessionId = await getAuthSessionId(ctx)
    const session = sessionId === null ? null : await ctx.db.get(sessionId)
    if (sessionId === null || session === null) throw new ConvexError({ code: 'not_signed_in' })
    if (!signInIsFresh(session)) refuse('passkey_fresh_sign_in_required')
    await endPasskeySessions(ctx, passkey._id, sessionId)
    await ctx.db.delete(passkey._id)
    return null
  },
})

/**
 * «Don't ask again»: the offer never comes again, on any device. «Not now» calls nothing.
 * A second call changes nothing.
 */
export const answerPasskeyOffer = memberMutation({
  args: { never: v.literal(true) },
  returns: v.null(),
  handler: async (ctx) => {
    if ((await settingsOf(ctx, ctx.user._id)) !== null) return null
    await ctx.db.insert('passkeySettings', { userId: ctx.user._id, offerDeclinedAt: Date.now() })
    return null
  },
})
