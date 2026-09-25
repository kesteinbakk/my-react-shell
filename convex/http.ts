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
 * The unauthenticated send endpoint is limited per address
 * (`convex/signInGate.ts`). Per-IP limiting is **deliberately absent**, and this
 * is the record of why, and of what the absence costs:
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
 * **The cost is real, and it lands on the scheduler.** `requestSignInCode`
 * returns after one short write, but every call is one scheduled job until its
 * decision runs, and the scheduler runs no more of those at once than the plan's
 * concurrent-scheduled-job limit. A script that outpaces it builds a backlog:
 * every legitimate code waits behind it, the wait outlasts the flood, and at the
 * platform's cap on outstanding scheduled functions every mutation in the
 * deployment that schedules fails. `convex/signIn.ts` → *What a flood costs*
 * carries the numbers. Nothing here stops it.
 *
 * A copied project expecting hostile traffic adds the per-IP front end here — an
 * `httpAction` keyed on the client IP, or with Convex's rate-limiter component —
 * and makes `requestSignInCode` internal behind it, since a public action can be
 * called around any front end. It keeps the app-layer budgets underneath —
 * never instead of them — and keeps the request path deciding nothing: a
 * decision moved back in front of the reply hands back the timing oracle the
 * scheduler hand-off closes.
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
