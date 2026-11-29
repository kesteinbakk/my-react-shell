# T038 — sign-in-spec-recommends-the-shape-that-ships

**Status:** planning

`docs/specifications/sign-in-identity.md` still presents "library e-mail provider + a ticket the callback consumes" as the recommended shape, while the scaffold now ships the pure-`ConvexCredentials` shape: no library e-mail provider registered, an app-owned challenge redeemed inside `authorize`, and `createOrUpdateUser` an unconditional throw because on a credentials-only deployment it is never called. The spec already makes that shape correct and findable; this task promotes it to the recommendation — a rewrite of *How it works*, *The callback's contract*, *The ticket* and *Key code* — keeping the ticket shape as the documented answer for a project that registers a library provider.

**Affects:** `docs/specifications/sign-in-identity.md`, `docs/guides/auth.md`

*Carried over from the retired task index, where this task had no folder of its own.*
