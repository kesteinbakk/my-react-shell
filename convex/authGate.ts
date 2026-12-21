/**
 * THE ONE ADDRESS NORMALISER, and the shape check that goes with it.
 *
 * Every path that touches a typed-in address goes through `normalizeEmail`:
 * the registration write that creates a `users` row, the request path that
 * queues a `signInRequests` row, the decision that files the attempt record —
 * whose `sent` row keys the challenge — the redemption path that looks the
 * challenge up, and the erase path's address walk. There is exactly one definition
 * and nothing re-implements it, because the *sharing* is the security
 * property, not the normalisation:
 *
 *   - A challenge is keyed on the normalised address. If the write normalised
 *     and the read did not (or normalised differently), `Foo@Example.com` and
 *     `foo@example.com` would be two keys for one mailbox — which hands an
 *     attacker a fresh failed-attempt counter per casing variant while every
 *     variant still points at the same person's inbox.
 *   - The registration write and the sign-in lookup must agree on the stored
 *     form, or a registered person's address is simply not found and closed
 *     membership admits nobody.
 *
 * Both functions are pure string predicates with no ctx and no database
 * access, so the Convex query, mutation and action runtimes can all reach
 * them — and so can the browser: the login route (`src/routes/login.tsx`)
 * runs this exact check before it requests a code.
 *
 * **THAT BROWSER IMPORT IS WHY THIS MODULE HAS NO IMPORTS AND DEFINES NO CONVEX
 * FUNCTION, AND IT MUST STAY THAT WAY.** Whatever this file imports ships in the
 * login chunk, and a Convex function defined here would be evaluated in the
 * browser (Convex's `assertNotBrowser`). Anything that needs a ctx belongs in
 * the module that calls these.
 */

/**
 * The longest address that is ever stored, from RFC 5321's 254-character
 * ceiling on a forward path.
 *
 * It is a storage cap, not a courtesy: the attempt record writes a row for
 * *whatever* somebody typed, including a megabyte of paste, and an
 * unauthenticated endpoint that stores the caller's string unbounded is a
 * cheap way to grow the table. `isValidEmail` refuses anything longer, and
 * `capStoredEmail` truncates on the refusal paths that still have to record
 * what was attempted.
 */
export const MAX_STORED_EMAIL_LENGTH = 254

/**
 * The canonical stored form of an address: trim, then lowercase.
 *
 * Deliberately conservative. It does **not** strip `+tag` suffixes or
 * Gmail-style dots: those are a *routing* equivalence some providers happen to
 * implement, not an identity equivalence, and collapsing them would merge two
 * addresses a registrar may have deliberately registered as two people.
 */
export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase()
}

/**
 * `local@domain.tld` — no whitespace, a non-empty local part, and a domain
 * with at least one dot.
 *
 * The final label is at least two characters of Unicode letters, digits and
 * hyphens, starting with a letter — permissive enough for every real TLD, punycode
 * (`xn--p1ai`) and raw IDN (`рф`) alike, and strict enough that a pasted path
 * does not ride along on the end: `a@b.com/reset` would otherwise satisfy a
 * `[^\s@.]{2,}` tail and be stored as a perfectly good address.
 */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[\p{L}][\p{L}\p{N}-]+$/u

/**
 * Characters that cannot appear in an unquoted address at all — RFC 5322
 * specials, none of them in `atext` — but that do appear in what people
 * actually paste into a login box.
 *
 * `mailto:a@b.com` and `https://a@b.com` both satisfy `EMAIL_SHAPE` on their
 * own, parsing as the local parts `mailto:a` and `https://a`, and both are what
 * a pasted link puts in the field. The colon closes both. Angle brackets close
 * the third paste, `Name <a@b.com>`.
 *
 * `/` is deliberately NOT here: it *is* valid `atext`, so banning it would make
 * this check stricter than what a mail provider will deliver to — and a person
 * whose real address it refused would be locked out, told by the login form
 * that their own address is not a valid one.
 */
const NOT_AN_ADDRESS = /[:;,<>"\\]/

/**
 * Is this a plausibly-deliverable address?
 *
 * **Expects an already-normalised string** — call `normalizeEmail` first. The
 * check is deliberately PERMISSIVE: it must never be stricter than what the
 * mail provider will actually deliver to, so it rejects only clearly-malformed
 * input. It is not a deliverability guarantee; the code round-trip is the only
 * real proof that a mailbox exists and that the person asking controls it.
 *
 * It returns a verdict and never throws, which is the shape the calling
 * endpoint needs: the unauthenticated request path answers identically for a
 * malformed address and a well-formed one, folding a `false` here into the
 * same information-free refusal as every other branch. Refusing at the
 * argument boundary instead — a Convex validator narrower than the handler —
 * would answer a malformed address with a validation error and a well-formed
 * one with `null`, which is an enumeration oracle assembled out of two
 * decisions that each looked reasonable alone.
 */
export function isValidEmail(normalized: string): boolean {
  if (normalized.length === 0) return false
  if (normalized.length > MAX_STORED_EMAIL_LENGTH) return false
  if (NOT_AN_ADDRESS.test(normalized)) return false
  return EMAIL_SHAPE.test(normalized)
}

/**
 * The form an address is stored in when the row has to be written even though
 * the address did not pass `isValidEmail` — the `invalid-address` attempt row
 * being the whole of that case.
 *
 * Truncation, never rejection: refusing to record the attempt would leave the
 * one endpoint a stranger can reach with no record of having been reached.
 */
export function capStoredEmail(normalized: string): string {
  return normalized.slice(0, MAX_STORED_EMAIL_LENGTH)
}
