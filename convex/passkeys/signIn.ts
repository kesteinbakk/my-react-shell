// THE PASSKEY SIGN-IN. Step one, `begin`, mints the `sign_in` challenge the browser signs.
// Step two is `signIn('passkey', { challengeId, response })` through the thin provider in
// `provider.ts`, whose one internal mutation, `verifySignIn`, does all the work in ONE
// transaction:
//
//  1. the caller's key and its failure budget — a capped key is answered as a refusal before
//     anything is spent;
//  2. the challenge is BURNT before anything is verified, and must be a live `sign_in` row of
//     this id whose origin the deployment still admits;
//  3. the passkey is found by `credentialId` (none → `unknown`, the one answer that lets the
//     browser drop a stale credential); the returned `userHandle` must be the stored one — or
//     absent, when the challenge named exactly this passkey;
//  4. the assertion is verified for real, user verification required; a counter that does not
//     advance is refused;
//  5. the membership gate (`signInGateVerdict`), the same one the code door runs;
//  6. only then the `authSessions` row is inserted here, linked to the passkey.
//
// A refusal is a RETURNED verdict, never a throw, so the burn and the failure count commit.
// Every refusal is the same `{ ok: false }`; only `unknown` differs, and it needs a live
// challenge and a credential id nobody but the authenticator holds. No PIN and no second step:
// user verification is the second factor.
//
// `begin` is PUBLIC AND UNAUTHENTICATED by definition — nobody is signed in yet — so it trusts
// its caller for nothing: the origin the client NAMES is accepted only from the deployment's
// list; the challenge is drawn here, in an action, and stored only as its hash; the options
// require user verification and carry an EMPTY `allowCredentials` (usernameless: no per-address
// lookup on a public endpoint) — unless the browser names the passkey it last signed in with,
// which only that browser holds: then the options name that one passkey and the device skips its
// chooser. A call with no IP is refused, never defaulted.

import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Id } from '../_generated/dataModel'
import { publicAction, systemMutation } from '../gates'
import { requestIp } from '../requestIp'
import { signInGateVerdict } from '../signInGate'
import { ipKey } from '../signInIpGuard'
import { admitCeremonyOrigin } from './ceremonyOrigin'
import { burnChallenge, ChallengeInvalid, storeChallenge } from './challenges'
import { failuresCapped, noteFailure, spendMint } from './limits'
import { refuse } from './refusal'
import { SESSION_TOTAL_DURATION_MS } from './store'
import {
  parseAssertion,
  authenticationOptions,
  randomBase64Url,
  responseChallenge,
  toAssertionResponse,
  verifyAssertion,
  type CredentialRef,
} from './verify'

/** A WebAuthn credential id as base64url text: at most 1023 bytes. */
function isCredentialId(value: string): boolean {
  return value.length >= 16 && value.length <= 1366 && /^[A-Za-z0-9_-]+$/.test(value)
}

type Begun = {
  challengeId: Id<'webauthnChallenges'>
  // The options are the library's JSON, opaque on the wire: the browser kit types them on its side,
  // and the library's `type: string` descriptors are the same bytes as the kit's `'public-key'`.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  options: any
}

/** Mint the challenge the browser signs, and its request options. */
export const begin = publicAction({
  args: { origin: v.string(), preferred: v.optional(v.string()) },
  returns: v.object({ challengeId: v.id('webauthnChallenges'), options: v.any() }),
  handler: async (ctx, { origin, preferred }): Promise<Begun> => {
    const admitted = admitCeremonyOrigin(origin)
    if (admitted === null) refuse('passkey_origin_refused')
    const ip = await requestIp(ctx)
    if (ip === null) refuse('passkey_refused')
    const challenge = randomBase64Url()
    const minted: { challengeId: Id<'webauthnChallenges'>; named: CredentialRef | null } =
      await ctx.runMutation(internal.passkeys.signIn.mint, {
        origin: admitted.origin,
        rpId: admitted.rpId,
        challenge,
        ip,
        ...(preferred !== undefined && isCredentialId(preferred) ? { preferred } : {}),
      })
    const options = await authenticationOptions({
      rpId: admitted.rpId,
      challenge,
      ...(minted.named === null ? {} : { allowCredentials: [minted.named] }),
    })
    return { challengeId: minted.challengeId, options }
  },
})

const namedValidator = v.union(
  v.null(),
  v.object({ credentialId: v.string(), transports: v.optional(v.array(v.string())) }),
)

/**
 * Spend one mint from the caller's hour, then store the challenge. `preferred` is the passkey
 * this browser last signed in with: when it is still registered for this relying party the
 * challenge names it. A hint only — verification finds the passkey by the response.
 */
export const mint = systemMutation({
  args: {
    origin: v.string(),
    rpId: v.string(),
    challenge: v.string(),
    ip: v.string(),
    preferred: v.optional(v.string()),
  },
  returns: v.object({ challengeId: v.id('webauthnChallenges'), named: namedValidator }),
  handler: async (ctx, { origin, rpId, challenge, ip, preferred }) => {
    const key = ipKey(ip)
    if (key === null) refuse('passkey_refused')
    await spendMint(ctx, key)
    const passkey =
      preferred === undefined
        ? null
        : await ctx.db
            .query('passkeys')
            .withIndex('by_credential', (q) => q.eq('credentialId', preferred))
            .first()
    const named =
      passkey !== null && passkey.rpId === rpId
        ? { credentialId: passkey.credentialId, transports: passkey.transports }
        : null
    try {
      const { challengeId } = await storeChallenge(ctx, {
        purpose: 'sign_in',
        challenge,
        origin,
        rpId,
        ...(named === null ? {} : { namedCredentialId: named.credentialId }),
      })
      return { challengeId, named }
    } catch (error) {
      if (error instanceof ChallengeInvalid) refuse('passkey_refused')
      throw error
    }
  },
})

const verdictValidator = v.union(
  v.object({ ok: v.literal(true), userId: v.id('users'), sessionId: v.id('authSessions') }),
  v.object({ ok: v.literal(false), unknown: v.boolean() }),
)

export const verifySignIn = systemMutation({
  args: {
    // Opaque on purpose: the provider forwards what the browser sent, and a malformed shape is
    // a counted refusal here, not an argument error that names a field.
    challengeId: v.string(),
    response: v.any(),
    ip: v.string(),
  },
  returns: verdictValidator,
  handler: async (ctx, { challengeId: rawChallengeId, response: rawResponse, ip }) => {
    const key = ipKey(ip)
    if (key === null || (await failuresCapped(ctx, key))) return { ok: false as const, unknown: false }

    /** One refusal: count it against the key, answer. */
    const fail = async (unknown = false) => {
      await noteFailure(ctx, key)
      return { ok: false as const, unknown }
    }

    const response = parseAssertion(rawResponse)
    if (response === null) return await fail()
    const challengeId = ctx.db.normalizeId('webauthnChallenges', rawChallengeId)
    const challenge = responseChallenge(response.response.clientDataJSON)
    if (challengeId === null || challenge === null) return await fail()
    const row = await burnChallenge(ctx, challenge)
    if (row === null || row.purpose !== 'sign_in' || row._id !== challengeId) return await fail()
    const admitted = admitCeremonyOrigin(row.origin)
    if (admitted === null || admitted.rpId !== row.rpId) return await fail()

    const passkey = await ctx.db
      .query('passkeys')
      .withIndex('by_credential', (q) => q.eq('credentialId', response.id))
      .first()
    if (passkey === null) return await fail(true)
    if (passkey.rpId !== row.rpId) return await fail()
    // An authenticator asked for one passkey by id may leave the handle out; only then, and
    // only for that passkey, is its absence accepted.
    const handle = response.response.userHandle
    const handleOk =
      handle === undefined ? row.namedCredentialId === passkey.credentialId : handle === passkey.userHandle
    if (!handleOk) return await fail()

    const verdict = await verifyAssertion(
      toAssertionResponse(response),
      { challenge, origin: row.origin, rpId: row.rpId },
      {
        credentialId: passkey.credentialId,
        publicKey: passkey.publicKey,
        counter: passkey.counter,
      },
    )
    if (!verdict.ok) return await fail()

    // A genuine assertion advances the counter whatever the gate then says.
    const now = Date.now()
    await ctx.db.patch(passkey._id, {
      counter: verdict.newCounter,
      backupState: verdict.backupState,
      lastUsedAt: now,
    })

    // The membership gate — the one the code door runs. A deactivated or erased person
    // signs in by neither door.
    const user = await ctx.db.get(passkey.userId)
    if (user === null || signInGateVerdict(user) !== 'ok') return await fail()

    const sessionId = await ctx.db.insert('authSessions', {
      userId: user._id,
      expirationTime: now + SESSION_TOTAL_DURATION_MS,
    })
    await ctx.db.insert('passkeySessions', { sessionId, passkeyId: passkey._id, userId: user._id })
    return { ok: true as const, userId: user._id, sessionId }
  },
})
