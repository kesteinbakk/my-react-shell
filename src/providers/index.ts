// src/providers — this app's Convex-coupled providers.
//
// Scaffold source: copied from my-shell and owned outright, not imported from a
// package. `AppProviders` is the single wrapper mounted above the router — it
// composes theme + Convex + (optional) auth + (optional) i18n, and needs
// `VITE_CONVEX_URL`.
//
// The Convex Auth default provider is NOT exported here — it lives in
// `src/auth/convex-auth.tsx`, which with the sign-in wiring (`src/routes/login.tsx`,
// `src/auth/usePasskeyBackends.ts`, `AccountPasskeys.tsx`) is the only
// client code that imports `@convex-dev/auth`, so a project swapping auth changes
// nothing here.

export { AppProviders } from './AppProviders'
export type { AppProvidersProps } from './AppProviders'
export { ConvexClientProvider } from './ConvexClientProvider'
export type { ConvexClientProviderProps } from './ConvexClientProvider'
export { createConvexClient } from './convexClient'

// The auth seam contract (a type — erased at runtime). The default implementation
// is in `src/auth/convex-auth.tsx`; bring-your-own implements this type.
export type { AuthProvider, AuthProviderProps } from '../auth/seam'
