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
 * THE PER-IP LIMIT DOES NOT LIVE HERE, AND MUST NOT.
 *
 * The unauthenticated send endpoint is limited per address and per deployment
 * (`convex/signInGate.ts`), and per caller IP on the request path itself:
 * `requestSignInCode` reads the caller's address from
 * `ctx.meta.getRequestMetadata().ip` (`convex/requestIp.ts`), and
 * `enqueueSignInRequest` refuses a key past
 * `signInGate.MAX_REQUESTS_PER_IP_PER_WINDOW` before the request is recorded or
 * scheduled (`convex/signInIpGuard.ts`). So the flood cost that lands on the
 * scheduler — `convex/signIn.ts` → *What a flood costs* — is bounded per key
 * without a router.
 *
 * **A front end here would guard nothing.** `requestSignInCode` is a public
 * action, callable at the deployment URL by anyone; a limit on a route in front
 * of it is a limit a caller simply walks around by calling the action directly.
 * The limit has to sit where every call passes, which is the action.
 *
 * IP stays a coarse backstop and never the key a budget is kept on: an office, a
 * campus or a mobile carrier NAT is one key for hundreds of people, which is why
 * the per-address budget and the deployment ceiling stay underneath it, never
 * replaced by it.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * EVERY PUBLIC FUNCTION IN THIS BACKEND IS ON THE OPEN INTERNET ALREADY, NOT
 * ONLY WHAT IS MOUNTED HERE. The deployment URL ships in the client bundle, and
 * any public `query`, `mutation` or `action` can be called at it by anyone, from
 * anything — no browser, no form and no page of this app required. What keeps a
 * function off that surface is being internal (every `system*` builder in
 * `convex/gates.ts`); what decides who may call a public one is the builder it is
 * defined with — `memberMutation` and `adminQuery` check the caller on every
 * call, `publicAction` and `publicQuery` admit anyone. A route mounted here
 * differs in one way: no builder can guard it. An `httpAction` ctx has no
 * `ctx.db`, so no builder can resolve a principal for it — anything added below
 * is unauthenticated until its own handler says otherwise, and the check has to
 * be the first thing in the handler's body.
 */

import { httpRouter } from 'convex/server'
import { auth } from './auth'

const http = httpRouter()

// The two `.well-known` routes above. Nothing else in this scaffold is mounted.
auth.addHttpRoutes(http)

export default http
