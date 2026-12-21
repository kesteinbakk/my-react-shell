/// <reference types="vite/client" />
//
// Fixtures for the passkey suites: the deployment's origin list, a signed-in person, the
// browser's half of an enrolment and of a sign-in. Two dots in the name: never deployed.

import { vi } from 'vitest'
import { api } from '../_generated/api'
import type { Id } from '../_generated/dataModel'
import {
  createAuthenticator,
  type Authenticator,
  type CallOverrides,
  type CreationOptions,
  type RequestOptions,
} from '../test.authenticator'
import { register, signedInAs, type Backend } from '../test.helpers'

export const ORIGIN = 'https://app.example.test'
export const RP_ID = 'example.test'

/** Point the deployment at `ORIGIN` / `RP_ID`; the returned function restores the environment. */
export function passkeyEnv(): () => void {
  const before = [process.env.PASSKEY_ORIGINS, process.env.PASSKEY_RP_ID]
  process.env.PASSKEY_ORIGINS = ORIGIN
  process.env.PASSKEY_RP_ID = RP_ID
  return () => {
    for (const [name, value] of [
      ['PASSKEY_ORIGINS', before[0]],
      ['PASSKEY_RP_ID', before[1]],
    ] as const) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
    vi.useRealTimers()
  }
}

export interface Person {
  userId: Id<'users'>
  email: string
  /** The handle that acts through the person's session. */
  as: Awaited<ReturnType<typeof signedInAs>>
}

/** A registered, active person with one live session. */
export async function person(t: Backend, email: string): Promise<Person> {
  const userId = await register(t, email, { isAdmin: false })
  return { userId, email, as: await signedInAs(t, userId) }
}

/** A whole enrolment: begin, the authenticator makes the passkey, finish. */
export async function enrol(
  who: Person,
  authenticator: Authenticator = createAuthenticator(),
  opts: { origin?: string; name?: string; overrides?: CallOverrides } = {},
) {
  const origin = opts.origin ?? ORIGIN
  const ceremony = await who.as.action(api.passkeys.enrol.beginRegistration, { origin })
  const response = await authenticator.create(ceremony.options as CreationOptions, { origin }, opts.overrides)
  const done = await who.as.mutation(api.passkeys.enrol.finishRegistration, {
    challengeId: ceremony.challengeId,
    response,
    ...(opts.name === undefined ? {} : { name: opts.name }),
  })
  return { ceremony, response, done, authenticator }
}

/** The first half of a passkey sign-in, as nobody. */
export async function beginSignIn(t: Backend, origin: string = ORIGIN, preferred?: string) {
  return await t.action(api.passkeys.signIn.begin, {
    origin,
    ...(preferred === undefined ? {} : { preferred }),
  })
}

/** A whole passkey sign-in up to the verification: begin, the authenticator answers. */
export async function assertion(
  t: Backend,
  authenticator: Authenticator,
  opts: { origin?: string; overrides?: CallOverrides } = {},
) {
  const origin = opts.origin ?? ORIGIN
  const ceremony = await beginSignIn(t, origin)
  const response = await authenticator.get(ceremony.options as RequestOptions, { origin }, opts.overrides)
  return { ceremony, response }
}
