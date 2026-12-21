import { useMemo } from 'react'
import { useAction, useMutation } from 'convex/react'
import { ConvexError } from 'convex/values'
import { useAuthActions } from '@convex-dev/auth/react'
import {
  PasskeyCeremonyError,
  type PasskeyEnrolBackend,
  type PasskeySignInBackend,
} from '@kesteinbakk/my-kit/auth'
import { api } from '../../convex/_generated/api'
import type { Id } from '../../convex/_generated/dataModel'
import { refusalCode } from './passkeys'

/**
 * The passkey sign-in's two server calls: `passkeys/signIn.begin` mints the challenge,
 * and `signIn('passkey', …)` is the library's door into the `passkey` provider. The only
 * refusal told apart is `passkey_unknown`, which lets the kit drop the stale hint.
 */
export function usePasskeySignInBackend(): PasskeySignInBackend {
  const begin = useAction(api.passkeys.signIn.begin)
  const { signIn } = useAuthActions()
  return useMemo(
    () => ({
      async begin({ preferredCredentialId, origin }) {
        const { challengeId, options } = await begin({
          origin,
          ...(preferredCredentialId === null ? {} : { preferred: preferredCredentialId }),
        })
        return { options, context: challengeId }
      },
      async finish(response, challengeId) {
        try {
          await signIn('passkey', { challengeId: String(challengeId), response: JSON.stringify(response) })
        } catch (error) {
          if (refusalCode(error) === 'passkey_unknown') throw new PasskeyCeremonyError('unknown_credential')
          throw error
        }
      },
    }),
    [begin, signIn],
  )
}

/**
 * The enrolment's two server calls, for the signed-in person. `finish` answers a refusal as a
 * value (so the challenge's burn commits); it is turned back into a thrown `ConvexError` here,
 * so the kit's `failure.error` carries the same `{ code }` as every other refusal.
 */
export function usePasskeyEnrolBackend(): PasskeyEnrolBackend {
  const begin = useAction(api.passkeys.enrol.beginRegistration)
  const finish = useMutation(api.passkeys.enrol.finishRegistration)
  return useMemo(
    () => ({
      async begin({ origin, attachment }) {
        const { challengeId, options } = await begin({
          origin,
          ...(attachment === 'cross-platform' ? { attachment } : {}),
        })
        return { options, context: challengeId }
      },
      async finish(response, challengeId) {
        const done = await finish({ challengeId: challengeId as Id<'webauthnChallenges'>, response })
        if (!done.ok) throw new ConvexError({ code: done.code })
        return { passkeyId: done.passkeyId }
      },
    }),
    [begin, finish],
  )
}
