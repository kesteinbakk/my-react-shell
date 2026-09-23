// @vitest-environment edge-runtime
//
// THE GATE BUILDERS, CALLED — `convex/gates.ts` from the outside.
//
// Nothing in this backend is defined with `memberMutation` or `adminQuery` yet, so
// they are called through `convex/test.probes.ts`, which exists for exactly this.
// That exercises the builder itself — the `{ ...ctx, user }` hand-off — and not
// only `requireMember` under it.
//
// The identity is what Convex Auth issues: subject `<userId>|<sessionId>`. The
// property every test here leans on is the one `gates.ts` exists for — a token stays
// valid for its hour whatever happens to the person, so the builder must re-read the
// `users` row on EVERY call. Each refusal below is a call a still-valid token makes.
//
// The structural half — no raw builders, no unauthenticated write — is
// `convex/gates.test.ts`.

import { makeFunctionReference } from 'convex/server'
import { describe, expect, it } from 'vitest'
import { internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import type { GateErrorCode } from './gates'
import { all, newBackend, refusalOf, register, signedInAs } from './test.helpers'

const MEMBER = 'member@example.test'
const ADMIN = 'admin@example.test'

/** `test.probes.ts` has a two-dot name, so it is in no generated API; it is reached by path. */
const memberWrite = makeFunctionReference<'mutation', { name: string }, Id<'users'>>('test.probes:memberWrite')
const adminRead = makeFunctionReference<'query', Record<string, never>, Id<'users'>>('test.probes:adminRead')

function refusedWith(code: GateErrorCode): { code: GateErrorCode } {
  return { code }
}

describe('memberMutation', () => {
  it('lets a signed-in, active member through, with their own row and a working database', async () => {
    const t = newBackend()
    const userId = await register(t, MEMBER, { isAdmin: false })
    const asMember = await signedInAs(t, userId)

    expect(await asMember.mutation(memberWrite, { name: 'Probed' })).toBe(userId)
    const [row] = await all(t, 'users')
    expect(row.name).toBe('Probed')
  })

  it('refuses the same session from its next call once isActive flips to false', async () => {
    const t = newBackend()
    const userId = await register(t, MEMBER, { isAdmin: false })
    const asMember = await signedInAs(t, userId)
    expect(await asMember.mutation(memberWrite, { name: 'Before' })).toBe(userId)

    await t.mutation(internal.registration.setMemberActive, { userId, isActive: false })

    // The token is untouched and would verify for the rest of its hour.
    expect((await refusalOf(asMember.mutation(memberWrite, { name: 'After' }))).data).toEqual(refusedWith('not_active'))
    const [row] = await all(t, 'users')
    expect(row.name).toBe('Before')
  })

  it('refuses an identity whose users row is gone — an erased person holding a valid token', async () => {
    const t = newBackend()
    const userId = await register(t, MEMBER, { isAdmin: false })
    const asMember = await signedInAs(t, userId)

    await t.mutation(internal.memberRemoval.eraseMember, { userId })

    expect((await refusalOf(asMember.mutation(memberWrite, { name: 'Ghost' }))).data).toEqual(
      refusedWith('not_signed_in'),
    )
    expect(await all(t, 'users')).toEqual([])
  })

  it('refuses a caller with no identity', async () => {
    const t = newBackend()
    await register(t, MEMBER, { isAdmin: false })

    expect((await refusalOf(t.mutation(memberWrite, { name: 'Anonymous' }))).data).toEqual(refusedWith('not_signed_in'))
  })
})

describe('adminQuery', () => {
  it('needs isAdmin === true — an active member who is not an admin is refused', async () => {
    const t = newBackend()
    const asMember = await signedInAs(t, await register(t, MEMBER, { isAdmin: false }))

    expect((await refusalOf(asMember.query(adminRead, {}))).data).toEqual(refusedWith('not_admin'))
  })

  it('lets an active admin through, with their own row', async () => {
    const t = newBackend()
    const adminId = await register(t, ADMIN, { isAdmin: true })
    const asAdmin = await signedInAs(t, adminId)

    expect(await asAdmin.query(adminRead, {})).toBe(adminId)
  })

  it('refuses a deactivated admin as not_active — losing the account loses the operator surface', async () => {
    const t = newBackend()
    const adminId = await register(t, ADMIN, { isAdmin: true })
    const asAdmin = await signedInAs(t, adminId)
    expect(await asAdmin.query(adminRead, {})).toBe(adminId)

    await t.mutation(internal.registration.setMemberActive, { userId: adminId, isActive: false })

    expect((await refusalOf(asAdmin.query(adminRead, {}))).data).toEqual(refusedWith('not_active'))
  })

  it('refuses a caller with no identity', async () => {
    const t = newBackend()
    await register(t, ADMIN, { isAdmin: true })

    expect((await refusalOf(t.query(adminRead, {}))).data).toEqual(refusedWith('not_signed_in'))
  })
})

describe('revokeMemberAccess — the one-call revocation', () => {
  it('flips the flag and deletes the sessions, so every gate refuses and nothing refreshes', async () => {
    const t = newBackend()
    const userId = await register(t, MEMBER, { isAdmin: true })
    const asMember = await signedInAs(t, userId)
    expect(await all(t, 'authSessions')).toHaveLength(1)

    await t.action(internal.memberRemoval.revokeMemberAccess, { userId })

    const [row] = await all(t, 'users')
    expect(row.isActive).toBe(false)
    expect(await all(t, 'authSessions')).toEqual([])
    expect((await refusalOf(asMember.mutation(memberWrite, { name: 'After' }))).data).toEqual(refusedWith('not_active'))
    expect((await refusalOf(asMember.query(adminRead, {}))).data).toEqual(refusedWith('not_active'))
  })
})
