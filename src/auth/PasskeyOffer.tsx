import { useMutation, useQuery } from 'convex/react'
import { PasskeyOfferDialog, passkeysSupported, usePasskeyEnrol } from '@kesteinbakk/my-kit/auth'
import { api } from '../../convex/_generated/api'
import { passkeyHint, thisDevice } from './passkeys'
import { usePasskeyEnrolFailureText } from './passkeyText'
import { usePasskeyEnrolBackend } from './usePasskeyBackends'

/**
 * Should the offer to add a passkey be shown now? `undefined` while the server has not
 * answered. Only on a browser that does passkeys, and only for a person who has neither
 * answered nor added one. The answer is the server's, so it follows the person.
 */
export function usePasskeyOfferDue(): boolean | undefined {
  const offer = useQuery(api.passkeys.manage.myPasskeyOffer)
  if (offer === undefined) return undefined
  return passkeysSupported() && !offer.answered
}

/**
 * The invitation to add a passkey, shown right after a sign-in with the mailed code.
 * «Add passkey» runs the enrolment; «Not now» is stored on the server; Esc and the ✕ only put
 * it away until the next sign-in. `onClose` runs on every way out.
 */
export function PasskeyOffer({ onClose }: { onClose: () => void }) {
  const enrol = usePasskeyEnrol({ backend: usePasskeyEnrolBackend(), hint: passkeyHint, thisDevice })
  const failureText = usePasskeyEnrolFailureText()
  const answer = useMutation(api.passkeys.manage.answerPasskeyOffer)
  return (
    <PasskeyOfferDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      onAdd={() => enrol.enrol()}
      onDecline={() => {
        void answer({ answer: 'declined' }).finally(onClose)
      }}
      busy={enrol.busy}
      error={enrol.failure === null ? undefined : failureText(enrol.failure)}
    />
  )
}
