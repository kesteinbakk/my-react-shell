import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { useAuthActions } from '@convex-dev/auth/react'
import { ActionButton, Alert, Button, Checkbox, Text } from '@kesteinbakk/my-kit/components'
import { PasskeyList, usePasskeyEnrol, type PasskeyListItem } from '@kesteinbakk/my-kit/auth'
import { api } from '../../convex/_generated/api'
import type { Id } from '../../convex/_generated/dataModel'
import { passkeyHint, refusalCode, signOutOf, thisDevice } from './passkeys'
import { usePasskeyEnrolFailureText } from './passkeyText'
import { usePasskeyEnrolBackend } from './usePasskeyBackends'

/**
 * The account's sign-in settings: the person's passkeys (rename, remove, add) and sign-out.
 * Mount it inside the Convex auth provider, for a signed-in person.
 *
 * - **Add** is `usePasskeyEnrol`; a sign-in too old to change passkeys is told to sign in
 *   again (`usePasskeyEnrolFailureText`).
 * - **This device** is the passkey the current session signed in with, or one this browser made.
 * - **Sign-out on a shared device** also clears the passkey hint (`signOutOf`), so the next
 *   person at this browser is not prompted for the last one's passkey.
 */
export function AccountPasskeys({ onSignedOut }: { onSignedOut: () => void }) {
  const list = useQuery(api.passkeys.manage.myPasskeys)
  const rename = useMutation(api.passkeys.manage.renamePasskey)
  const remove = useMutation(api.passkeys.manage.removePasskey)
  const enrol = usePasskeyEnrol({ backend: usePasskeyEnrolBackend(), hint: passkeyHint, thisDevice })
  const failureText = usePasskeyEnrolFailureText()
  const { signOut } = useAuthActions()
  const [shared, setShared] = useState(false)
  const [removeFailed, setRemoveFailed] = useState<unknown>(null)

  const items: PasskeyListItem[] | undefined = list?.passkeys.map((passkey) => ({
    id: passkey._id,
    name: passkey.name,
    createdAt: passkey.createdAt,
    lastUsedAt: passkey.lastUsedAt,
    thisDevice: passkey._id === list.currentSessionPasskeyId || thisDevice.has(passkey._id),
  }))

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h2
          className="text-sm font-semibold uppercase tracking-wide"
          style={{ color: 'var(--color-text-secondary)' }}
        >
          Passkeys
        </h2>
        {items === undefined ? (
          <Text tone="muted">Loading…</Text>
        ) : (
          <PasskeyList
            passkeys={items}
            onRename={(id, name) => rename({ passkeyId: id as Id<'passkeys'>, name })}
            onRemove={async (id) => {
              setRemoveFailed(null)
              try {
                await remove({ passkeyId: id as Id<'passkeys'> })
              } catch (error) {
                setRemoveFailed(error)
              }
            }}
            footer={
              <div className="flex flex-col gap-3">
                {enrol.failure !== null && <Alert tone="danger">{failureText(enrol.failure)}</Alert>}
                {removeFailed !== null && (
                  <Alert tone="danger">
                    {refusalCode(removeFailed) === 'passkey_fresh_sign_in_required'
                      ? 'For your security, sign in again to remove a passkey.'
                      : 'The passkey could not be removed.'}
                  </Alert>
                )}
                {enrol.supported && (
                  <div>
                    <ActionButton
                      action="add"
                      label="Add passkey"
                      onClick={() => void enrol.enrol()}
                      disabled={enrol.busy}
                    />
                  </div>
                )}
              </div>
            }
          />
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2
          className="text-sm font-semibold uppercase tracking-wide"
          style={{ color: 'var(--color-text-secondary)' }}
        >
          Sign out
        </h2>
        <Checkbox
          label="This is a shared or public device — forget my passkey prompt here"
          checked={shared}
          onCheckedChange={(checked) => setShared(checked === true)}
        />
        <div>
          <Button
            variant="outline"
            tone="neutral"
            onClick={() => void signOutOf(signOut, shared).then(onSignedOut)}
          >
            Sign out
          </Button>
        </div>
      </section>
    </div>
  )
}
