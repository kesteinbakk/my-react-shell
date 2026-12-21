import { defineTable } from 'convex/server'
import { v } from 'convex/values'

/**
 * The passkey tables, spread into `schema.ts`. Nothing here is written by a public
 * function: a passkey row is written by `enrol.finishRegistration` (a signed-in
 * person's own call) and read by the sign-in mutation; challenges are minted by the two
 * `begin` actions and burnt by the function that finishes the ceremony.
 */

/** What a ceremony's challenge was minted for. A `register` one cannot be spent as a `sign_in` one. */
const challengeBase = {
  /** SHA-256 hex of the challenge. The raw challenge is never stored. */
  challengeHash: v.string(),
  /** The origin the client named at `begin`; verification pins `clientDataJSON.origin` to it. */
  origin: v.string(),
  rpId: v.string(),
  expiresAt: v.number(),
}

export const passkeyTables = {
  /**
   * One row per registered passkey. `credentialId` is unique by use (`by_credential` is
   * read before every insert). `publicKey` is the COSE key; `userHandle` is 32 random
   * bytes per passkey and carries no personal data. `rpId` is the relying party the
   * passkey was made under.
   *
   * Erased with the person (`memberRemoval.eraseMember`), and deleted by the person.
   */
  passkeys: defineTable({
    userId: v.id('users'),
    credentialId: v.string(),
    publicKey: v.bytes(),
    userHandle: v.string(),
    rpId: v.string(),
    counter: v.number(),
    transports: v.array(v.string()),
    aaguid: v.string(),
    backupEligible: v.boolean(),
    backupState: v.boolean(),
    name: v.string(),
    createdAt: v.number(),
    createdSessionId: v.id('authSessions'),
    lastUsedAt: v.optional(v.number()),
  })
    .index('by_credential', ['credentialId'])
    .index('by_user', ['userId']),

  /**
   * At most one row per person: «Don't ask again», the answer to the offer to add a passkey.
   * Present → the offer never comes again, on any device.
   * Absent → the offer is due on every device that holds none of the person's passkeys
   * (decided in the browser, `passkeyOfferDue`). Owner decision (2026-12-21) — keep.
   */
  passkeySettings: defineTable({
    userId: v.id('users'),
    offerDeclinedAt: v.number(),
  }).index('by_user', ['userId']),

  /**
   * The link from a session a passkey signed in to that passkey, so removing the passkey
   * can end exactly those sessions, and the list can mark «This device».
   */
  passkeySessions: defineTable({
    sessionId: v.id('authSessions'),
    passkeyId: v.id('passkeys'),
    userId: v.id('users'),
  })
    .index('by_session', ['sessionId'])
    .index('by_passkey', ['passkeyId'])
    .index('by_user', ['userId']),

  /**
   * One row per ceremony attempt. Single use: burnt BEFORE anything is verified
   * (`challenges.burnChallenge`), swept when expired (`crons.pruneWebauthnChallenges`).
   * A `sign_in` row has no person and no session — it is minted before either exists —
   * and is the one a stranger can grow, which is what the sweep and the per-IP mint
   * budget (`limits.ts`) bound.
   */
  webauthnChallenges: defineTable(
    v.union(
      v.object({
        purpose: v.literal('register'),
        ...challengeBase,
        userId: v.id('users'),
        sessionId: v.id('authSessions'),
        /** The 32 random bytes handed to the browser as `user.id`; they become the passkey's. */
        userHandle: v.string(),
      }),
      v.object({
        purpose: v.literal('sign_in'),
        ...challengeBase,
        /** The one passkey the options named, when the browser asked for it by id. Its answer
         *  may leave `userHandle` out; this is what lets verification accept that. */
        namedCredentialId: v.optional(v.string()),
      }),
    ),
  )
    .index('by_hash', ['challengeHash'])
    .index('by_session', ['sessionId'])
    .index('by_expiry', ['expiresAt']),
}
