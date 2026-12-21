// THE `passkey` CREDENTIALS PROVIDER — thin glue, and nothing else. `signIn('passkey',
// { challengeId, response })` hands the browser's assertion to ONE internal mutation
// (`signIn.verifySignIn`) that burns the challenge, verifies, applies the membership gate and
// inserts the `authSessions` row itself; this returns the ids it gives back, and the library
// issues the tokens for that session.
//
// It also keeps `@simplewebauthn/server` out of `auth.ts`'s import graph: `authorize` only
// calls `ctx.runMutation`.
//
// ONE REFUSAL. A malformed argument, a missing caller IP, a thrown error and every refusal the
// mutation returns are `passkey_refused`; the single exception is `passkey_unknown` (the
// credential id is not registered), which the client answers by telling the browser to forget
// the stale credential.

import { ConvexCredentials } from '@convex-dev/auth/providers/ConvexCredentials'
import type { ConvexCredentialsConfig } from '@convex-dev/auth/server'
import { internal } from '../_generated/api'
import type { DataModel, Id } from '../_generated/dataModel'
import { requestIp } from '../requestIp'
import { refuse } from './refusal'

/** The provider id the sign-in screen signs in through. */
export const PASSKEY_PROVIDER_ID = 'passkey'

type Verdict =
  { ok: true; userId: Id<'users'>; sessionId: Id<'authSessions'> } | { ok: false; unknown: boolean }

/** The assertion as the client sent it: an object, or the same as JSON text. Anything else is `null`. */
function assertionOf(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw ?? null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

/**
 * The explicit `ConvexCredentialsConfig` annotation and the annotated `runMutation` result break
 * the self-reference cycle `otpRedeem.ts` documents: the generated `internal` API includes the
 * modules this one names.
 */
export const PasskeyCredentials: ConvexCredentialsConfig = ConvexCredentials<DataModel>({
  id: PASSKEY_PROVIDER_ID,
  authorize: async (credentials, ctx) => {
    let ip: string | null
    try {
      ip = await requestIp(ctx)
    } catch (err) {
      console.error("[passkey] the caller's IP could not be read", {
        error: err instanceof Error ? err.message : String(err),
      })
      refuse('passkey_refused')
    }
    if (ip === null) refuse('passkey_refused')

    let verdict: Verdict
    try {
      // `verifySignIn` checks the shape and counts a malformed one like any other refusal.
      verdict = await ctx.runMutation(internal.passkeys.signIn.verifySignIn, {
        challengeId: typeof credentials.challengeId === 'string' ? credentials.challengeId : '',
        response: assertionOf(credentials.response),
        ip,
      })
    } catch (err) {
      console.error('[passkey] the sign-in could not run', {
        error: err instanceof Error ? err.message : String(err),
      })
      refuse('passkey_refused')
    }
    if (!verdict.ok) refuse(verdict.unknown ? 'passkey_unknown' : 'passkey_refused')
    return { userId: verdict.userId, sessionId: verdict.sessionId }
  },
})
