// @vitest-environment edge-runtime
//
// ADDING AND MANAGING PASSKEYS — `passkeys/enrol.ts` and `passkeys/manage.ts`. A registration is
// made by the software authenticator against the real options and verified by the real library.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from '../_generated/api'
import { createAuthenticator, type CreationOptions } from '../test.authenticator'
import {
  all,
  FIXED_NOW,
  newBackend,
  refusalOf,
  signedInAs,
  useBackendClock,
  type Backend,
} from '../test.helpers'
import { CHALLENGES_PER_SESSION } from './challenges'
import { FRESH_SIGN_IN_MS, MAX_PASSKEYS } from './store'
import { beginSignIn, enrol, ORIGIN, passkeyEnv, person } from './test.fixtures'

vi.mock('../requestIp', () => ({ requestIp: async () => '203.0.113.7' }))

let restore: () => void
let t: Backend

beforeEach(() => {
  useBackendClock()
  restore = passkeyEnv()
  t = newBackend()
})
afterEach(() => restore())

const EMAIL = 'are.administrator@example.test'

describe('beginRegistration', () => {
  it('names the person for the passkey and excludes the ones they already hold', async () => {
    const who = await person(t, EMAIL)
    const first = await enrol(who)
    const ceremony = await who.as.action(api.passkeys.enrol.beginRegistration, { origin: ORIGIN })
    const options = ceremony.options as CreationOptions & { user: { name: string } }
    expect(options.user.name).toBe(EMAIL)
    expect(options.excludeCredentials).toMatchObject([{ id: first.response.id }])
    expect(options).toMatchObject({ attestation: 'none', rp: { id: 'example.test' } })
  })

  it('asks for a roaming key when told to', async () => {
    const who = await person(t, EMAIL)
    const ceremony = await who.as.action(api.passkeys.enrol.beginRegistration, {
      origin: ORIGIN,
      attachment: 'cross-platform',
    })
    expect(ceremony.options.authenticatorSelection.authenticatorAttachment).toBe('cross-platform')
  })

  it('refuses a caller who is not signed in', async () => {
    const refusal = await refusalOf(t.action(api.passkeys.enrol.beginRegistration, { origin: ORIGIN }))
    expect(refusal.data).toEqual({ code: 'not_signed_in' })
    expect(await all(t, 'webauthnChallenges')).toEqual([])
  })

  it('refuses a deactivated person even with a live token', async () => {
    const who = await person(t, EMAIL)
    await t.mutation(internal.registration.setMemberActive, { userId: who.userId, isActive: false })
    const refusal = await refusalOf(who.as.action(api.passkeys.enrol.beginRegistration, { origin: ORIGIN }))
    expect(refusal.data).toEqual({ code: 'not_active' })
  })

  it('refuses an origin that is not on the deployment’s list', async () => {
    const who = await person(t, EMAIL)
    const refusal = await refusalOf(
      who.as.action(api.passkeys.enrol.beginRegistration, { origin: 'https://evil.example.test' }),
    )
    expect(refusal.data).toEqual({ code: 'passkey_origin_refused' })
  })

  it('needs a recent sign-in', async () => {
    const who = await person(t, EMAIL)
    vi.setSystemTime(FIXED_NOW + FRESH_SIGN_IN_MS + 1000)
    const refusal = await refusalOf(who.as.action(api.passkeys.enrol.beginRegistration, { origin: ORIGIN }))
    expect(refusal.data).toEqual({ code: 'passkey_fresh_sign_in_required' })
    // A sign-in made now is recent again.
    const again = await signedInAs(t, who.userId)
    await expect(again.action(api.passkeys.enrol.beginRegistration, { origin: ORIGIN })).resolves.toBeTruthy()
  })

  it('refuses a person who already holds the most passkeys', async () => {
    const who = await person(t, EMAIL)
    await enrol(who)
    await t.run(async (ctx) => {
      const [row] = await ctx.db.query('passkeys').collect()
      const { _id, _creationTime, ...rest } = row
      for (let i = 1; i < MAX_PASSKEYS; i++)
        await ctx.db.insert('passkeys', { ...rest, credentialId: `filler-${i}` })
    })
    const refusal = await refusalOf(who.as.action(api.passkeys.enrol.beginRegistration, { origin: ORIGIN }))
    expect(refusal.data).toEqual({ code: 'passkey_limit_reached' })
  })

  it('keeps a session to a few live challenges, dropping the oldest', async () => {
    const who = await person(t, EMAIL)
    for (let i = 0; i < CHALLENGES_PER_SESSION + 3; i++) {
      await who.as.action(api.passkeys.enrol.beginRegistration, { origin: ORIGIN })
    }
    expect(await all(t, 'webauthnChallenges')).toHaveLength(CHALLENGES_PER_SESSION)
  })
})

describe('finishRegistration', () => {
  it('stores the passkey, no answer to the offer, and spends the challenge', async () => {
    const who = await person(t, EMAIL)
    const { done, response } = await enrol(who, undefined, { name: '  My laptop ' })
    expect(done.ok).toBe(true)
    const [row] = await all(t, 'passkeys')
    expect(row).toMatchObject({
      userId: who.userId,
      credentialId: response.id,
      rpId: 'example.test',
      name: 'My laptop',
      counter: 0,
    })
    expect(row.publicKey.byteLength).toBeGreaterThan(0)
    expect(await all(t, 'passkeySettings')).toEqual([])
    expect(await all(t, 'webauthnChallenges')).toEqual([])
  })

  it('names an unnamed passkey by its place in the list', async () => {
    const who = await person(t, EMAIL)
    await enrol(who)
    await enrol(who)
    expect((await all(t, 'passkeys')).map((p) => p.name)).toEqual(['Passkey 1', 'Passkey 2'])
  })

  it('answers a replay with a refusal, and stores nothing twice', async () => {
    const who = await person(t, EMAIL)
    const first = await enrol(who)
    const replay = await who.as.mutation(api.passkeys.enrol.finishRegistration, {
      challengeId: first.ceremony.challengeId,
      response: first.response,
    })
    expect(replay).toEqual({ ok: false, code: 'passkey_challenge_invalid' })
    expect(await all(t, 'passkeys')).toHaveLength(1)
  })

  it('refuses a challenge begun in another session, and burns it', async () => {
    const who = await person(t, EMAIL)
    const other = await signedInAs(t, who.userId)
    const authenticator = createAuthenticator()
    const ceremony = await who.as.action(api.passkeys.enrol.beginRegistration, { origin: ORIGIN })
    const response = await authenticator.create(ceremony.options as CreationOptions, { origin: ORIGIN })
    const done = await other.mutation(api.passkeys.enrol.finishRegistration, {
      challengeId: ceremony.challengeId,
      response,
    })
    expect(done).toEqual({ ok: false, code: 'passkey_challenge_invalid' })
    // Burnt: the owner's session cannot finish it now either.
    expect(
      await who.as.mutation(api.passkeys.enrol.finishRegistration, {
        challengeId: ceremony.challengeId,
        response,
      }),
    ).toEqual({ ok: false, code: 'passkey_challenge_invalid' })
    expect(await all(t, 'passkeys')).toEqual([])
  })

  it('refuses a challenge begun by another person', async () => {
    const are = await person(t, EMAIL)
    const eva = await person(t, 'eva.evaluerer@example.test')
    const ceremony = await are.as.action(api.passkeys.enrol.beginRegistration, { origin: ORIGIN })
    const response = await createAuthenticator().create(ceremony.options as CreationOptions, {
      origin: ORIGIN,
    })
    expect(
      await eva.as.mutation(api.passkeys.enrol.finishRegistration, {
        challengeId: ceremony.challengeId,
        response,
      }),
    ).toEqual({ ok: false, code: 'passkey_challenge_invalid' })
  })

  it('refuses a challenge that expired', async () => {
    const who = await person(t, EMAIL)
    const authenticator = createAuthenticator()
    const ceremony = await who.as.action(api.passkeys.enrol.beginRegistration, { origin: ORIGIN })
    const response = await authenticator.create(ceremony.options as CreationOptions, { origin: ORIGIN })
    vi.setSystemTime(FIXED_NOW + 3 * 60 * 1000)
    const done = await who.as.mutation(api.passkeys.enrol.finishRegistration, {
      challengeId: ceremony.challengeId,
      response,
    })
    expect(done).toEqual({ ok: false, code: 'passkey_challenge_invalid' })
  })

  it.each([
    ['an attestation format other than none', { fmt: 'packed' }, 'passkey_attestation_refused'],
    ['no user verification', { userVerified: false }, 'passkey_refused'],
    ['the wrong ceremony type', { clientDataType: 'webauthn.get' }, 'passkey_refused'],
    ['another challenge', { challenge: 'q'.repeat(43) }, 'passkey_challenge_invalid'],
  ] as const)('refuses %s', async (_, overrides, code) => {
    const who = await person(t, EMAIL)
    const { done } = await enrol(who, undefined, { overrides })
    expect(done).toEqual({ ok: false, code })
    expect(await all(t, 'passkeys')).toEqual([])
  })

  it('refuses a credential that is already registered', async () => {
    const who = await person(t, EMAIL)
    const first = await enrol(who)
    // The same credential id made again: an authenticator that ignores exclusion.
    const ceremony = await who.as.action(api.passkeys.enrol.beginRegistration, { origin: ORIGIN })
    const response = { ...first.response }
    const done = await who.as.mutation(api.passkeys.enrol.finishRegistration, {
      challengeId: ceremony.challengeId,
      response,
    })
    expect(done.ok).toBe(false)
    expect(await all(t, 'passkeys')).toHaveLength(1)
  })

  it('refuses a name that is empty or too long', async () => {
    const who = await person(t, EMAIL)
    expect((await enrol(who, undefined, { name: '   ' })).done).toEqual({ ok: false, code: 'invalid_input' })
    expect((await enrol(who, undefined, { name: 'x'.repeat(61) })).done).toEqual({
      ok: false,
      code: 'invalid_input',
    })
  })
})

describe('the person’s own passkeys', () => {
  it('lists only the caller’s, and marks the one the current session signed in with', async () => {
    const who = await person(t, EMAIL)
    const other = await person(t, 'eva.evaluerer@example.test')
    await enrol(who)
    await enrol(other)
    expect(await who.as.query(api.passkeys.manage.myPasskeys, {})).toMatchObject({
      passkeys: [{ name: 'Passkey 1', lastUsedAt: null }],
      currentSessionPasskeyId: null,
    })
    // A session the passkey signed in lists it as «this device»; the person's other session does not.
    const sessionId = await t.run(async (ctx) => {
      const id = await ctx.db.insert('authSessions', {
        userId: who.userId,
        expirationTime: Date.now() + 1000,
      })
      const [row] = await ctx.db
        .query('passkeys')
        .withIndex('by_user', (q) => q.eq('userId', who.userId))
        .collect()
      await ctx.db.insert('passkeySessions', { sessionId: id, passkeyId: row._id, userId: who.userId })
      return id
    })
    const viaPasskey = t.withIdentity({ subject: `${who.userId}|${sessionId}` })
    const listed = await viaPasskey.query(api.passkeys.manage.myPasskeys, {})
    expect(listed.currentSessionPasskeyId).toBe(listed.passkeys[0]._id)
  })

  it('renames its own passkey, and no other person’s', async () => {
    const who = await person(t, EMAIL)
    const other = await person(t, 'eva.evaluerer@example.test')
    await enrol(who)
    const [row] = await all(t, 'passkeys')
    await who.as.mutation(api.passkeys.manage.renamePasskey, { passkeyId: row._id, name: ' Phone ' })
    expect((await all(t, 'passkeys'))[0].name).toBe('Phone')
    const refusal = await refusalOf(
      other.as.mutation(api.passkeys.manage.renamePasskey, { passkeyId: row._id, name: 'Mine now' }),
    )
    expect(refusal.data).toEqual({ code: 'passkey_not_found' })
    expect(
      (await refusalOf(who.as.mutation(api.passkeys.manage.renamePasskey, { passkeyId: row._id, name: '' })))
        .data,
    ).toEqual({ code: 'invalid_input' })
  })

  it('removes its own passkey, and no other person’s', async () => {
    const who = await person(t, EMAIL)
    const other = await person(t, 'eva.evaluerer@example.test')
    await enrol(who)
    const [row] = await all(t, 'passkeys')
    expect(
      (await refusalOf(other.as.mutation(api.passkeys.manage.removePasskey, { passkeyId: row._id }))).data,
    ).toEqual({ code: 'passkey_not_found' })
    await who.as.mutation(api.passkeys.manage.removePasskey, { passkeyId: row._id })
    expect(await all(t, 'passkeys')).toEqual([])
  })

  it('ends the sessions the removed passkey signed in, and spares the caller’s own', async () => {
    const who = await person(t, EMAIL)
    await enrol(who)
    const [row] = await all(t, 'passkeys')
    // Two sessions the passkey signed in: a stolen device's, and the caller's own.
    const { stolen, own } = await t.run(async (ctx) => {
      const expirationTime = Date.now() + 1_000_000
      const stolen = await ctx.db.insert('authSessions', { userId: who.userId, expirationTime })
      const own = await ctx.db.insert('authSessions', { userId: who.userId, expirationTime })
      for (const sessionId of [stolen, own]) {
        await ctx.db.insert('passkeySessions', { sessionId, passkeyId: row._id, userId: who.userId })
        await ctx.db.insert('authRefreshTokens', { sessionId, expirationTime })
      }
      return { stolen, own }
    })
    const ownHandle = t.withIdentity({ subject: `${who.userId}|${own}` })
    await ownHandle.mutation(api.passkeys.manage.removePasskey, { passkeyId: row._id })
    const sessions = (await all(t, 'authSessions')).map((s) => s._id)
    expect(sessions).toContain(own)
    expect(sessions).not.toContain(stolen)
    const tokens = await all(t, 'authRefreshTokens')
    expect(tokens.map((token) => token.sessionId)).toEqual([own])
    expect(await all(t, 'passkeySessions')).toEqual([])
  })

  it('needs a recent sign-in to remove a passkey', async () => {
    const who = await person(t, EMAIL)
    await enrol(who)
    const [row] = await all(t, 'passkeys')
    vi.setSystemTime(FIXED_NOW + FRESH_SIGN_IN_MS + 1000)
    const refusal = await refusalOf(
      who.as.mutation(api.passkeys.manage.removePasskey, { passkeyId: row._id }),
    )
    expect(refusal.data).toEqual({ code: 'passkey_fresh_sign_in_required' })
    expect(await all(t, 'passkeys')).toHaveLength(1)
  })

  it("stores only «Don't ask again», once, and an enrolment stores no answer", async () => {
    const who = await person(t, EMAIL)
    expect(await who.as.query(api.passkeys.manage.myPasskeyOffer, {})).toEqual({ declined: false, passkeyIds: [] })
    const { done } = await enrol(who)
    const passkeyId = done.ok ? done.passkeyId : null
    expect(await all(t, 'passkeySettings')).toEqual([])
    expect(await who.as.query(api.passkeys.manage.myPasskeyOffer, {})).toEqual({ declined: false, passkeyIds: [passkeyId] })
    await who.as.mutation(api.passkeys.manage.answerPasskeyOffer, { never: true })
    await who.as.mutation(api.passkeys.manage.answerPasskeyOffer, { never: true })
    expect(await all(t, 'passkeySettings')).toMatchObject([{ userId: who.userId, offerDeclinedAt: FIXED_NOW }])
    expect(await who.as.query(api.passkeys.manage.myPasskeyOffer, {})).toEqual({ declined: true, passkeyIds: [passkeyId] })
  })

  it('refuses every call from somebody who is not signed in', async () => {
    const who = await person(t, EMAIL)
    await enrol(who)
    const [row] = await all(t, 'passkeys')
    for (const call of [
      t.query(api.passkeys.manage.myPasskeys, {}),
      t.query(api.passkeys.manage.myPasskeyOffer, {}),
      t.mutation(api.passkeys.manage.renamePasskey, { passkeyId: row._id, name: 'x' }),
      t.mutation(api.passkeys.manage.removePasskey, { passkeyId: row._id }),
      t.mutation(api.passkeys.manage.answerPasskeyOffer, { never: true }),
    ]) {
      expect((await refusalOf(call)).data).toEqual({ code: 'not_signed_in' })
    }
  })
})

describe('retention', () => {
  it('sweeps the challenges past their lifetime and leaves the live ones', async () => {
    await beginSignIn(t)
    vi.setSystemTime(FIXED_NOW + 3 * 60 * 1000)
    await beginSignIn(t)
    const swept = await t.mutation(internal.passkeys.retention.prune, {})
    expect(swept).toEqual({ deleted: 1, isDone: true })
    expect(await all(t, 'webauthnChallenges')).toHaveLength(1)
  })
})
