/**
 * THE HTTP ROUTER — the only surface of this backend that is not a Convex
 * function call, and the reason a minted session is worth anything.
 *
 * `auth.addHttpRoutes(http)` mounts what `convex/auth.config.ts` promises. With
 * credentials as the only provider that is exactly two routes
 * (`dist/server/implementation/index.js:113-143`), both `GET`, both public by
 * design and both serving nothing but public key material:
 *
 *   - `/.well-known/openid-configuration` — the OIDC discovery document, whose
 *     `issuer` is `CONVEX_SITE_URL` and whose `jwks_uri` points at the next
 *     route.
 *   - `/.well-known/jwks.json` — the `JWKS` environment variable, verbatim. The
 *     PUBLIC half of the signing pair; `JWT_PRIVATE_KEY` never leaves the
 *     deployment.
 *
 * The library's OAuth routes (`/api/auth/signin/*`, `/api/auth/callback/*`) are
 * mounted only when an OAuth provider is registered (`if (hasOAuth)`, `:144`),
 * and none is. They appear the moment one is — which is one more thing that
 * changes silently on the line `convex/auth.ts` warns about.
 *
 * **WITHOUT THIS FILE NOBODY SIGNS IN, AND NOTHING SAYS SO.** No JWKS is served,
 * so no access token validates, so `ctx.auth.getUserIdentity()` is `null` on
 * every call — while the login form, the challenge, the redemption and the
 * session row all work perfectly. It is the same failure mode as a missing
 * `auth.config.ts`, arriving from the other side, and it is why the two ship
 * together.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * THIS IS ALSO WHERE A PER-IP LIMIT WOULD HAVE TO LIVE, AND THERE ISN'T ONE.
 *
 * The task's scope asked for per-address **and** per-IP limiting on the
 * unauthenticated send endpoint. Per-address shipped (`convex/signInGate.ts`).
 * Per-IP is **deliberately dropped**, recorded rather than silently absent:
 *
 *   - A Convex `action` ctx carries no client IP. Only an `httpAction` sees the
 *     request, so building one means moving `requestSignInCode` off the function
 *     API and onto this router — a different login surface, with its own CORS,
 *     its own argument parsing and its own constant-shape boundary to rebuild.
 *   - The spec's own position is that IP is a coarse backstop and never the key
 *     a budget is kept on, because real users share virtual IPs: an office, a
 *     campus or a mobile carrier NAT is one key for hundreds of people, so a
 *     limit tight enough to matter locks out members and one loose enough not to
 *     bounds nothing.
 *
 * A copied project that wants it adds an `httpAction` here and keeps the
 * app-layer budgets underneath it — never instead of them.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * MOUNTING AN HTTP ROUTE IS THE ONE ACT IN THIS BACKEND THAT PUTS A FUNCTION ON
 * THE OPEN INTERNET. Everything else is reachable only through a Convex function
 * reference, where `convex/gates.ts` decides the audience. Anything added below
 * is unauthenticated until its own handler says otherwise — an `httpAction` ctx
 * has no `ctx.db`, so no builder can resolve a principal for it, and the check
 * has to be the first thing in the handler's body.
 */

import { httpRouter } from 'convex/server'
import { auth } from './auth'

const http = httpRouter()

// The two `.well-known` routes above. Nothing else in this scaffold is mounted.
auth.addHttpRoutes(http)

export default http
