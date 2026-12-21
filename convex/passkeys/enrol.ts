// ADDING A PASSKEY. One public action and one internal mutation to begin, one member mutation to
// finish.
//
// - `beginRegistration` draws the challenge and the passkey's user handle in the action
//   (randomness for a secret is not drawn in a mutation), and hands them to `startRegistration`,
//   which decides in one transaction whether this session may add a way in: the sign-in must be
//   at most `FRESH_SIGN_IN_MS` old, or the person signs in again first. The action itself only
//   refuses a caller with no identity; the member gate is the mutation's (`requireMember`).
// - `finishRegistration` burns the challenge, checks it against the session, purpose, origin and
//   rpID, verifies for real and writes the passkey in one transaction. A refusal is ANSWERED, not
//   thrown, so the burn commits: a failed attempt leaves no challenge to retry with.

import { getAuthSessionId } from '@convex-dev/auth/server'
import { ConvexError, v, type Infer } from 'convex/values'
import { internal } from '../_generated/api'
import type { Id } from '../_generated/dataModel'
import { memberMutation, publicAction, requireMember, systemMutation } from '../gates'
import { admitCeremonyOrigin } from './ceremonyOrigin'
import { burnChallenge, ChallengeInvalid, storeChallenge } from './challenges'
import { refuse } from './refusal'
import { cleanPasskeyName, MAX_PASSKEYS, passkeysOf, signInIsFresh } from './store'
import {
  randomBase64Url,
  registrationOptions,
  registrationResponseValidator,
  responseChallenge,
  toRegistrationResponse,
  verifyRegistration,
} from './verify'

const beginResult = v.object({
  challengeId: v.id('webauthnChallenges'),
  userName: v.string(),
  displayName: v.string(),
  exclude: v.array(v.object({ credentialId: v.string(), transports: v.array(v.string()) })),
})

const finishRefusal = v.union(
  v.literal('passkey_challenge_invalid'),
  v.literal('passkey_origin_refused'),
  v.literal('passkey_attestation_refused'),
  v.literal('passkey_refused'),
  v.literal('passkey_duplicate'),
  v.literal('passkey_limit_reached'),
  v.literal('invalid_input'),
)

const finishResult = v.union(
  v.object({ ok: v.literal(true), passkeyId: v.id('passkeys') }),
  v.object({ ok: v.literal(false), code: finishRefusal }),
)
type FinishResult = Infer<typeof finishResult>
type BeginResult = Infer<typeof beginResult>
type Ceremony = {
  challengeId: Id<'webauthnChallenges'>
  // The options are the library's JSON, opaque on the wire (see `signIn.ts`).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  options: any
}

/**
 * Begin an enrolment: the creation options for this person, with their own passkeys excluded so
 * one authenticator is not registered twice. `attachment: 'cross-platform'` asks for a security
 * key or a phone instead of this device.
 */
export const beginRegistration = publicAction({
  args: { origin: v.string(), attachment: v.optional(v.literal('cross-platform')) },
  returns: v.object({ challengeId: v.id('webauthnChallenges'), options: v.any() }),
  handler: async (ctx, { origin, attachment }): Promise<Ceremony> => {
    if ((await ctx.auth.getUserIdentity()) === null) throw new ConvexError({ code: 'not_signed_in' })
    const admitted = admitCeremonyOrigin(origin)
    if (admitted === null) refuse('passkey_origin_refused')
    const challenge = randomBase64Url()
    const userHandle = randomBase64Url()
    const started: BeginResult = await ctx.runMutation(internal.passkeys.enrol.startRegistration, {
      origin: admitted.origin,
      rpId: admitted.rpId,
      challenge,
      userHandle,
    })
    const options = await registrationOptions({
      rpId: admitted.rpId,
      challenge,
      userHandle,
      userName: started.userName,
      userDisplayName: started.displayName,
      excludeCredentials: started.exclude,
      ...(attachment === undefined ? {} : { attachment }),
    })
    return { challengeId: started.challengeId, options }
  },
})

/** The person and session are the caller's own (`requireMember`, `getAuthSessionId`); nothing is an argument. */
export const startRegistration = systemMutation({
  args: { origin: v.string(), rpId: v.string(), challenge: v.string(), userHandle: v.string() },
  returns: beginResult,
  handler: async (ctx, args): Promise<BeginResult> => {
    const user = await requireMember(ctx)
    const sessionId = await getAuthSessionId(ctx)
    const session = sessionId === null ? null : await ctx.db.get(sessionId)
    if (sessionId === null || session === null) throw new ConvexError({ code: 'not_signed_in' })
    if (!signInIsFresh(session)) refuse('passkey_fresh_sign_in_required')
    const held = await passkeysOf(ctx, user._id)
    if (held.length >= MAX_PASSKEYS) refuse('passkey_limit_reached')
    let challengeId: Id<'webauthnChallenges'>
    try {
      ;({ challengeId } = await storeChallenge(ctx, {
        purpose: 'register',
        challenge: args.challenge,
        origin: args.origin,
        rpId: args.rpId,
        userId: user._id,
        sessionId,
        userHandle: args.userHandle,
      }))
    } catch (error) {
      if (error instanceof ChallengeInvalid) refuse('passkey_challenge_invalid')
      throw error
    }
    return {
      challengeId,
      userName: user.email,
      displayName: user.name ?? user.email,
      exclude: held.map((p) => ({ credentialId: p.credentialId, transports: p.transports })),
    }
  },
})

/**
 * Burn, check, verify, write — one transaction. The challenge is burnt first and a refusal is
 * answered, never thrown, so the burn commits. The row must be this person's, this session's, a
 * `register` one, and the one `begin` named; its origin and rpID are re-admitted by the
 * deployment's own list; verification then pins the browser-reported origin and rpID to the row.
 */
export const finishRegistration = memberMutation({
  args: {
    challengeId: v.id('webauthnChallenges'),
    response: registrationResponseValidator,
    name: v.optional(v.string()),
  },
  returns: finishResult,
  handler: async (ctx, { challengeId, response, name }): Promise<FinishResult> => {
    const refused = (code: Infer<typeof finishRefusal>): FinishResult => ({ ok: false, code })
    const sessionId = await getAuthSessionId(ctx)
    if (sessionId === null) throw new ConvexError({ code: 'not_signed_in' })

    const challenge = responseChallenge(response.response.clientDataJSON)
    if (challenge === null) return refused('passkey_challenge_invalid')
    const row = await burnChallenge(ctx, challenge)
    if (
      row === null ||
      row.purpose !== 'register' ||
      row._id !== challengeId ||
      row.userId !== ctx.user._id ||
      row.sessionId !== sessionId
    ) {
      return refused('passkey_challenge_invalid')
    }
    const admitted = admitCeremonyOrigin(row.origin)
    if (admitted === null || admitted.rpId !== row.rpId) return refused('passkey_origin_refused')

    const held = await passkeysOf(ctx, ctx.user._id)
    if (held.length >= MAX_PASSKEYS) return refused('passkey_limit_reached')
    const label = name === undefined ? `Passkey ${held.length + 1}` : cleanPasskeyName(name)
    if (label === null) return refused('invalid_input')

    const verdict = await verifyRegistration(toRegistrationResponse(response), {
      challenge,
      origin: row.origin,
      rpId: row.rpId,
    })
    if (!verdict.ok) {
      return refused(
        verdict.reason === 'attestation_refused' ? 'passkey_attestation_refused' : 'passkey_refused',
      )
    }
    const { info } = verdict
    const known = await ctx.db
      .query('passkeys')
      .withIndex('by_credential', (q) => q.eq('credentialId', info.credentialId))
      .first()
    if (known !== null) return refused('passkey_duplicate')

    const now = Date.now()
    const passkeyId = await ctx.db.insert('passkeys', {
      userId: ctx.user._id,
      credentialId: info.credentialId,
      publicKey: info.publicKey.buffer,
      userHandle: row.userHandle,
      rpId: row.rpId,
      counter: info.counter,
      transports: info.transports,
      aaguid: info.aaguid,
      backupEligible: info.backupEligible,
      backupState: info.backupState,
      name: label,
      createdAt: now,
      createdSessionId: sessionId,
    })
    const settings = await ctx.db
      .query('passkeySettings')
      .withIndex('by_user', (q) => q.eq('userId', ctx.user._id))
      .first()
    if (settings === null) {
      await ctx.db.insert('passkeySettings', {
        userId: ctx.user._id,
        offerAnswer: 'accepted',
        offerAnsweredAt: now,
      })
    } else {
      await ctx.db.patch(settings._id, { offerAnswer: 'accepted', offerAnsweredAt: now })
    }
    return { ok: true, passkeyId }
  },
})
