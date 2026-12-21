import type { ReactNode } from 'react'
import { usePasskeyFailureText, type PasskeyEnrolFailure } from '@kesteinbakk/my-kit/auth'
import { refusalCode } from './passkeys'

/**
 * The text for why an enrolment added nothing: the kit's copy for a ceremony failure, and the
 * app's own for the one refusal it asks the person to act on — a sign-in too old to change
 * passkeys (the server's `FRESH_SIGN_IN_MS`).
 */
export function usePasskeyEnrolFailureText(): (failure: PasskeyEnrolFailure) => ReactNode {
  const failureText = usePasskeyFailureText()
  return (failure) => {
    switch (refusalCode(failure.error)) {
      case 'passkey_fresh_sign_in_required':
        return 'For your security, sign in again to change your passkeys. Sign out, sign in with an e-mail code, and add the passkey right after.'
      case 'passkey_limit_reached':
        return 'You have reached the most passkeys an account can hold. Remove one first.'
      default:
        return failureText(failure.kind)
    }
  }
}
