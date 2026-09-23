import { ConvexAuthProvider } from '@convex-dev/auth/react'
import type { AuthProviderProps } from './seam'

/**
 * The default auth provider: Convex Auth (`@convex-dev/auth`) — runs entirely in
 * Convex, with no auth server and no cross-domain cookies.
 *
 * This module and the sign-in form beside it (`sign-in-form.tsx`) are the ONLY
 * places the app imports `@convex-dev/auth`: a project wiring its own auth
 * (Better Auth, SSO, …) replaces those two files and drops the dependency.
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
