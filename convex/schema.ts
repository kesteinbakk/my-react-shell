import { authTables } from '@convex-dev/auth/server'
import { defineSchema, defineTable } from 'convex/server'
import { type Infer, v } from 'convex/values'
import { passkeyTables } from './passkeys/tables'

/**
 * What became of one thing somebody typed into a sign-in field.
 *
 * `not-registered` and `inactive` exist only under **closed** membership,
 * which is what this scaffold ships: they are the two ways a well-formed
 * address can be refused by a registry. An app that opens sign-up deletes both
 * literals — and, more importantly, deletes the registry read that produces
 * them, because an open request path that consults registration state is an
 * enumeration oracle wearing a different hat.
 *
 * None of these outcomes is ever returned to the caller. The request endpoint
 * answers identically on every branch; the outcome is written here so an
 * operator can see what the login surface is doing, and so the send budget has
 * something to count.
 */
export const signInOutcome = v.union(
  v.literal('sent'),
  v.literal('invalid-address'),
  v.literal('not-registered'),
  v.literal('inactive'),
  v.literal('throttled'),
  v.literal('send-failed'),
  v.literal('redeem-failed'),
)
export type SignInOutcome = Infer<typeof signInOutcome>

export default defineSchema({
  /**
   * THE SPREAD COMES FIRST, AND THE ORDER IS LOAD-BEARING.
   *
   * `{ ...authTables, users: … }` overrides the library's `users`.
   * `{ users: …, ...authTables }` silently reverts to it — the same keys, the
   * other way round, no error, a clean typecheck, and a `users` table with
   * `email` optional and no `isActive` at all. Every gate in this backend then
   * reads a field the schema does not have, and the compiler agrees with them,
   * because `Doc<"users">` is derived from whichever definition won.
   *
   * Nothing catches that but the order of two lines. Do not reorder them.
   */
  ...authTables,

  /**
   * People. One row per person who may use the app, and nothing else.
   *
   * An explicit key **replaces** the library's definition wholesale, so the
   * library's seven columns and BOTH of its indexes are restated verbatim
   * below. Dropping either index would break the library's own account
   * lookups, and nothing in this codebase would fail to say so. In particular
   * the index is named `email`, not `by_email`: that name is the library's
   * (`implementation/types.js`), and the house `by_*` convention does not
   * apply to a table the library also reads.
   *
   * MEMBERSHIP IS CLOSED. A row here is written by registration — a deliberate
   * act by an operator — and never by anything typed into a sign-in field.
   * Sign-in *finds* a row; it cannot create one. `users` is also the only
   * people table: there is no separate registry beside it, so the erase path
   * starts here and everything user-keyed keys on `users._id`.
   *
   * Uniqueness of `email` is enforced by the registration write, not by the
   * schema — Convex has no unique constraint. That write is the only place
   * allowed to insert into this table.
   */
  users: defineTable({
    // --- The library's own columns, restated verbatim ------------------------
    name: v.optional(v.string()),
    image: v.optional(v.string()),
    /**
     * The person's address, normalised (`authGate.normalizeEmail`).
     *
     * **Required, where the library has it optional.** This is the identifier
     * the whole sign-in path keys on: a row without one describes somebody who
     * can never sign in, which is not a state closed membership has any use
     * for. Requiring it is safe here only because no library path inserts into
     * this table in this provider shape — an app that registers an OAuth
     * provider is handed profiles that may carry no address at all (Facebook's
     * own documentation says so), and must widen this back to
     * `v.optional(v.string())` before that insert can succeed.
     */
    email: v.string(),
    emailVerificationTime: v.optional(v.number()),
    phone: v.optional(v.string()),
    phoneVerificationTime: v.optional(v.number()),
    isAnonymous: v.optional(v.boolean()),

    // --- This app's columns --------------------------------------------------
    /**
     * May this person use the app right now?
     *
     * **Required, never `v.optional`.** An absent field must not mean allowed:
     * optional here would make `isActive !== false` pass for a row that never
     * decided, and the gates would then grant access on the absence of a deny
     * signal. Required forces every inserter to state an answer, and lets the
     * gates test for a present, positive `=== true`.
     *
     * Deactivation is also the only revocation this backend has, so it has to
     * work on the worst day: the access token lives an hour and the session
     * thirty days, and the library refreshes tokens from the session row alone
     * without ever consulting this table. A gate that checks only that
     * somebody is signed in would let a deactivated person keep working
     * indefinitely — which is why every gate loads this row on every call.
     */
    isActive: v.boolean(),
    /**
     * May this person read the operator surfaces — the attempt record and
     * anything else that exposes other people's data?
     *
     * Required for the same reason as `isActive`, in the other direction:
     * absent must not mean admin, and it must not mean "undecided" either.
     */
    isAdmin: v.boolean(),
  })
    .index('email', ['email'])
    .index('phone', ['phone']),

  /**
   * THE CHALLENGE — a one-time code somebody asked for at an address.
   *
   * This is what a login field writes. It is not an identity: it names an
   * address as typed and says nothing about whether anybody controls it. The
   * `users` row appears only once the code comes back.
   *
   * KEYED AND INDEXED ON THE NORMALISED ADDRESS ALONE, AND THERE IS **NO
   * INDEX ON `codeHash`** — that absence is a security control, not an
   * omission. An index on the hash is what makes a bare code redeemable: with
   * one, a caller who submits nothing but `?code=NNNNNNNN` has a lookup key
   * and can walk the keyspace against every live challenge at once. Without
   * one, a redemption that does not name the address has nothing to look up,
   * and the hash comparison is a check performed *inside a row you could only
   * find by naming the address*. The property is structural; it is not a check
   * somebody could simplify away, and it must not be replaced by one. Do not
   * add `.index('by_code_hash', ['codeHash'])` here, however convenient a
   * lookup by code later looks.
   *
   * (The library's own bare-`?code=` route — `auth:signIn({ params: { code } })`
   * with no provider, which reaches `verifyCodeAndSignIn` whatever this app
   * does — is closed by a *different* fact: `authVerificationCodes` is always
   * empty, because every writer of it needs an e-mail, phone or OAuth provider
   * and none is registered. That one re-opens the moment a provider is added.)
   *
   * A re-issued code REPLACES the address's previous challenge rather than
   * joining it. Two live codes per address would multiply the guessing surface
   * by the send budget.
   *
   * NO QUERY MAY EVER RETURN A ROW OF THIS TABLE. The stored hash is
   * equivalent to the code (see `signInChallengeCore.ts`), so handing a row to
   * a client hands over the code.
   */
  signInChallenges: defineTable({
    /**
     * The address as normalised by `authGate.normalizeEmail`, capped at
     * `authGate.MAX_STORED_EMAIL_LENGTH`.
     *
     * A row keyed on a mutable string rather than on an id is a deliberate
     * exception to the house rule that references are ids: a challenge must be
     * keyed *before* any identity exists, which is the entire point of it.
     * That exception has a cost the erase path has to pay — a person has two
     * keys, `users._id` and their address, and a `users._id` walk cannot see
     * this table at all.
     */
    email: v.string(),
    /** SHA-256 hex of the code. Log hygiene only — see `signInChallengeCore.ts`. */
    codeHash: v.string(),
    /** Checked at redemption, not merely pruned: an unpruned expired row is a live code. */
    expiresAt: v.number(),
    /**
     * Failed redemptions against THIS challenge.
     *
     * **Required, and on the challenge row rather than in a table of its own.**
     * Two reasons, both structural. It puts single use and the failure cap
     * behind one enforcement point, so one mutation can read, compare,
     * increment and delete atomically — and atomicity is the whole of the cap
     * under parallel guessing, where separate reads all see the pre-attempt
     * value. And it makes the counter impossible to key on anything but the
     * value the challenge lookup used: a counter kept in its own table could
     * be keyed on the raw submitted address while the lookup used the
     * normalised one, handing an attacker a fresh cap per casing variant.
     */
    failedAttempts: v.number(),
  })
    // The only way in: name the address.
    .index('by_email', ['email'])
    // The retention prune's range. Without it the prune is a full table scan.
    .index('by_expires', ['expiresAt']),

  /**
   * THE ATTEMPT RECORD — what somebody typed into a sign-in field, and what
   * became of it.
   *
   * Keyed on (normalised address, outcome, window) with a `count`, so a flood
   * of one string is one row growing a counter rather than a row per attempt.
   * That is what bounds the table structurally; the length cap on the stored
   * address bounds each row.
   *
   * It is the send ledger as well as the audit log: the per-address budget
   * counts `sent` rows in the window and the deployment ceiling counts them
   * across every address, which is why no second send-log table exists.
   *
   * ADMIN-ONLY TO READ. An address a stranger typed into a public login box is
   * personal data about somebody who may have no relationship with this app at
   * all. No query exposes this table; if one is ever added it goes through the
   * admin gate.
   *
   * RETENTION IS PART OF THE TABLE: rows are deleted on a schedule by the
   * prune cron. The necessity ends when the window they describe is over.
   */
  signInAttempts: defineTable({
    /** Normalised and capped to `authGate.MAX_STORED_EMAIL_LENGTH` — the same deliberate string key as above. */
    email: v.string(),
    outcome: signInOutcome,
    /** `floor(at / window) * window` — the bucket this counter covers. */
    windowStart: v.number(),
    count: v.number(),
    firstAt: v.number(),
    lastAt: v.number(),
    /**
     * Stamped on the `sent` row when its code is redeemed, best effort: a
     * missing attempt row never fails a sign-in, while a missing `users` row
     * always does.
     */
    verifiedAt: v.optional(v.number()),
  })
    // The budget read and the counter upsert: this address, this outcome, this window.
    .index('by_email_outcome_window', ['email', 'outcome', 'windowStart'])
    // The deployment-wide ceiling: every `sent` row in the window, address-independent.
    // A per-address limit alone bounds nothing when the attacker picks the addresses.
    .index('by_outcome_window', ['outcome', 'windowStart'])
    // The retention prune's range.
    .index('by_window', ['windowStart']),

  /**
   * THE REQUEST QUEUE — one row per call to the public sign-in endpoint, carrying
   * the address to the scheduled decision by the row's id.
   *
   * It exists so that the scheduler is handed an id and never an address:
   * `_scheduled_functions` persists the arguments of every scheduled call, and no
   * app code can delete a row there. The public endpoint inserts one row and
   * schedules `signIn.processSignInRequest` with its id; that decision deletes the
   * row as its first write (`convex/signIn.ts`).
   *
   * **ONE ROW PER REQUEST, ALWAYS INSERTED, NEVER UPSERTED.** An upsert reads
   * before it writes, and whether a row for this address already exists is a fact
   * about somebody else's activity — the request path's timing would then say
   * "this address was asked for recently". That is also why this is not the
   * attempt record: `signInAttempts` aggregates per (address, outcome, hour), so
   * writing there is an insert the first time and a patch after.
   *
   * **Bounded by drain, not by structure** — unlike `signInAttempts`, whose
   * aggregation bounds it. The decision deletes each row within seconds; what
   * bounds the rest is the prune, at `signInGate.SIGN_IN_REQUEST_RETENTION_MS`
   * (`crons.ts` → `pruneSignInRequests`), measured from the built-in
   * `_creationTime` and applied whatever became of the row. Under a flood the
   * table holds the backlog.
   *
   * PERSONAL DATA, AND NO QUERY EVER RETURNS IT: every row is an address somebody
   * typed into a public login box. The erase path walks it by address
   * (`convex/memberRemoval.ts`).
   */
  signInRequests: defineTable({
    /**
     * The address as normalised by `authGate.normalizeEmail`, in the form
     * `signInGate.signInRequestEmail` gives it: whole, or — when longer than
     * `authGate.MAX_STORED_EMAIL_LENGTH` — capped one character above it, so the
     * decision still refuses it as overlong.
     */
    email: v.string(),
  })
    // The erase path's address walk. The prune ranges on the built-in `by_creation_time`.
    .index('by_email', ['email']),

  /**
   * THE PER-IP CEILING'S COUNTER — how many sign-in code requests one caller key
   * made in one attempt window. Read and written on the request path BEFORE the
   * request row, and the only thing that path reads (`convex/signInIpGuard.ts`).
   *
   * One row per (IP key, window), counting ADMITTED requests up to
   * `signInGate.MAX_REQUESTS_PER_IP_PER_WINDOW` and no further: a refused request
   * writes nothing, so a flood from one key stops changing its row at the ceiling.
   *
   * **AN IP KEY IS PERSONAL DATA, AND RETENTION IS THE WINDOW ITSELF.** Nothing
   * reads a row once its hour has ended, so `crons.ts` → `pruneSignInIpCounters`
   * deletes it then: no row outlives its window by more than the hourly run's
   * offset. No query returns this table.
   *
   * **The erase path does not walk it, and has nothing to walk it by.** It holds
   * neither of a person's two keys (`convex/memberRemoval.ts`): no `users._id` and
   * no address. The request path never joins them — the key is written here, the
   * address in `signInRequests`, and nothing links the two rows — so no erasure
   * request names a row of this table. The one-hour retention is what bounds it.
   */
  signInIpCounters: defineTable({
    /** `signInIpGuard.ipKey` of the caller's IP: an IPv4 address, or an IPv6 /64. */
    ipKey: v.string(),
    /** `signInGate.attemptWindowStart` — the hour this counter covers. */
    windowStart: v.number(),
    /** Requests admitted from this key in this window. Never above the ceiling. */
    requests: v.number(),
    /**
     * When the first request over the ceiling arrived in this window. Stamped once,
     * with the one log line a window gets, so later refusals write and log nothing.
     */
    refusedAt: v.optional(v.number()),
  })
    // The ceiling's read and write: this key, this window.
    .index('by_ip_window', ['ipKey', 'windowStart'])
    // The retention prune's range.
    .index('by_window', ['windowStart']),

  /**
   * Passkeys: the credential store, a stored «Don't ask again» to the offer, the link from a
   * session to the passkey that signed it in, and the one-shot ceremony challenges.
   * See `passkeys/tables.ts`.
   */
  ...passkeyTables,

  /**
   * The build the deployment is currently serving — one row, rewritten on each
   * release. A tab compares its own baked-in build against this to notice that it
   * has been overtaken; nothing else reads or writes it.
   */
  releaseMeta: defineTable({
    /** Package version of the released build, e.g. `1.4.0`. */
    version: v.string(),
  }),
})
