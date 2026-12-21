/**
 * THE CONVEX AUTH WIRING. Everything that decides anything lives elsewhere —
 * `convex/signInGate.ts` and `convex/signIn.ts` (the request half),
 * `convex/otpRedeem.ts` (the redemption half), `convex/registration.ts` (the one
 * `users` insert), `convex/gates.ts` (who may call what), `convex/passkeys/` (the
 * passkey door). This file registers the two providers and closes one library default.
 *
 * **The module name and these five exports are both load-bearing.** The library
 * addresses them by literal string: the React client calls `"auth:signIn"`
 * (`dist/react/client.js:111,143`) and the server's own `callSignIn` calls
 * `ctx.runMutation("auth:store", …)`
 * (`dist/server/implementation/mutations/signIn.js:17`). Renaming this file or
 * dropping an export from the destructure breaks sign-in at runtime with
 * nothing failing to compile.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * TWO CREDENTIALS PROVIDERS, AND WHAT THE ABSENCE OF ANY OTHER BUYS.
 *
 * `OtpRedeem` (the mailed code) and `PasskeyCredentials` (`passkeys/provider.ts`, the
 * passkey assertion) are both `ConvexCredentials` providers: each decides everything in
 * an internal mutation of this app's and hands the library a `userId` — the passkey one
 * a `sessionId` too, so the session can be linked to the passkey. **No e-mail, phone or OAuth
 * provider is registered**, and four separate properties of this backend rest on
 * that single fact:
 *
 *   1. **`users` cannot be inserted into by the library.** The library's one
 *      `users` insert (`users.js:74`) runs inside `upsertUserAndAccount`
 *      (`dist/server/implementation/users.js:2-6`), whose four call sites are
 *      `createVerificationCode`, `verifyCodeAndSignIn`, `userOAuth` and
 *      `createAccountFromCredentials` — none of which is reachable with only a
 *      credentials provider and no `createAccount` call. Registration is the one
 *      writer (`convex/registration.ts`).
 *   2. **There is no second code-request front door**, so there is no ticket.
 *      With `ResendOTP` registered, `auth:signIn` reaches `createVerificationCode`
 *      — which inserts `users` + `authAccounts` BEFORE the send — having passed
 *      none of this app's gates. `convex/signInGate.ts` carries the long form.
 *   3. **The library's bare-`?code=` route is inert.** `auth:signIn({ params: { code } })`
 *      with no provider routes straight into `verifyCodeAndSignIn` whatever this
 *      app does; it finds nothing because `authVerificationCodes` has no writer
 *      without one of those providers.
 *   4. **The `createOrUpdateUser` callback below never runs**, which is why it
 *      is a throw rather than a lookup.
 *
 * **A copier who registers `ResendOTP` — and they will, because they need real
 * mail — flips all four in one line.** That change is not "add a provider"; it
 * is add a provider, add the ticket, re-check the redemption path, and replace
 * the callback body. A structural test pinning this array to credentials-only is
 * the cheapest thing that turns that silent flip into a failing test naming what
 * else must change.
 * ────────────────────────────────────────────────────────────────────────────
 */

import { convexAuth } from '@convex-dev/auth/server'
import { ConvexError } from 'convex/values'
import { OtpRedeem } from './otpRedeem'
import { PasskeyCredentials } from './passkeys/provider'

/**
 * What the `createOrUpdateUser` callback throws. It should never be seen; if it is, the
 * provider list grew and this file did not.
 */
export const AUTH_CALLBACK_UNREACHABLE = 'auth_callback_unreachable'

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  /**
   * Credentials only. See the module header for the four properties that
   * depend on this array staying exactly this long.
   */
  providers: [OtpRedeem, PasskeyCredentials],

  callbacks: {
    /**
     * AN UNCONDITIONAL THROW, AND IT IS NOT DEAD CODE — it is a live refusal
     * holding a library default shut.
     *
     * **It is unreachable in this provider shape, and that is documented rather
     * than assumed.** `dist/server/types.d.ts:143-144`, verbatim: *"For
     * 'credentials' providers, the callback is only called when `createAccount`
     * is called."* Nothing in this backend calls `createAccount`. The membership
     * decision is therefore NOT here — it is `registration.findMemberByEmail`
     * plus the `isActive` check, inside `otpRedeem.consumeSignInChallenge`,
     * which is the code that actually runs. A lookup written here would be a
     * gate in a function that never executes: the most expensive kind of
     * comment.
     *
     * **So why define it at all.** Because its presence is what keeps the
     * library's own `defaultCreateOrUpdateUser` out of reach
     * (`dist/server/implementation/users.js:14-20` takes the custom callback
     * when one is defined and falls through to the default otherwise). That
     * default is an account-takeover path: for an `oauth`/`oidc` provider it
     * computes `emailVerified` from `allowDangerousEmailAccountLinking !== false`
     * and then LINKS A SIGN-IN TO AN EXISTING USER ROW BY E-MAIL ADDRESS
     * (`users.js:21-27` and the branches under it). If a provider is ever added
     * to the array above, this throw is what turns "silently linked into
     * somebody else's account" into a loud, immediate failure at the exact line
     * that has to be rewritten.
     *
     * **Do not replace this with a lookup when adding a provider.** Replace it
     * with the spec's closed set — ticket, `.take(2)`, exactly one row or throw,
     * every other `type` throws — and add the ticket to the request path in the
     * same change.
     *
     * (`createOrUpdateUser` and `afterUserCreatedOrUpdated` are MUTUALLY
     * EXCLUSIVE: the library calls the second only when the first is absent. A
     * project that needs the after-hook for its own stamping cannot have this
     * throw, and has to close the default some other way.)
     */
    async createOrUpdateUser() {
      throw new ConvexError({ code: AUTH_CALLBACK_UNREACHABLE })
    },

    /*
     * `beforeSessionCreation` IS DELIBERATELY NOT WIRED, and this paragraph is
     * the record of that decision rather than an omission somebody should fix.
     *
     * The seam exists (`dist/server/types.d.ts:181-206`) and runs inside the
     * transaction that inserts the session row
     * (`dist/server/implementation/sessions.js:40-41`), rejecting by throwing.
     * Its own docstring gives a banned-user check as the example, so it looks
     * exactly like the place this app's liveness check belongs.
     *
     * It is not, for two reasons that have to be read together:
     *
     *   - **It cannot cover the case that matters.** `createSession` is called
     *     only when a NEW session is made. `refreshSessionImpl` reuses the
     *     existing session row and enters no callback at all, so a person
     *     deactivated after signing in refreshes tokens past this seam for the
     *     session's full thirty days. The control that closes that is
     *     `gates.requireMember`'s `users` read on EVERY call, and
     *     nothing else can be.
     *   - **What it could cover is already covered.**
     *     `otpRedeem.consumeSignInChallenge` runs the same membership gate in
     *     the same transaction that spends the code, so the request→redemption
     *     window is closed there. Wiring this as well would leave one gate with
     *     two enforcement points that can disagree, and a second refusal reading
     *     as load-bearing when the first is what holds — the failure mode this
     *     whole backend is written against.
     *
     * The residual it leaves is the milliseconds between `authorize` returning
     * and the session row being inserted. A person deactivated inside that
     * window gets a session and loses it on their next gated call. That is the
     * same latency every other revocation has here, and it is the reason the
     * revocation guarantee is stated as "from the next call onward" rather than
     * "immediately".
     *
     * Wiring it is the obvious move, and it is declined on the two grounds
     * above; the residual window is the price, and it is named.
     */
  },

  /*
   * `signIn: { maxFailedAttempsPerHour }` IS DELIBERATELY NOT SET.
   *
   * It configures the library's per-identifier cap inside `verifyCodeAndSignIn`
   * — a function this backend's redemption path never enters, because the code
   * is this app's and the comparison is `otpRedeem.consumeSignInChallenge`'s. It
   * would bound nothing here, and a line in this file that appears to cap failed
   * sign-ins while capping nothing is worse than its absence: the next reader
   * counts it as a control.
   *
   * The cap that does bound guessing is `otpRedeem.MAX_REDEEM_ATTEMPTS_PER_CHALLENGE`,
   * multiplied by `signInGate.MAX_SENDS_PER_ADDRESS_PER_WINDOW` per address, and
   * by `signInGate.DEPLOYMENT_MAX_SENDS_PER_WINDOW` across all members. A copier who
   * registers an e-mail provider must set this one too, at that point, tight.
   *
   * `session: { … }` is likewise unset: the library's defaults stand (one-hour
   * access token, thirty-day session). Session lifetime is NOT the revocation
   * mechanism here and shortening it is not a substitute for one — every gate
   * re-reads `users`, which is what makes deactivation take effect on the next
   * call rather than at token expiry. See `convex/gates.ts`.
   */
})
