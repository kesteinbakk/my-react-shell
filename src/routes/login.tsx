import { useEffect, useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useAction, useConvexAuth } from 'convex/react'
import { useAuthActions } from '@convex-dev/auth/react'
import { Card, CardContent, Text } from '@kesteinbakk/my-kit/components'
import { PageFrame } from '@kesteinbakk/my-kit/templates'
import { SignInForm, usePasskeySignIn } from '@kesteinbakk/my-kit/auth'
import { api } from '../../convex/_generated/api'
import { isValidEmail, normalizeEmail } from '../../convex/authGate'
import { OTP_REDEEM_PROVIDER_ID, SIGN_IN_CODE_DIGITS } from '../../convex/signInChallengeCore'
import { ConvexAuthDefaultProvider } from '../auth/convex-auth'
import { harnessConvexClient } from '../auth/harnessClient'
import { PASSKEY_RP_ID, passkeyHint } from '../auth/passkeys'
import { PasskeyOffer, usePasskeyOfferDue } from '../auth/PasskeyOffer'
import { usePasskeySignInBackend } from '../auth/usePasskeyBackends'

export const Route = createFileRoute('/login')({
  component: LoginRoute,
})

function LoginRoute() {
  return (
    <ConvexAuthDefaultProvider client={harnessConvexClient()}>
      <PageFrame roomy>
        <Card className="mx-auto w-full max-w-sm">
          <CardContent>
            <SignInCard />
          </CardContent>
        </Card>
      </PageFrame>
    </ConvexAuthDefaultProvider>
  )
}

/**
 * THE SIGN-IN CARD — the kit's `SignInForm` over this app's backend, nothing of its own.
 * Spec: `docs/specifications/sign-in-identity.md` (the request and redemption halves) and
 * `docs/specifications/auth.md` (the passkey door and the offer). Three properties of the
 * old hand-written form are kept, now by the kit's form and these two callbacks:
 *
 *   1. **The address is checked before it is sent** — the browser's own validation, then the
 *      server's own rule (`authGate.isValidEmail`) in `onRequestCode`, so a malformed address
 *      is refused where the person typed it, not silently dropped by the server.
 *   2. **The request step does not branch on the response.** `requestSignInCode` returns
 *      `null` on every path; the form moves to the code step and says the same thing.
 *   3. **Every redemption failure reads the same** — the kit's one «code refused» text.
 */
function SignInCard() {
  const navigate = useNavigate()
  const { isAuthenticated, isLoading } = useConvexAuth()
  const { signIn } = useAuthActions()
  const requestCode = useAction(api.signIn.requestSignInCode)
  const [viaCode, setViaCode] = useState(false)
  const backend = usePasskeySignInBackend()
  const passkey = usePasskeySignIn({ backend, hint: passkeyHint, rpId: PASSKEY_RP_ID })

  const home = () => void navigate({ to: '/' })
  // Signed in by a passkey, or already signed in: straight on. After a code, the offer first.
  const goHome = isAuthenticated && !viaCode
  useEffect(() => {
    if (goHome) void navigate({ to: '/' })
  }, [goHome, navigate])

  if (isAuthenticated && viaCode) return <AfterCodeSignIn onDone={home} />
  if (isAuthenticated || isLoading) return <Text tone="muted">{isLoading ? 'Loading…' : 'Signed in.'}</Text>

  return (
    <SignInForm
      passkey={passkey}
      codeLength={SIGN_IN_CODE_DIGITS}
      onRequestCode={async (email) => {
        if (!isValidEmail(normalizeEmail(email))) throw new Error('invalid-address')
        await requestCode({ email })
      }}
      onRedeemCode={async (email, code) => {
        await signIn(OTP_REDEEM_PROVIDER_ID, { email: normalizeEmail(email), code })
        setViaCode(true)
      }}
      describeError={(error, step) =>
        step === 'request' && error instanceof Error && error.message === 'invalid-address'
          ? 'Enter a valid email address.'
          : undefined
      }
    />
  )
}

/**
 * Right after a sign-in with the mailed code: the offer to add a passkey — on every device
 * that holds none of the person's passkeys — and then on to the app. A browser that does not
 * do passkeys, a device with the person's passkey, and a stored «Don't ask again» go straight on.
 */
function AfterCodeSignIn({ onDone }: { onDone: () => void }) {
  const due = usePasskeyOfferDue()
  useEffect(() => {
    if (due === false) onDone()
  }, [due, onDone])
  if (due !== true) return <Text tone="muted">Signed in.</Text>
  return (
    <>
      <Text tone="muted">Signed in.</Text>
      <PasskeyOffer onClose={onDone} />
    </>
  )
}
