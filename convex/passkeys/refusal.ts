import { ConvexError } from 'convex/values'

/**
 * Every refusal a passkey function gives. The sign-in door gives ONE of these to every
 * refusal but `passkey_unknown`; the enrolment and management calls name the cause because
 * the caller is a signed-in person who needs to know what to do next.
 */
export type PasskeyRefusal =
  /** The sign-in door's one answer for every refusal. */
  | 'passkey_refused'
  /** The credential is not registered: the browser may forget it. */
  | 'passkey_unknown'
  | 'passkey_origin_refused'
  | 'passkey_challenge_invalid'
  | 'passkey_attestation_refused'
  | 'passkey_duplicate'
  | 'passkey_limit_reached'
  | 'passkey_not_found'
  /** Adding or removing a passkey on a sign-in older than {@link FRESH_SIGN_IN_MS}. */
  | 'passkey_fresh_sign_in_required'
  | 'invalid_input'

export function refuse(code: PasskeyRefusal): never {
  throw new ConvexError({ code })
}
