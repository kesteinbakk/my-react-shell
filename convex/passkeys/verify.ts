// THE OPTIONS AND VERIFY WRAPPERS. The ONE module that imports `@simplewebauthn/server`,
// so the question «does the library stay out of `convex/auth.ts`'s import graph» has
// a single answer to check.
//
// Nothing here is public, and nothing here reads or writes the database: the
// functions that call it are internal mutations that have already burned the
// challenge and checked purpose, session, origin and rpID against the stored row.
// The wrappers answer with a VERDICT and never throw on what a client sent.

import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server'
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/server'
import { COSEALG, decodeAttestationObject, isoBase64URL } from '@simplewebauthn/server/helpers'
import { v, type Infer } from 'convex/values'

/** ES256 and RS256 only. The library's default adds EdDSA (and, where the runtime
 *  has it, ML-DSA), which needs algorithms the Convex runtime's WebCrypto is not
 *  proved to carry. Registration alone restricts: `verifyAuthenticationResponse`
 *  takes no list, the stored COSE key decides. */
export const SUPPORTED_ALGORITHMS: number[] = [COSEALG.ES256, COSEALG.RS256]

/** How long the browser prompt may stay open: the challenge's own lifetime. */
const CEREMONY_TIMEOUT_MS = 120_000

/** The relying party's display name — a copied project sets its own. */
const RP_NAME = 'my-shell'

/** A credential the options name: excluded at registration, allowed at assertion. */
export interface CredentialRef {
  credentialId: string
  transports?: readonly string[]
}

function refs(list: readonly CredentialRef[]) {
  return list.map((c) => ({
    id: c.credentialId,
    ...(c.transports ? { transports: [...c.transports] } : {}),
  }))
}

// ---------------------------------------------------------------------------
// Random bytes and the wire shape of a response
// ---------------------------------------------------------------------------

/** `bytes` random bytes as base64url text. Called in an ACTION: randomness for a
 *  secret is not drawn inside a mutation. */
export function randomBase64Url(bytes = 32): string {
  return isoBase64URL.fromBuffer(crypto.getRandomValues(new Uint8Array(bytes)))
}

/** A registration response as the browser's `toJSON()` sends it. The client-extension
 *  results and the attachment are accepted and never read. */
export const registrationResponseValidator = v.object({
  id: v.string(),
  rawId: v.string(),
  type: v.literal('public-key'),
  authenticatorAttachment: v.optional(v.string()),
  clientExtensionResults: v.any(),
  response: v.object({
    clientDataJSON: v.string(),
    attestationObject: v.string(),
    authenticatorData: v.optional(v.string()),
    transports: v.optional(v.array(v.string())),
    publicKeyAlgorithm: v.optional(v.number()),
    publicKey: v.optional(v.string()),
  }),
})
export type WireRegistrationResponse = Infer<typeof registrationResponseValidator>

/** The wire response as the library's type. The extension results are not carried. */
export function toRegistrationResponse(wire: WireRegistrationResponse): RegistrationResponseJSON {
  const { response } = wire
  return {
    id: wire.id,
    rawId: wire.rawId,
    type: 'public-key',
    clientExtensionResults: {},
    response: {
      clientDataJSON: response.clientDataJSON,
      attestationObject: response.attestationObject,
      ...(response.authenticatorData === undefined ? {} : { authenticatorData: response.authenticatorData }),
      ...(response.transports === undefined ? {} : { transports: response.transports }),
      ...(response.publicKeyAlgorithm === undefined
        ? {}
        : { publicKeyAlgorithm: response.publicKeyAlgorithm }),
      ...(response.publicKey === undefined ? {} : { publicKey: response.publicKey }),
    },
  }
}

/** An assertion as the browser's `toJSON()` sends it. As for a registration, the
 *  client-extension results and the attachment are accepted and never read. */
export const assertionResponseValidator = v.object({
  id: v.string(),
  rawId: v.string(),
  type: v.literal('public-key'),
  authenticatorAttachment: v.optional(v.string()),
  clientExtensionResults: v.any(),
  response: v.object({
    clientDataJSON: v.string(),
    authenticatorData: v.string(),
    signature: v.string(),
    userHandle: v.optional(v.string()),
  }),
})
export type WireAssertionResponse = Infer<typeof assertionResponseValidator>

const isText = (value: unknown): value is string => typeof value === 'string'

/**
 * The browser's assertion if `raw` has the wire shape, else `null`. Hand-written rather than
 * `validate(assertionResponseValidator, …)` so a malformed shape reaches the sign-in mutation as
 * a COUNTED refusal instead of an argument error that names a field.
 */
export function parseAssertion(raw: unknown): WireAssertionResponse | null {
  if (typeof raw !== 'object' || raw === null) return null
  const body = raw as Record<string, unknown>
  const inner = body.response
  if (typeof inner !== 'object' || inner === null) return null
  const response = inner as Record<string, unknown>
  if (!isText(body.id) || !isText(body.rawId) || body.type !== 'public-key') return null
  if (
    !isText(response.clientDataJSON) ||
    !isText(response.authenticatorData) ||
    !isText(response.signature)
  ) {
    return null
  }
  if (response.userHandle !== undefined && !isText(response.userHandle)) return null
  return {
    id: body.id,
    rawId: body.rawId,
    type: 'public-key',
    clientExtensionResults: {},
    response: {
      clientDataJSON: response.clientDataJSON,
      authenticatorData: response.authenticatorData,
      signature: response.signature,
      ...(response.userHandle === undefined ? {} : { userHandle: response.userHandle }),
    },
  }
}

/** The wire assertion as the library's type. The extension results are not carried. */
export function toAssertionResponse(wire: WireAssertionResponse): AuthenticationResponseJSON {
  const { response } = wire
  return {
    id: wire.id,
    rawId: wire.rawId,
    type: 'public-key',
    clientExtensionResults: {},
    response: {
      clientDataJSON: response.clientDataJSON,
      authenticatorData: response.authenticatorData,
      signature: response.signature,
      ...(response.userHandle === undefined ? {} : { userHandle: response.userHandle }),
    },
  }
}

/**
 * The challenge a response names in its client data, or `null` for client data that is
 * not JSON text carrying one. The row it burns is found by this value's hash; nothing
 * else about the client data is trusted here.
 */
export function responseChallenge(clientDataJSON: string): string | null {
  try {
    const parsed: unknown = JSON.parse(isoBase64URL.toUTF8String(clientDataJSON))
    if (typeof parsed !== 'object' || parsed === null || !('challenge' in parsed)) return null
    return typeof parsed.challenge === 'string' ? parsed.challenge : null
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

/**
 * The creation options: `attestation: "none"`, a DISCOVERABLE credential
 * (`residentKey: "required"`) with user verification required, ES256 and RS256. The
 * challenge and the user handle are base64url text drawn in an action; they reach the
 * browser byte for byte as given.
 */
export async function registrationOptions(input: {
  rpId: string
  challenge: string
  userHandle: string
  userName: string
  userDisplayName: string
  excludeCredentials: readonly CredentialRef[]
  /** `cross-platform` asks for a roaming security key; absent leaves the choice to the browser. */
  attachment?: 'cross-platform'
}): Promise<PublicKeyCredentialCreationOptionsJSON> {
  return await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: input.rpId,
    userName: input.userName,
    userDisplayName: input.userDisplayName,
    userID: isoBase64URL.toBuffer(input.userHandle),
    challenge: isoBase64URL.toBuffer(input.challenge),
    timeout: CEREMONY_TIMEOUT_MS,
    attestationType: 'none',
    excludeCredentials: refs(input.excludeCredentials),
    authenticatorSelection: {
      residentKey: 'required',
      userVerification: 'required',
      ...(input.attachment === undefined ? {} : { authenticatorAttachment: input.attachment }),
    },
    supportedAlgorithmIDs: SUPPORTED_ALGORITHMS,
  })
}

/**
 * The request options. `allowCredentials` stays EMPTY for usernameless sign-in (no
 * per-address lookup on a public endpoint); a ceremony for a known person (signing,
 * a factor change) names their credentials. User verification is required.
 */
export async function authenticationOptions(input: {
  rpId: string
  challenge: string
  allowCredentials?: readonly CredentialRef[]
}): Promise<PublicKeyCredentialRequestOptionsJSON> {
  return await generateAuthenticationOptions({
    rpID: input.rpId,
    challenge: isoBase64URL.toBuffer(input.challenge),
    timeout: CEREMONY_TIMEOUT_MS,
    userVerification: 'required',
    allowCredentials: refs(input.allowCredentials ?? []),
  })
}

// ---------------------------------------------------------------------------
// Verify
// ---------------------------------------------------------------------------

/** What the stored challenge row says the response must carry. */
export interface Expected {
  challenge: string
  origin: string
  rpId: string
}

export interface RegistrationInfo {
  credentialId: string
  publicKey: Uint8Array<ArrayBuffer>
  counter: number
  transports: string[]
  aaguid: string
  backupEligible: boolean
  backupState: boolean
  userVerified: boolean
}

export type RegistrationVerdict =
  { ok: true; info: RegistrationInfo } | { ok: false; reason: 'attestation_refused' | 'refused' }

/** Is the attestation object's format `none`? Decided BEFORE the library sees the
 *  response: a client can send `fmt: "packed"` with `x5c` even under
 *  `attestation: "none"`, and that path loads the X.509 stack and fetches revocation
 *  URLs taken from the certificate. Decoding the object reaches none of it. */
function isNoneAttestation(attestationObject: string): boolean {
  return decodeAttestationObject(isoBase64URL.toBuffer(attestationObject)).get('fmt') === 'none'
}

/**
 * Verify a registration for real: format `none` only (anything else is refused before
 * verification), ES256 or RS256, user presence and verification required, the
 * challenge, origin and rpID as stored. Never throws on a client-supplied response.
 */
export async function verifyRegistration(
  response: RegistrationResponseJSON,
  expected: Expected,
): Promise<RegistrationVerdict> {
  try {
    if (!isNoneAttestation(response.response.attestationObject)) {
      return { ok: false, reason: 'attestation_refused' }
    }
    const verified = await verifyRegistrationResponse({
      response,
      expectedChallenge: expected.challenge,
      expectedOrigin: expected.origin,
      expectedRPID: expected.rpId,
      requireUserPresence: true,
      requireUserVerification: true,
      supportedAlgorithmIDs: SUPPORTED_ALGORITHMS,
    })
    if (!verified.verified) return { ok: false, reason: 'refused' }
    const { credential, aaguid, credentialDeviceType, credentialBackedUp, userVerified } =
      verified.registrationInfo
    // The requirement is on the library call; this is the second look at its answer.
    if (!userVerified) return { ok: false, reason: 'refused' }
    return {
      ok: true,
      info: {
        credentialId: credential.id,
        publicKey: new Uint8Array(credential.publicKey),
        counter: credential.counter,
        transports: [...(credential.transports ?? [])],
        aaguid,
        backupEligible: credentialDeviceType === 'multiDevice',
        backupState: credentialBackedUp,
        userVerified,
      },
    }
  } catch {
    return { ok: false, reason: 'refused' }
  }
}

/** The stored half of a passkey an assertion is checked against. */
export interface StoredCredential {
  credentialId: string
  publicKey: ArrayBuffer | Uint8Array
  counter: number
}

export type AssertionVerdict =
  | { ok: true; newCounter: number; uv: boolean; backupEligible: boolean; backupState: boolean }
  | { ok: false; reason: 'counter_regressed' | 'refused' }

/**
 * Verify an assertion for real: user verification required, challenge, origin and
 * rpID as stored, the signature under the stored key. Never throws on a client-supplied
 * response.
 *
 * THE COUNTER RULE is ours, applied AFTER the signature verified: a stored counter
 * above zero and a new one that does not exceed it is `counter_regressed` — a cloned
 * authenticator, or a replay. A synced passkey that reports 0 every time (stored 0,
 * new 0) passes. The library gets a stored counter of 0 so it never throws on the
 * counter itself, and a regression is therefore reported only for an assertion
 * whose signature is genuine — an unsigned guess cannot raise the event.
 */
export async function verifyAssertion(
  response: AuthenticationResponseJSON,
  expected: Expected,
  stored: StoredCredential,
): Promise<AssertionVerdict> {
  try {
    const verified = await verifyAuthenticationResponse({
      response,
      expectedChallenge: expected.challenge,
      expectedOrigin: expected.origin,
      expectedRPID: expected.rpId,
      credential: {
        id: stored.credentialId,
        publicKey: new Uint8Array(stored.publicKey),
        counter: 0,
      },
      requireUserVerification: true,
    })
    if (!verified.verified) return { ok: false, reason: 'refused' }
    const { newCounter, userVerified, credentialDeviceType, credentialBackedUp } = verified.authenticationInfo
    if (!userVerified) return { ok: false, reason: 'refused' }
    if (stored.counter > 0 && newCounter <= stored.counter) return { ok: false, reason: 'counter_regressed' }
    return {
      ok: true,
      newCounter,
      uv: userVerified,
      backupEligible: credentialDeviceType === 'multiDevice',
      backupState: credentialBackedUp,
    }
  } catch {
    return { ok: false, reason: 'refused' }
  }
}
