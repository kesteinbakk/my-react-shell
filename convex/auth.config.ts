/**
 * THE JWT TRUST CONFIG — what this deployment accepts as proof of identity.
 *
 * Convex reads this file to decide which issuer's tokens `ctx.auth` will
 * validate. Here the issuer is the deployment itself: `@convex-dev/auth` signs
 * the access token with `JWT_PRIVATE_KEY` and publishes the matching public key
 * at `<CONVEX_SITE_URL>/.well-known/jwks.json`, which `convex/http.ts` mounts.
 *
 * **WITHOUT THIS FILE NOTHING FAILS AND NOBODY IS SIGNED IN.** There is no
 * error, no warning and no failed build: `ctx.auth.getUserIdentity()` simply
 * returns `null` forever, so `getAuthUserId` returns `null`, so every gate in
 * `convex/gates.ts` throws `not_signed_in` — on a deployment where the login
 * form appears to work, because the redemption really did mint a real session.
 * That combination (sign-in succeeds, the app is empty) is what this file's
 * absence looks like from the outside, and it is why it ships beside the
 * redemption path rather than being left to the copier.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * THE ENVIRONMENT CONTRACT — four variables, and they are NOT all the same kind
 * of thing.
 *
 *   - `CONVEX_SITE_URL` — **set automatically on every Convex deployment.**
 *     Nobody provisions it. It is the HTTP-actions origin (the `.convex.site`
 *     host, not the `.convex.cloud` one), and it is both the `issuer` below and
 *     the base of the JWKS URL the OIDC document advertises
 *     (`dist/server/implementation/index.js:114-142`).
 *   - `JWT_PRIVATE_KEY` — **provisioned, required.** The RS256 signing key
 *     (`dist/server/implementation/tokens.js`, `requireEnv("JWT_PRIVATE_KEY")`).
 *     Absent, token generation throws and no sign-in completes.
 *   - `JWKS` — **provisioned, required.** The matching public JWK set, served
 *     verbatim by the `/.well-known/jwks.json` route. Absent, that route throws
 *     and no token validates.
 *   - `SITE_URL` — **provisioned, and NOT reached in this provider shape.** The
 *     library reads it only from `redirectAbsoluteUrl`
 *     (`dist/server/implementation/redirects.js:38`), which is called only on
 *     the e-mail and phone code request (`signIn.js:71`) and the OAuth callback
 *     route (`index.js:188`) — whether or not a caller passes `redirectTo`. A
 *     credentials-only sign-in never gets there. It becomes required the moment
 *     one of those providers is registered — which is the same line that flips
 *     the four properties `convex/auth.ts` names.
 *
 * `JWT_PRIVATE_KEY` and `JWKS` are a matched pair and are generated together by
 * the library's own setup step (`pnpm exec auth`, or a project script that
 * writes both). Generating one without the other produces a deployment that
 * signs tokens nothing can verify.
 *
 * **NO `.env*` FILE SHIPS WITH THIS SCAFFOLD, DELIBERATELY.** A project copied
 * from here provisions the two secrets into its own Convex deployment's
 * environment (`pnpm exec convex env set`, or the dashboard) — never into a file
 * in the repo, and never by copying another project's key. This file documents the
 * contract; it does not create it.
 * ────────────────────────────────────────────────────────────────────────────
 */

export default {
  providers: [
    {
      /**
       * The deployment signs its own tokens, so the issuer is this deployment's
       * HTTP-actions origin — the same string `/.well-known/openid-configuration`
       * reports, which is what makes the two agree by construction rather than
       * by a copied literal.
       */
      domain: process.env.CONVEX_SITE_URL,
      /**
       * The audience `@convex-dev/auth` stamps into every access token. The
       * literal `'convex'` is the library's, not a name this app chose — it must
       * match, and there is nothing to configure here.
       */
      applicationID: 'convex',
    },
  ],
}
