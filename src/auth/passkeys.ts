import { ConvexError } from 'convex/values'
import { createPasskeyHint, createThisDevicePasskeys } from '@kesteinbakk/my-kit/auth'

/**
 * The browser's passkey memory, created once per app: the hint that opens the passkey
 * prompt on arrival, and «this device» for the passkey list. A copied project renames
 * the keys, and — when its hosts share a parent domain (`app.` and `portal.`) — gives
 * the hint a `domain`. The guide: `docs/specifications/auth.md`.
 */
export const passkeyHint = createPasskeyHint({ key: 'my-shell.passkey.hint' })
export const thisDevice = createThisDevicePasskeys('my-shell.passkey.thisDevice')

/**
 * The relying-party id, for telling the browser to forget a passkey the server no longer
 * knows. Optional: unset, the browser is simply not told. It is the server's
 * `PASSKEY_RP_ID` (`convex/passkeys/ceremonyOrigin.ts`).
 */
export const PASSKEY_RP_ID: string | undefined = import.meta.env.VITE_PASSKEY_RP_ID

/** The `code` a Convex refusal carries (`{ code }` as `ConvexError` data), or `null`. */
export function refusalCode(error: unknown): string | null {
  if (!(error instanceof ConvexError)) return null
  const data: unknown = error.data
  if (typeof data !== 'object' || data === null || !('code' in data)) return null
  return typeof data.code === 'string' ? data.code : null
}

/** Sign out. On a shared device the passkey hint goes too, so the next person is not prompted. */
export async function signOutOf(signOut: () => Promise<void>, sharedDevice: boolean): Promise<void> {
  if (sharedDevice) passkeyHint.clear()
  await signOut()
}
