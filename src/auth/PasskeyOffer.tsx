import { useMutation, useQuery } from 'convex/react'
import { PasskeyOfferDialog, passkeyOfferDue, usePasskeyEnrol } from '@kesteinbakk/my-kit/auth'
import { api } from '../../convex/_generated/api'
import { passkeyHint, thisDevice } from './passkeys'
import { usePasskeyEnrolFailureText } from './passkeyText'
import { usePasskeyEnrolBackend } from './usePasskeyBackends'

/**
 * Should the offer to add a passkey be shown now? `undefined` while the server has not
 * answered. Per device: on a browser that does passkeys, when none of the person's passkeys
 * was made on this device, unless the person answered «Don't ask again» (stored on the server,
 * so that one follows them everywhere).
 */
export function usePasskeyOfferDue(): boolean | undefined {
  const offer = useQuery(api.passkeys.manage.myPasskeyOffer)
  if (offer === undefined) return undefined
  return passkeyOfferDue({ declined: offer.declined, passkeyIds: offer.passkeyIds, thisDevice })
}

/**
 * The invitation to add a passkey, shown right after a sign-in with the mailed code.
 * «Add passkey» runs the enrolment; «Not now» puts it off until the next code sign-in on this
 * device; «Don't ask again» is stored on the server for good; Esc and the ✕ act as «Not now». `onClose` runs on every way out.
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
      onDecline={({ never }) => {
        if (never) void answer({ never: true }).finally(onClose)
        else onClose()
      }}
      busy={enrol.busy}
      error={enrol.failure === null ? undefined : failureText(enrol.failure)}
    />
  )
}
