// THE CHALLENGE STORE. A ceremony's challenge is drawn from the CSPRNG in an ACTION
// (randomness for a secret inside a mutation is unfit), handed here as base64url text, and
// stored only as its SHA-256. It is single use: the verifying mutation BURNS it — deletes
// the row — before anything is verified, so a replay, a retry and a half-failed attempt all
// find nothing. A row is bound to its purpose, the session (a registration), the origin and
// the rpID it was minted for.

import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'

/** How long a ceremony's challenge lives — the browser prompt's own timeout. */
export const CHALLENGE_TTL_MS = 2 * 60 * 1000

/** Live registration challenges one session may hold; a further mint replaces the oldest. */
export const CHALLENGES_PER_SESSION = 5

/** The shortest base64url challenge accepted: 32 random bytes. */
const MIN_CHALLENGE_LENGTH = 43
const CHALLENGE_PATTERN = /^[A-Za-z0-9_-]+$/
const SESSION_ROWS_READ = 50

export class ChallengeInvalid extends Error {}

type Common = { challenge: string; origin: string; rpId: string }
export type ChallengeInput = Common &
  (
    | {
        purpose: 'register'
        userId: Id<'users'>
        sessionId: Id<'authSessions'>
        userHandle: string
      }
    | { purpose: 'sign_in'; namedCredentialId?: string }
  )

/** The stored hash of a challenge. */
export async function hashChallenge(challenge: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(challenge))
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

/** Store one challenge in the caller's transaction. Throws `ChallengeInvalid` for one that is not 32 bytes of base64url. */
export async function storeChallenge(
  ctx: MutationCtx,
  input: ChallengeInput,
): Promise<{ challengeId: Id<'webauthnChallenges'>; expiresAt: number }> {
  if (input.challenge.length < MIN_CHALLENGE_LENGTH || !CHALLENGE_PATTERN.test(input.challenge)) {
    throw new ChallengeInvalid()
  }
  const now = Date.now()
  const base = {
    challengeHash: await hashChallenge(input.challenge),
    origin: input.origin,
    rpId: input.rpId,
    expiresAt: now + CHALLENGE_TTL_MS,
  }
  if (input.purpose === 'sign_in') {
    const challengeId = await ctx.db.insert('webauthnChallenges', {
      purpose: 'sign_in',
      ...base,
      ...(input.namedCredentialId === undefined ? {} : { namedCredentialId: input.namedCredentialId }),
    })
    return { challengeId, expiresAt: base.expiresAt }
  }
  await makeRoom(ctx, input.sessionId, now)
  const challengeId = await ctx.db.insert('webauthnChallenges', {
    purpose: 'register',
    ...base,
    userId: input.userId,
    sessionId: input.sessionId,
    userHandle: input.userHandle,
  })
  return { challengeId, expiresAt: base.expiresAt }
}

/** Drop the session's expired rows, then its oldest live ones until one more fits. */
async function makeRoom(ctx: MutationCtx, sessionId: Id<'authSessions'>, now: number): Promise<void> {
  const rows = await ctx.db
    .query('webauthnChallenges')
    .withIndex('by_session', (q) => q.eq('sessionId', sessionId))
    .take(SESSION_ROWS_READ)
  const live: Doc<'webauthnChallenges'>[] = []
  for (const row of rows) {
    if (row.expiresAt <= now) await ctx.db.delete(row._id)
    else live.push(row)
  }
  for (const row of live.slice(0, Math.max(0, live.length - (CHALLENGES_PER_SESSION - 1)))) {
    await ctx.db.delete(row._id)
  }
}

/**
 * BURN a challenge: find the row by the hash of the challenge the response names, DELETE
 * it, and only then hand it back. `null` when there is no such row or it has expired — an
 * expired row is deleted too. The caller checks purpose, session, origin and rpID on the
 * row it gets, and verifies only after this returned.
 */
export async function burnChallenge(
  ctx: MutationCtx,
  challenge: string,
  now: number = Date.now(),
): Promise<Doc<'webauthnChallenges'> | null> {
  const challengeHash = await hashChallenge(challenge)
  const row = await ctx.db
    .query('webauthnChallenges')
    .withIndex('by_hash', (q) => q.eq('challengeHash', challengeHash))
    .first()
  if (row === null) return null
  await ctx.db.delete(row._id)
  return row.expiresAt > now ? row : null
}
