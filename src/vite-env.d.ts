/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * Convex deployment URL — no trailing slash. Written by `convex dev` into
   * `.env.local`, or set on the host. my-shell reads it in `createConvexClient`
   * and throws if it is absent (no silent default).
   */
  readonly VITE_CONVEX_URL?: string
  /**
   * The passkeys' relying-party id — the server's `PASSKEY_RP_ID`. Optional: it is used only
   * to tell the browser to forget a passkey the server no longer knows.
   */
  readonly VITE_PASSKEY_RP_ID?: string
}

/** Inlined by vite `define` (see vite.config.ts) — read via src/lib/appVersion.ts. */
declare const __APP_VERSION__: string
