// THE PASSKEY STORE'S SHARED READS AND RULES: a person's passkeys, their own-row check, the
// limits, the name rule and the fresh-sign-in rule. Imported by enrolment, management and the
// sign-in mutation; it defines no Convex function.

import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'

/** Passkeys one person may hold. */
export const MAX_PASSKEYS = 10

/** The longest name a person may give a passkey. */
export const PASSKEY_NAME_MAX = 60

/**
 * How recent the session's sign-in must be to ADD or REMOVE a passkey. An older sign-in
 * proves a device was once unlocked, not that the person is at it now: the person signs in
 * again (with the code or a passkey) and the change goes through.
 */
export const FRESH_SIGN_IN_MS = 15 * 60 * 1000

/** A session's total life — the library's default, which a session minted here must match. */
export const SESSION_TOTAL_DURATION_MS = 30 * 24 * 60 * 60 * 1000

/** A person's passkeys, oldest first. Bounded above the cap so a row over it still shows. */
export async function passkeysOf(ctx: QueryCtx, userId: Id<'users'>): Promise<Doc<'passkeys'>[]> {
  return await ctx.db
    .query('passkeys')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .take(MAX_PASSKEYS * 5)
}

/** The person's own passkey, or `null` for an id that is not theirs or not there. */
export async function ownPasskey(
  ctx: QueryCtx,
  userId: Id<'users'>,
  passkeyId: Id<'passkeys'>,
): Promise<Doc<'passkeys'> | null> {
  const row = await ctx.db.get(passkeyId)
  return row !== null && row.userId === userId ? row : null
}

export async function settingsOf(ctx: QueryCtx, userId: Id<'users'>): Promise<Doc<'passkeySettings'> | null> {
  return await ctx.db
    .query('passkeySettings')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .first()
}

/** A passkey name: trimmed, 1 to {@link PASSKEY_NAME_MAX} characters; `null` when it is neither. */
export function cleanPasskeyName(name: string): string | null {
  const trimmed = name.trim()
  return trimmed.length >= 1 && trimmed.length <= PASSKEY_NAME_MAX ? trimmed : null
}

/** Is the session's sign-in recent enough to change the person's passkeys? */
export function signInIsFresh(session: Doc<'authSessions'>, now: number = Date.now()): boolean {
  return now - session._creationTime <= FRESH_SIGN_IN_MS
}
