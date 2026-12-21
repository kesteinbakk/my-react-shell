import { ConvexAuthProvider } from '@convex-dev/auth/react'
import type { AuthProviderProps } from './seam'

/**
 * The default auth provider: Convex Auth (`@convex-dev/auth`) — runs entirely in
 * Convex, with no auth server and no cross-domain cookies.
 *
 * This module and the sign-in wiring beside it (`src/routes/login.tsx`,
 * `usePasskeyBackends.ts`, `AccountPasskeys.tsx`) are the ONLY
 * client code that imports `@convex-dev/auth`. The backend under `convex/` is
 * built on it too, so a project wiring its own auth (Better Auth, SSO, …)
 * replaces both halves before it can drop the dependency — `docs/specifications/auth.md`
 * → *Bring your own* lists them.
 *
 * Pass it to `<AppProviders>`:
 *
 * ```tsx
 * import { AppProviders } from './providers'
 * import { ConvexAuthDefaultProvider } from './auth/convex-auth'
 *
 * <AppProviders authProvider={ConvexAuthDefaultProvider}>{…}</AppProviders>
 * ```
 */
export function ConvexAuthDefaultProvider({ client, children }: AuthProviderProps) {
  return <ConvexAuthProvider client={client}>{children}</ConvexAuthProvider>
}
