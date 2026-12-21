// @vitest-environment edge-runtime
//
// THE PASSKEY SIGN-IN, exercised through `passkeys/signIn.ts`: `begin` as nobody, then
// `verifySignIn` — the one transaction that burns, verifies and decides. Every test is written
// with the input that would SUCCEED were the protection under test missing: a genuine
// assertion, a registered passkey, a live challenge.
//
// NOT EXERCISED: a SUCCESSFUL `auth:signIn`. Minting the tokens signs a JWT with
// `JWT_PRIVATE_KEY`, which this repo does not carry, so the success path is proven at
// `verifySignIn` — where every decision is made — and the `auth:signIn` tests are refusals.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from '../_generated/api'
import { createAuthenticator, type Authenticator } from '../test.authenticator'
import { all, FIXED_NOW, newBackend, refusalOf, useBackendClock, type Backend } from '../test.helpers'
import { FAILURES_PER_IP_PER_HOUR } from './limits'
import { assertion, beginSignIn, enrol, ORIGIN, passkeyEnv, person } from './test.fixtures'

vi.mock('../requestIp', () => ({ requestIp: async () => '203.0.113.7' }))

let restore: () => void
let t: Backend

beforeEach(() => {
  useBackendClock()
  restore = passkeyEnv()
  t = newBackend()
})
afterEach(() => restore())

const IP = '203.0.113.7'

async function holder(opts: Parameters<typeof createAuthenticator>[0] = {}) {
  const who = await person(t, 'are.administrator@example.test')
  const authenticator = createAuthenticator(opts)
  const { done } = await enrol(who, authenticator)
  if (!done.ok) throw new Error('the enrolment was refused')
  return { who, authenticator, passkeyId: done.passkeyId }
}

async function verify(challengeId: string, response: unknown, ip: string = IP) {
  return await t.mutation(internal.passkeys.signIn.verifySignIn, { challengeId, response, ip })
}

async function signIn(authenticator: Authenticator, overrides = {}) {
  const { ceremony, response } = await assertion(t, authenticator, { overrides })
  return { ceremony, response, verdict: await verify(ceremony.challengeId, response) }
}

describe('begin', () => {
  it('mints a usernameless challenge: user verification required, no credentials named', async () => {
    const ceremony = await beginSignIn(t)
    expect(ceremony.options).toMatchObject({
      rpId: 'example.test',
      userVerification: 'required',
      allowCredentials: [],
    })
    const rows = await all(t, 'webauthnChallenges')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ purpose: 'sign_in', origin: ORIGIN, rpId: 'example.test' })
    // Only the hash is stored.
    expect(JSON.stringify(rows[0])).not.toContain(ceremony.options.challenge)
  })

  it('refuses an origin that is not on the deployment’s list', async () => {
    const refusal = await refusalOf(beginSignIn(t, 'https://evil.example.test'))
    expect(refusal.data).toEqual({ code: 'passkey_origin_refused' })
    expect(await all(t, 'webauthnChallenges')).toEqual([])
  })

  it('refuses everything when the deployment lists no origin', async () => {
    delete process.env.PASSKEY_ORIGINS
    expect((await refusalOf(beginSignIn(t))).data).toEqual({ code: 'passkey_origin_refused' })
  })

  it('names the passkey the browser last used when it is registered, and only then', async () => {
    const { authenticator } = await holder()
    const [credentialId] = authenticator.credentialIds()
    const named = await beginSignIn(t, ORIGIN, credentialId)
    expect(named.options.allowCredentials).toMatchObject([{ id: credentialId }])
    const stale = await beginSignIn(t, ORIGIN, 'A'.repeat(43))
    expect(stale.options.allowCredentials).toEqual([])
  })

  it('stops minting at the per-caller budget, without banning', async () => {
    await t.run(async (ctx) => {
      await ctx.db.insert('signInIpCounters', {
        ipKey: `passkey-mint:${IP}`,
        windowStart: Math.floor(FIXED_NOW / 3_600_000) * 3_600_000,
        requests: 300,
      })
    })
    expect((await refusalOf(beginSignIn(t))).data).toEqual({ code: 'passkey_refused' })
    // The next hour is open again.
    vi.setSystemTime(FIXED_NOW + 60 * 60 * 1000)
    await expect(beginSignIn(t)).resolves.toBeTruthy()
  })
})

describe('verifySignIn', () => {
  it('signs the person in: a session linked to the passkey, the counter and last use stored', async () => {
    const { who, authenticator, passkeyId } = await holder({ signCount: 'increment' })
    const sessionsBefore = (await all(t, 'authSessions')).length
    vi.setSystemTime(FIXED_NOW + 1000)
    const { verdict } = await signIn(authenticator)
    expect(verdict).toMatchObject({ ok: true, userId: who.userId })
    const sessions = await all(t, 'authSessions')
    expect(sessions).toHaveLength(sessionsBefore + 1)
    const links = await all(t, 'passkeySessions')
    expect(links).toMatchObject([
      { passkeyId, userId: who.userId, sessionId: verdict.ok ? verdict.sessionId : '' },
    ])
    const [row] = await all(t, 'passkeys')
    expect(row).toMatchObject({ counter: 1, lastUsedAt: FIXED_NOW + 1000 })
  })

  it('spends the challenge: the same response signs in once', async () => {
    const { authenticator } = await holder()
    const first = await signIn(authenticator)
    expect(first.verdict.ok).toBe(true)
    expect(await verify(first.ceremony.challengeId, first.response)).toEqual({ ok: false, unknown: false })
    expect(await all(t, 'authSessions')).toHaveLength(2)
  })

  it('refuses an expired challenge, and burns it', async () => {
    const { authenticator } = await holder()
    const { ceremony, response } = await assertion(t, authenticator)
    vi.setSystemTime(FIXED_NOW + 3 * 60 * 1000)
    expect(await verify(ceremony.challengeId, response)).toEqual({ ok: false, unknown: false })
    expect(await all(t, 'webauthnChallenges')).toEqual([])
  })

  it('refuses a response carried under another challenge id', async () => {
    const { authenticator } = await holder()
    const first = await assertion(t, authenticator)
    const second = await beginSignIn(t)
    expect(await verify(second.challengeId, first.response)).toEqual({ ok: false, unknown: false })
  })

  it('refuses a registration challenge spent as a sign-in one', async () => {
    const { who, authenticator } = await holder()
    const registration = await who.as.action(api.passkeys.enrol.beginRegistration, { origin: ORIGIN })
    // An assertion whose client data names the registration challenge.
    const response = await authenticator.get(
      { challenge: registration.options.challenge, rpId: 'example.test' },
      { origin: ORIGIN },
    )
    expect(await verify(registration.challengeId, response)).toEqual({ ok: false, unknown: false })
  })

  it('answers «unknown» — the one different refusal — for a credential the server never stored', async () => {
    await holder()
    const stranger = createAuthenticator()
    // A credential made elsewhere, for the same relying party.
    await stranger.create(
      {
        challenge: 'c'.repeat(43),
        rp: { id: 'example.test', name: 'x' },
        user: { id: 'u'.repeat(43), name: 'n', displayName: 'n' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      },
      { origin: ORIGIN },
    )
    const { verdict } = await signIn(stranger)
    expect(verdict).toEqual({ ok: false, unknown: true })
  })

  it.each([
    ['without user verification', { userVerified: false }],
    ['under another challenge', { challenge: 'z'.repeat(43) }],
    ['of the wrong ceremony type', { clientDataType: 'webauthn.create' }],
  ])('refuses an assertion %s and creates no session', async (_, overrides) => {
    const { authenticator } = await holder()
    const { verdict } = await signIn(authenticator, overrides)
    expect(verdict).toEqual({ ok: false, unknown: false })
    expect(await all(t, 'authSessions')).toHaveLength(1)
  })

  it('refuses a counter that does not advance', async () => {
    const { authenticator } = await holder()
    await t.run(async (ctx) => {
      const [row] = await ctx.db.query('passkeys').collect()
      await ctx.db.patch(row._id, { counter: 9 })
    })
    const { verdict } = await signIn(authenticator, { signCount: 4 })
    expect(verdict).toEqual({ ok: false, unknown: false })
    expect(await all(t, 'authSessions')).toHaveLength(1)
  })

  it('refuses a user handle that is not the passkey’s', async () => {
    const { authenticator } = await holder()
    await t.run(async (ctx) => {
      const [row] = await ctx.db.query('passkeys').collect()
      await ctx.db.patch(row._id, { userHandle: 'h'.repeat(43) })
    })
    expect((await signIn(authenticator)).verdict).toEqual({ ok: false, unknown: false })
  })

  it('refuses a deactivated person — the same gate the code door runs — after the genuine proof', async () => {
    const { who, authenticator } = await holder()
    await t.mutation(internal.registration.setMemberActive, { userId: who.userId, isActive: false })
    const { verdict } = await signIn(authenticator)
    expect(verdict).toEqual({ ok: false, unknown: false })
    expect(await all(t, 'authSessions')).toHaveLength(1)
  })

  it('refuses an erased person’s passkey: erasing the member removes it', async () => {
    const { who, authenticator } = await holder()
    const counts = await t.mutation(internal.memberRemoval.eraseMember, { userId: who.userId })
    expect(counts.passkeys).toBe(1)
    expect(await all(t, 'passkeys')).toEqual([])
    expect(await all(t, 'passkeySessions')).toEqual([])
    expect(await all(t, 'passkeySettings')).toEqual([])
    expect((await signIn(authenticator)).verdict).toEqual({ ok: false, unknown: true })
  })

  it.each([null, 'text', {}, { id: 'a' }])(
    'counts a malformed response %j as a refusal',
    async (response) => {
      const ceremony = await beginSignIn(t)
      expect(await verify(ceremony.challengeId, response)).toEqual({ ok: false, unknown: false })
      const failures = (await all(t, 'signInIpCounters')).filter((row) =>
        row.ipKey.startsWith('passkey-fail:'),
      )
      expect(failures).toMatchObject([{ ipKey: `passkey-fail:${IP}`, requests: 1 }])
    },
  )

  it('refuses a call with no usable caller address, counting nothing', async () => {
    const ceremony = await beginSignIn(t)
    expect(await verify(ceremony.challengeId, {}, 'not an address')).toEqual({ ok: false, unknown: false })
    const failures = (await all(t, 'signInIpCounters')).filter((row) => row.ipKey.startsWith('passkey-fail:'))
    expect(failures).toEqual([])
  })

  it('caps failures per caller — even a genuine assertion is refused until the hour turns — and never bans', async () => {
    const { authenticator } = await holder()
    // The genuine assertion is made while the key is still open; only its verification is capped.
    const genuine = await assertion(t, authenticator)
    for (let i = 0; i < FAILURES_PER_IP_PER_HOUR; i++) await verify(genuine.ceremony.challengeId, null)
    expect(await verify(genuine.ceremony.challengeId, genuine.response)).toEqual({
      ok: false,
      unknown: false,
    })
    expect((await refusalOf(beginSignIn(t))).data).toEqual({ code: 'passkey_refused' })
    vi.setSystemTime(FIXED_NOW + 60 * 60 * 1000)
    expect((await signIn(authenticator)).verdict.ok).toBe(true)
  })

  it('treats a failure from one caller as nothing to another', async () => {
    const { authenticator } = await holder()
    const ceremony = await beginSignIn(t)
    for (let i = 0; i < FAILURES_PER_IP_PER_HOUR; i++)
      await verify(ceremony.challengeId, null, '198.51.100.9')
    expect((await signIn(authenticator)).verdict.ok).toBe(true)
  })
})

describe('auth:signIn with the passkey provider', () => {
  it.each([
    ['no challenge and no response', {}],
    ['a response that is not an assertion', { challengeId: 'x', response: '{"id":1}' }],
    ['a response that is not JSON', { challengeId: 'x', response: 'nope' }],
  ])('refuses %s with the one refusal code', async (_, params) => {
    const refusal = await refusalOf(t.action(api.auth.signIn, { provider: 'passkey', params }))
    expect(JSON.stringify(refusal.data) + refusal.message).toContain('passkey_refused')
  })

  it('answers «unknown» for a passkey nobody stored, so the browser can drop it', async () => {
    const stranger = createAuthenticator()
    await stranger.create(
      {
        challenge: 'c'.repeat(43),
        rp: { id: 'example.test', name: 'x' },
        user: { id: 'u'.repeat(43), name: 'n', displayName: 'n' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      },
      { origin: ORIGIN },
    )
    const { ceremony, response } = await assertion(t, stranger)
    const refusal = await refusalOf(
      t.action(api.auth.signIn, {
        provider: 'passkey',
        params: { challengeId: ceremony.challengeId, response: JSON.stringify(response) },
      }),
    )
    expect(JSON.stringify(refusal.data) + refusal.message).toContain('passkey_unknown')
  })
})
