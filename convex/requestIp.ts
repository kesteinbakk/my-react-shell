/**
 * THE ONE READER OF THE CALLER'S IP.
 *
 * The per-IP ceiling (`convex/signInIpGuard.ts`) keys on the address the request
 * came from. Convex reports it on the action and mutation context as
 * `ctx.meta.getRequestMetadata().ip`: the address of the connection the public
 * call arrived on, not a header the caller wrote.
 *
 * **ONLY THE PUBLIC ENTRY POINT READS IT** — `signIn.requestSignInCode` — and
 * passes it down as a REQUIRED argument. Two platform facts make that the only
 * shape that holds: a scheduled or cron function has no caller and reads `null`
 * here, and a function reached through `runMutation` inherits its parent's
 * request metadata, so a reader further down would be correct today only by
 * inheritance and wrong the day the call moves behind the scheduler.
 *
 * **`null` IS NOT DEFAULTED.** It is typed `string | null` and handed on as it
 * came; the ceiling refuses a null like an over-limit caller. A public call always
 * carries an address, so a null there is an anomaly to surface, never a case to
 * wave through (`docs/code/readme.md` → *Rules*: a guard names the one safe case).
 *
 * **ONE FUNCTION IN ITS OWN MODULE ON PURPOSE.** `convex-test` builds contexts
 * with no `meta`, so every suite that drives the public endpoint replaces this
 * module with `vi.mock('./requestIp', …)` and chooses the address per test.
 * Folding this into `signIn.ts` would take that seam away.
 *
 * Function-free — no Convex function is defined here — so it adds a module to
 * `_generated/api.d.ts` and nothing to the API.
 */

/** The slice of a context this module reads — an action's and a mutation's both have it. */
interface WithRequestMetadata {
  meta: { getRequestMetadata(): Promise<{ ip: string | null }> }
}

/** The address the current public call came from, or `null` when the platform
 *  supplied none. */
export async function requestIp(ctx: WithRequestMetadata): Promise<string | null> {
  const metadata = await ctx.meta.getRequestMetadata()
  return metadata.ip
}
