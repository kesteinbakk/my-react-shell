import { useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useAction } from 'convex/react'
import { ConvexError } from 'convex/values'
import { useAuthActions } from '@convex-dev/auth/react'
import { Button, Label, Text } from '@kesteinbakk/my-kit/components'
import { inputVariants } from '@kesteinbakk/my-kit/core'
import { api } from '../../convex/_generated/api'
import { isValidEmail, normalizeEmail } from '../../convex/authGate'
import { OTP_REDEEM_PROVIDER_ID, SIGN_IN_CODE_DIGITS } from '../../convex/signInChallengeCore'

/**
 * THE SIGN-IN FORM — ask for a code by address, then redeem it.
 *
 * Spec: `docs/specifications/sign-in-identity.md` → *Sign-in goes through the app's two
 * actions*. The request half is `convex/signIn.ts` (`requestSignInCode`), the redemption
 * half `convex/otpRedeem.ts` (the `otp-redeem` credentials provider). Both spend real
 * effort on answering every address alike; this form is where that is easiest to give
 * back, so three properties here are load-bearing:
 *
 *   1. **The address is checked before it is sent — by the browser, then by the server's
 *      own rule.** Neither form carries `noValidate`, and the address is `type="email"` +
 *      `required`; `noValidate` would make `type="email"` inert and let a pasted `mailto:`
 *      link or URL through as an address. The browser's check is looser than the
 *      server's — it accepts `a@b`, which the server refuses as silently as every other
 *      refusal, leaving the person waiting for a code that never comes. So the submit
 *      handler then runs `authGate.isValidEmail`, the very function the server refuses
 *      with, and reports a failure through the browser's own constraint validation
 *      (`setCustomValidity` + `reportValidity`): one mechanism, one message style. The
 *      server's check stays the authority. Saying so leaks nothing — a malformed address
 *      is the requester's own input, not a fact about any member.
 *
 *      That is also why both fields are native `<input>`s styled by the kit's
 *      `inputVariants`, not the kit's `<Input>`: `<Input>` consumes `required` for its
 *      asterisk and red border and deliberately never sets the native attribute, so the
 *      browser would submit an empty field.
 *   2. **The request step does not branch on the response.** `requestSignInCode` returns
 *      `null` on every path, so after any request the form moves to the code step and
 *      says the same thing. A "no account found" here would reopen the membership oracle
 *      the server closes by answering before anything is decided.
 *   3. **Every redemption failure reads the same** — wrong, expired, spent or capped code,
 *      unregistered or deactivated address, a dropped connection. One message, whichever.
 *      The code step's way back to the address step keeps the typed address, so a
 *      mistyped address or a code destroyed by too many wrong guesses costs a resend,
 *      not a reload.
 */

/** Exactly the code length the server mints, as a native constraint. */
const CODE_PATTERN = `[0-9]{${SIGN_IN_CODE_DIGITS}}`

/** The address field's custom validity message when `isValidEmail` refuses it. */
const INVALID_ADDRESS_MESSAGE = 'Enter a valid email address.'

type Step = 'request' | 'redeem'

export interface SignInFormProps {
  /** Runs once a redeemed code has installed a session. */
  onSignedIn: () => void
}

/**
 * Two steps, one component. Mount it inside `ConvexAuthDefaultProvider`
 * (`./convex-auth`): the request goes through `useAction`, the redemption through
 * `useAuthActions().signIn` — the only supported way to install a session, since the
 * library does not export `setToken`.
 */
export function SignInForm({ onSignedIn }: SignInFormProps) {
  const requestSignInCode = useAction(api.signIn.requestSignInCode)
  const { signIn } = useAuthActions()

  const emailId = useId()
  const codeId = useId()
  const sentId = useId()
  const emailInput = useRef<HTMLInputElement>(null)
  const codeInput = useRef<HTMLInputElement>(null)

  const [step, setStep] = useState<Step>('request')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [pending, setPending] = useState(false)
  const [refused, setRefused] = useState(false)

  async function requestCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // The browser's own check has passed by the time this runs. Now the server's rule,
    // reported through the same native mechanism; the field's `onChange` clears it.
    const field = emailInput.current
    if (field === null) throw new Error('[sign-in] the address field is not mounted')
    if (!isValidEmail(normalizeEmail(email))) {
      field.setCustomValidity(INVALID_ADDRESS_MESSAGE)
      field.reportValidity()
      return
    }
    setPending(true)
    try {
      await requestSignInCode({ email })
    } catch (err) {
      // The action never throws by design, so this is transport or infrastructure —
      // recorded, and still not a branch: the UI moves on exactly as it does on success.
      console.error('[sign-in] the code request did not complete', err)
    }
    setPending(false)
    setStep('redeem')
  }

  async function redeemCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setRefused(false)
    let signedIn = false
    try {
      signedIn = (await signIn(OTP_REDEEM_PROVIDER_ID, { email, code })).signingIn
    } catch (err) {
      // A `ConvexError` is the server's one refusal, and expected. Anything else is
      // transport or infrastructure — logged, but it renders the same message.
      if (!(err instanceof ConvexError)) {
        console.error('[sign-in] the code could not be redeemed', err)
      }
    }
    setPending(false)
    if (signedIn) {
      onSignedIn()
      return
    }
    setRefused(true)
    codeInput.current?.select()
  }

  /** Back to the address step with the address as typed; the typed code is cleared. */
  function returnToAddress() {
    setCode('')
    setRefused(false)
    setStep('request')
  }

  if (step === 'request') {
    return (
      <form className="flex flex-col gap-4" onSubmit={(event) => void requestCode(event)}>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={emailId}>Email</Label>
          <input
            ref={emailInput}
            id={emailId}
            name="email"
            type="email"
            required
            autoComplete="email"
            autoFocus
            value={email}
            onChange={(event) => {
              // A refusal from the server's rule holds only until the address changes.
              event.target.setCustomValidity('')
              setEmail(event.target.value)
            }}
            readOnly={pending}
            className={inputVariants({ fullWidth: true })}
          />
        </div>
        <Button type="submit" fullWidth disabled={pending}>
          Send code
        </Button>
      </form>
    )
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={(event) => void redeemCode(event)}>
      <Text id={sentId} tone="secondary">
        If {email} can sign in here, a code is on its way.
      </Text>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={codeId}>Code</Label>
        <input
          ref={codeInput}
          id={codeId}
          name="code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern={CODE_PATTERN}
          required
          autoFocus
          aria-describedby={sentId}
          value={code}
          // Digits only, capped at the code length — so a code pasted as "1234 5678"
          // still lands whole.
          onChange={(event) =>
            setCode(event.target.value.replace(/\D/g, '').slice(0, SIGN_IN_CODE_DIGITS))
          }
          readOnly={pending}
          className={inputVariants({ fullWidth: true })}
        />
      </div>
      {refused ? (
        <Text tone="danger" role="alert">
          That code didn&apos;t work.
        </Text>
      ) : null}
      <div className="flex gap-2">
        <Button
          type="button"
          variant="ghost"
          tone="neutral"
          disabled={pending}
          onClick={returnToAddress}
        >
          Back
        </Button>
        <Button type="submit" className="flex-1" disabled={pending}>
          Sign in
        </Button>
      </div>
    </form>
  )
}
