// The options and verify wrappers: the real `@simplewebauthn/server` verify accepts the software
// authenticator and refuses what it must, and the wrappers answer with a verdict, never a throw.

import { describe, expect, it } from 'vitest'
import { createAuthenticator, toBase64Url, type CreationOptions } from '../test.authenticator'
import {
  authenticationOptions,
  parseAssertion,
  registrationOptions,
  verifyAssertion,
  verifyRegistration,
  type Expected,
} from './verify'

const RP_ID = 'example.test'
const ORIGIN = 'https://app.example.test'
const random = () => toBase64Url(crypto.getRandomValues(new Uint8Array(32)))

async function made(opts: Parameters<typeof createAuthenticator>[0] = {}, overrides = {}) {
  const authenticator = createAuthenticator(opts)
  const challenge = random()
  const options = await registrationOptions({
    rpId: RP_ID,
    challenge,
    userHandle: random(),
    userName: 'are.administrator@example.test',
    userDisplayName: 'Are Administrator',
    excludeCredentials: [],
  })
  const response = await authenticator.create(
    options as unknown as CreationOptions,
    { origin: ORIGIN },
    overrides,
  )
  const expected: Expected = { challenge, origin: ORIGIN, rpId: RP_ID }
  return { authenticator, response, expected }
}

async function registered(opts: Parameters<typeof createAuthenticator>[0] = {}) {
  const r = await made(opts)
  const verdict = await verifyRegistration(r.response, r.expected)
  if (!verdict.ok) throw new Error('the registration did not verify')
  return { ...r, info: verdict.info }
}

async function asserted(
  authenticator: ReturnType<typeof createAuthenticator>,
  overrides: Parameters<ReturnType<typeof createAuthenticator>['get']>[2] = {},
) {
  const challenge = random()
  const options = await authenticationOptions({ rpId: RP_ID, challenge })
  const response = await authenticator.get(options, { origin: ORIGIN }, overrides)
  return { response, expected: { challenge, origin: ORIGIN, rpId: RP_ID } satisfies Expected }
}

describe('the options', () => {
  it('ask for a discoverable credential, user verification and ES256 + RS256 only', async () => {
    const options = await registrationOptions({
      rpId: RP_ID,
      challenge: random(),
      userHandle: random(),
      userName: 'a@example.test',
      userDisplayName: 'A',
      excludeCredentials: [],
    })
    expect(options.attestation).toBe('none')
    expect(options.authenticatorSelection).toMatchObject({
      residentKey: 'required',
      userVerification: 'required',
    })
    expect(options.pubKeyCredParams.map((p) => p.alg).sort()).toEqual([-257, -7])
  })

  it('leave allowCredentials empty for a usernameless sign-in', async () => {
    const options = await authenticationOptions({ rpId: RP_ID, challenge: random() })
    expect(options.allowCredentials).toEqual([])
    expect(options.userVerification).toBe('required')
  })
})

describe('verifyRegistration', () => {
  it('accepts an honest registration and reports the stored half', async () => {
    const { info } = await registered()
    expect(info.credentialId).toBeTruthy()
    expect(info.publicKey.byteLength).toBeGreaterThan(0)
    expect(info.userVerified).toBe(true)
  })

  it.each([
    ['another challenge', { challenge: 'x'.repeat(43) }, undefined],
    ['the wrong ceremony type', { clientDataType: 'webauthn.get' }, undefined],
    ['another origin', undefined, { origin: 'https://evil.example.test' }],
    ['another rpID', undefined, { rpId: 'other.test' }],
  ] as const)('refuses %s', async (_, overrides, expectedOverride) => {
    const r = await made({}, overrides ?? {})
    const verdict = await verifyRegistration(r.response, { ...r.expected, ...expectedOverride })
    expect(verdict).toEqual({ ok: false, reason: 'refused' })
  })

  it('refuses an attestation format other than none, before the library sees it', async () => {
    const r = await made({}, { fmt: 'packed' })
    expect(await verifyRegistration(r.response, r.expected)).toEqual({
      ok: false,
      reason: 'attestation_refused',
    })
  })

  it('refuses a registration without user verification', async () => {
    const r = await made({ userVerified: false })
    expect(await verifyRegistration(r.response, r.expected)).toEqual({ ok: false, reason: 'refused' })
  })

  it('answers a verdict, never a throw, for garbage', async () => {
    const r = await made()
    const broken = { ...r.response, response: { ...r.response.response, attestationObject: 'not-cbor' } }
    expect((await verifyRegistration(broken, r.expected)).ok).toBe(false)
  })
})

describe('verifyAssertion', () => {
  it('accepts an honest assertion and answers the new counter', async () => {
    const { authenticator, info } = await registered({ signCount: 'increment' })
    const { response, expected } = await asserted(authenticator)
    const verdict = await verifyAssertion(response, expected, { ...info, counter: 0 })
    expect(verdict).toMatchObject({ ok: true, newCounter: 1, uv: true })
  })

  it('refuses a signature under another key', async () => {
    const { info } = await registered()
    const other = await registered()
    const { response, expected } = await asserted(other.authenticator)
    const verdict = await verifyAssertion(response, expected, { ...info, counter: 0 })
    expect(verdict).toEqual({ ok: false, reason: 'refused' })
  })

  it.each([
    ['another challenge', { challenge: 'y'.repeat(43) }, undefined],
    ['the wrong ceremony type', { clientDataType: 'webauthn.create' }, undefined],
    ['without user verification', { userVerified: false }, undefined],
    ['another origin', undefined, { origin: 'https://evil.example.test' }],
    ['another rpID', undefined, { rpId: 'other.test' }],
  ] as const)('refuses an assertion %s', async (_, overrides, expectedOverride) => {
    const { authenticator, info } = await registered()
    const { response, expected } = await asserted(authenticator, overrides)
    const verdict = await verifyAssertion(
      response,
      { ...expected, ...expectedOverride },
      { ...info, counter: 0 },
    )
    expect(verdict).toEqual({ ok: false, reason: 'refused' })
  })

  it('refuses a counter that does not advance — and lets a synced passkey that always reports 0 through', async () => {
    const { authenticator, info } = await registered()
    const { response, expected } = await asserted(authenticator, { signCount: 3 })
    expect(await verifyAssertion(response, expected, { ...info, counter: 5 })).toEqual({
      ok: false,
      reason: 'counter_regressed',
    })
    const zero = await asserted(authenticator)
    expect(await verifyAssertion(zero.response, zero.expected, { ...info, counter: 0 })).toMatchObject({
      ok: true,
    })
  })
})

describe('parseAssertion', () => {
  it('keeps the wire fields and drops the rest', async () => {
    const { authenticator } = await registered()
    const { response } = await asserted(authenticator)
    expect(parseAssertion({ ...response, extra: 1 })).toMatchObject({ id: response.id, type: 'public-key' })
  })

  it.each([null, 'text', 42, {}, { id: 'a' }, { id: 'a', rawId: 'a', type: 'public-key', response: {} }])(
    'is null for %j',
    (raw) => {
      expect(parseAssertion(raw)).toBeNull()
    },
  )
})
