# Review follow-ups — items A–G

**Status:** done, uncommitted. Nothing was run: no typecheck, build, test, `vite` or
Convex command. No `.env*` file touched. `task.md` not touched.

**Code changes:** `convex/crons.ts` (one new constant, used in `pruneAuthRateLimits`) and
`src/auth/sign-in-form.tsx`. Everything else is comments and docs.

---

## Per item

| Item | Where | What changed |
|---|---|---|
| **A** floor's hidden cost | `convex/signIn.ts` (`SIGN_IN_REQUEST_FLOOR_MS` docstring; one pointer sentence in the header's per-IP paragraph) · `docs/guides/auth.md` (*Limits* → per-IP paragraph) · `convex/http.ts` (per-IP block) | Covers everything item A lists: the permit held for the whole floor, 64/512 shared with HTTP actions, sign-in **and** refresh starved because `auth:signIn` is an action, 10–20× cheaper with the floor, the per-IP front end as the remedy, and that lowering the floor is not one. The `http.ts` block now says it records what the absence costs, not only why it is absent. It also says the front end must make `requestSignInCode` internal, because a public action can be called around any front end |
| **B** prune jam | `convex/crons.ts` | New `AUTH_RATE_LIMIT_PRUNE_ROWS_PER_TRANSACTION = 15`, used for both the `take` and the `isDone` test in `pruneAuthRateLimits`, with the reason. `PRUNE_ROWS_PER_TRANSACTION` (256) is unchanged for the other two prunes, and its docstring now says why those tables can keep it: their rows store an address capped at `MAX_STORED_EMAIL_LENGTH`. The module header and the prune's docstring point at the new constant |
| **C** third scheduling reason | `convex/signIn.ts`, the block above `deliverSignInCode` | "Two constraints" became "three". The new bullet: on dev, logs are forwarded to the calling client, and a scheduled function has none. Awaiting `sendCode` in `requestSignInCode` would therefore show any member's code in the requester's own console |
| **D(a)** open internet | `convex/http.ts` | Now says every public function is reachable at the deployment URL in the bundle. Being internal (`system*`) is what keeps a function off that surface, and the builder decides who may call a public one. What is different about a mounted route is that no builder can guard it |
| **D(b)** `_scheduled_functions` | `convex/memberRemoval.ts` | Only members' addresses get there, because the schedule call sits behind `decision.send`. Strangers never land there |
| **D(c)** deployment-wide factor | `convex/otpRedeem.ts`, `convex/signInGate.ts` (budget docstring and ceiling docstring), `docs/guides/auth.md` *Limits*, plus the two other places the bound is stated: `convex/signInChallengeCore.ts` header and `convex/auth.ts` (the `maxFailedAttempsPerHour` comment) | 300 codes × 5 = 1,500 wrong guesses an hour across all members, "the number that moves when the ceiling is raised". auth.md's heading is now "per address, a product of two constants" |
| **E** redemption latency | `convex/otpRedeem.ts`, beside `OTP_REDEEM_REFUSED` | One sentence. It says "every one of them runs against a code that was mailed to the member" rather than "each sample mails the member": the mail goes once per code, and one code covers up to five samples |
| **F.1** `a@b` | `src/auth/sign-in-form.tsx` | Imports `isValidEmail` + `normalizeEmail` from `convex/authGate`. The check runs after the native one, at the top of the submit handler. On failure it calls `setCustomValidity(INVALID_ADDRESS_MESSAGE)` + `reportValidity()` and returns. The field's `onChange` clears it with `setCustomValidity('')`. `noValidate` is still absent. The header comment (property 1) says what now holds and why it leaks nothing |
| **F.2** way back | `src/auth/sign-in-form.tsx` | One `type="button"` control on the code step. It clears the typed code and the refusal line, keeps `email`, and returns to the request step, where the address field autofocuses again |
| **G** staleness | `docs/roles/my-shell-master.md`, `.claude/agents/my-shell-master.md` (`description`), `docs/specifications/sign-in-identity.md` (`:49` rewritten, the `mini-competitions` *Related* bullet removed, `last_updated` → 2026-09-23), `.githooks/pre-commit` | Role doc: the scaffold's source now includes `convex/`. The "permanently `link:`ed / no pin to bump" paragraph is replaced by the registry-range model, matching the README and `distribution-model.md`, and the role doc quotes no version number. The hook comment says "the registry `^` range `package.json` commits" |

## Choices the brief left open

1. **Message string:** `Enter a valid email address.` This is a hardcoded English constant, like the form's other copy.
2. **Back control:**
   - Label: `Back`.
   - Style: kit `<Button variant="ghost" tone="neutral">`, disabled while a call is in flight.
   - Layout: it shares one row with `Sign in`, which takes the remaining width (`className="flex-1"` replaces `fullWidth`). This avoids giving a lone control its own row.
   - Enter still submits, because the control is `type="button"`.
3. **Missing ref:** if `emailInput.current` is `null` inside the request form's own submit handler, the handler throws rather than skipping the check. This should be unreachable.
4. **User-facing copy:** the new message and the new label are my drafts. The code-agent rules give sentence-length copy to `user-content`, as Phase 7 noted for the form's other two sentences.

## Staleness my changes caused, fixed in the same pass

- **`convex/authGate.ts` header:** it now says the login form imports this module. It also says the module must therefore stay free of imports and Convex function definitions. That is the "keep that true" from F.1, written where the next editor will see it.
- **`convex/authGate.ts`, the `/` note:** it used to say someone locked out "could never find out why". The form now tells them the address is invalid, so the note is reworded to match.
- **"The floor may be raised freely":** this claim was in `signIn.ts` and `auth.md`. Raising the floor lengthens the permit hold that item A describes, so both now say that.
- **`auth.md`, other spots:**
  - The `authGate.ts` row in *What ships* said "can import it too". It now says the form imports it.
  - *How a sign-in runs*, step 1, now names both client checks.
- **`convex/memberRemoval.ts`:**
  - The workaround list said stopping scheduling "removes the constant-latency boundary's whole mechanism". The mechanism is now the floor.
  - It now names what stopping scheduling really costs: the send moves inside the request the caller is timing, and on dev the code shows up in the caller's console (item C).

## Findings, not acted on

- **`convex/memberRemoval.ts`, the same workaround list:** its third shape is "routing the hand-off through a row this app owns". The list dismisses it because it "re-creates a stranger-growable table". After D(b) that reason no longer holds, because only members are scheduled. A member-only hand-off row, scheduled by id, would move the address out of `_scheduled_functions` and into a table the erase path can reach.
  - Whether that is worth building is a design decision, so the sentence is left as it stands.
  - The paragraph's "there is no legitimate one" rests on that reason, so it needs a decision: either build the hand-off row, or restate why not.

## Not verified

- **Typecheck:** nothing ran. The one new type-bearing import is `convex/authGate.ts` into the app program. It is already inside the app's `include` (`tsconfig.app.json` covers `convex`), and it has no imports of its own.
- **Browser behaviour, never run in a browser:**
  - `a@b` should show the custom message.
  - Editing the field should clear it.
  - `Back` should return to the address step with the address intact.
