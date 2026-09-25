/**
 * THE CHALLENGE CORE — minting a one-time code, hashing it, and comparing the
 * hashes. Pure functions only: no ctx, no database, no decisions about who may
 * sign in. The scheduled deliver mints, the redemption path compares; both read
 * their one shared definition from here so the two halves cannot drift into
 * different code lengths or different alphabets.
 *
 * WHAT ACTUALLY BOUNDS A CODE, stated here because the natural reading of
 * "hashed, crypto-random, eight digits" is far more reassuring than the truth:
 *
 *   - **Hashing buys log and backup hygiene, and nothing else.** SHA-256 of an
 *     eight-digit code has 10^8 candidates and inverts offline in
 *     microseconds. The stored hash is equivalent to the code for anybody who
 *     can read the row. Two consequences that have to hold in the code around
 *     this file: no query reachable by the public or by a member may ever
 *     return a `signInChallenges` row, and no reader may conclude from
 *     "hashed" that the code is safe at rest.
 *   - **Expiry and single use are the real bounds**, together with the
 *     per-challenge failure cap. The redemption path checks the expiry itself
 *     rather than leaning on the retention cron: an expired row that the cron
 *     has not reached yet is still a live code if nobody looks at `expiresAt`.
 *   - **The guessing bound is a product, not a sum.** It is the per-challenge
 *     failure cap multiplied by the per-address send budget — each new code is
 *     a fresh cap. Relaxing either constant relaxes the brute-force bound, so
 *     neither can be raised without reading the other. That product bounds one
 *     address; across the deployment the third factor is the send ceiling, at
 *     most that many codes per window across all members, each with the cap.
 */

/**
 * Digits in a code. Eight is the floor the sign-in contract sets (~26.6 bits).
 *
 * That is adequate only *in combination with* single use, the short expiry
 * below and a working failure cap — on its own it is 10^8, which a machine
 * walks in an afternoon if nothing else stops it.
 */
export const SIGN_IN_CODE_DIGITS = 8

/**
 * The id of the `ConvexCredentials` provider that redeems a code — what the login
 * form passes to `useAuthActions().signIn(…)`.
 *
 * It lives here rather than beside the provider because the browser imports it,
 * and this module defines no Convex function: importing `convex/otpRedeem.ts`
 * from the client would evaluate its function definitions there (Convex's
 * `assertNotBrowser`) and ship the redemption handler in the login chunk.
 */
export const OTP_REDEEM_PROVIDER_ID = 'otp-redeem'

/**
 * How long a minted code stays redeemable.
 *
 * Ten minutes is long enough for a mail to arrive and be read, and short
 * enough that a code sitting in an unattended inbox is not a standing
 * credential. The challenge write stamps `expiresAt = now + this`; the redemption
 * path refuses a row whose `expiresAt` has passed; the retention cron deletes
 * the rows after the fact. All three read this one constant.
 */
export const SIGN_IN_CODE_TTL_MS = 10 * 60 * 1000

/**
 * Bytes at or above this are discarded rather than folded into the alphabet.
 *
 * 256 is not a multiple of 10, so `byte % 10` over the whole byte range maps
 * six extra values onto the digits 0–5 and makes them ~1.6 % likelier than
 * 6–9. That is a small bias, and it is also three lines to remove: rejecting
 * the top six values leaves 250, an exact multiple of 10, and the remainder is
 * then uniform. Rejection sampling, not modulo folding.
 */
const REJECT_BYTES_AT_OR_ABOVE = 250

/**
 * A uniformly random numeric code.
 *
 * **`crypto.getRandomValues`, never `Math.random()`.** `Math.random()` is not
 * a cryptographic source in any runtime — predictable output here is a code
 * anybody can compute rather than one they have to guess.
 *
 * **Call this from the action runtime.** Convex's query and mutation runtime
 * is deterministic by design: a function may be re-executed and has to produce
 * the same result. Whether `crypto.getRandomValues` is seeded there is a
 * question this repo has not answered, and a credential is the wrong place to
 * find out — the failure would be silent, because the codes would still look
 * random. So the scheduled deliver action (`signIn.deliverSignInCode`) mints
 * the code, where the randomness is unambiguous, and hands only its HASH to the
 * mutation that stores it.
 */
export function generateSignInCode(): string {
  let code = ''
  while (code.length < SIGN_IN_CODE_DIGITS) {
    const bytes = new Uint8Array(SIGN_IN_CODE_DIGITS)
    crypto.getRandomValues(bytes)
    for (const byte of bytes) {
      if (byte >= REJECT_BYTES_AT_OR_ABOVE) continue
      code += String(byte % 10)
      if (code.length === SIGN_IN_CODE_DIGITS) break
    }
  }
  return code
}

/**
 * The stored form of a code — SHA-256, lower-case hex.
 *
 * Unsalted and uniterated, and there is no point pretending otherwise: see the
 * module header. An eight-digit input has no dictionary to resist and no work
 * factor worth paying, because the entire keyspace is smaller than a single
 * password wordlist. This exists so that a code does not appear in a log line,
 * a database export or a backup as plaintext.
 */
export async function hashSignInCode(code: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code))
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

/**
 * Compare two code hashes without an early exit.
 *
 * **Defence in depth, and not the guarantee.** What is compared here is a
 * hash, not a code, so grinding a timing difference would require a partial
 * preimage — strictly harder than guessing the eight digits directly — and a
 * Convex round trip swamps the signal anyway. It costs three lines, so it is
 * here; what it must not do is read as the thing that stops guessing. Expiry,
 * single use and the failure cap do that.
 */
export function signInCodeHashesMatch(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let difference = 0
  for (let i = 0; i < a.length; i++) {
    difference |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return difference === 0
}
