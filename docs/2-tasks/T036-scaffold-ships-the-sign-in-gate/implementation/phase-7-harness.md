# Phase 7 — the sign-in form and the `/login` harness route

**Status:** done — uncommitted, not verified in this repo (typecheck and `vite build` are
the task owner's to run; `src/routeTree.gen.ts` regenerates on that build).

**Files:**

- `src/auth/sign-in-form.tsx` (new) — `SignInForm`, the two-step form. Scaffold source.
- `src/routes/login.tsx` (new) — mounts the Convex client + `ConvexAuthDefaultProvider`
  under `/login` only, and the form inside the kit's `PageFrame` + `Card`.
- `tsconfig.app.json` — `include: ["src", "convex"]`, `exclude: ["convex/**/*.test.ts"]`,
  `types: ["node", "vite/client"]`.
- `src/auth/convex-auth.tsx`, `src/providers/index.ts` — one comment each, made stale by
  this phase (both said `convex-auth.tsx` is the only module importing `@convex-dev/auth`;
  the form now imports `useAuthActions` from it too).

Not touched: `convex/`, `docs/` (beyond this file and the status row), `README.md`,
`src/routes/index.tsx`, `src/routes/__root.tsx`, `vite.config.ts`, any `.env*`.

---

## The six requirements, as built

| # | Requirement | How it holds |
|---|---|---|
| 1 | No `noValidate`; address `type="email"` + `required` | Neither `<form>` carries it, and no kit component in the tree renders a form (`grep -ri novalidate` over the kit's and `@convex-dev/auth`'s `dist/` is empty). The address is a native `<input type="email" required>` — see *Why native inputs* below |
| 2 | Request via `useAction`; redeem via `useAuthActions().signIn(provider, { email, code })` | `useAction(api.signIn.requestSignInCode)` and `signIn(REDEEM_PROVIDER, { email, code })`. The provider id is **type-pinned** to `OTP_REDEEM_PROVIDER_ID` rather than value-imported — see *The provider id* below |
| 3 | UI does not branch on the request response | `requestCode` awaits the action and moves to the code step unconditionally. A rejection (transport only — the action never throws) is `console.error`ed and still moves on |
| 4 | One identical message for every redemption failure | Anything but a resolved `{ signingIn: true }` renders `That code didn't work.` A `ConvexError` (the server's one refusal) is not logged; any other error is logged and renders the same text |
| 5 | Numeric, 8 digits, `autocomplete="one-time-code"` | `type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{8}" required`, the `8` from `SIGN_IN_CODE_DIGITS` (value-imported — `signInChallengeCore.ts` has no imports and defines no Convex function). `onChange` keeps digits only, capped at 8, so a code pasted as `1234 5678` lands whole |
| 6 | Only what was asked | Two labels (`Email`, `Code`), two submits (`Send code`, `Sign in`), one neutral line (`If {email} can sign in here, a code is on its way.`), one failure (`That code didn't work.`). No title, subtitle, helper, back or resend control |

Flow details that are implementation choices, not requirements: the address field
autofocuses on load and the code field on the step change; inputs go `readOnly` and the
submit `disabled` while a call is in flight (a disabled default button also blocks Enter);
after a refusal the code field's text is selected for retyping; the neutral line is the
code field's `aria-describedby` and the failure line is `role="alert"`.

---

## Why native inputs, not the kit's `<Input>`

The kit's `Input` and `InputField` (my-kit 2.0.0 installed, unchanged at 3.5.0 HEAD)
**consume `required` and never forward it to the element** — `dist/components/Input.js`
destructures it, sets `aria-required` and the asterisk, and spreads the rest; its own
docstring says the native attribute is deliberately not set. With `<Input required>` the
browser submits an empty field, which fails requirement 1 exactly where the brief said to
look ("check the kit's rendered output"). A `ref` on `<Input>` to set it by hand does not
type (`InputProps` carries no `ref`) and is a workaround either way.

So both fields are native `<input>`s styled with the kit's own public class builder,
`inputVariants` from `@kesteinbakk/my-kit/core` — the same `mrs-input` classes the
component renders — with the kit's `Label`, `Button` and `Text` around them. The code
field follows the address field for one reason: with `<Input>` an empty code would reach
the server and come back as the failure message.

## The provider id

The brief says to import `OTP_REDEEM_PROVIDER_ID`. **A value import cannot be made safe
from the browser**, so the form imports its *type* and pins a local literal to it:

```ts
import type { OTP_REDEEM_PROVIDER_ID } from '../../convex/otpRedeem'
const REDEEM_PROVIDER: typeof OTP_REDEEM_PROVIDER_ID = 'otp-redeem'
```

`convex/otpRedeem.ts` defines Convex functions at module top level (`consumeSignInChallenge`,
and through `registration.ts` three more). Evaluating those in a browser runs Convex's
`assertNotBrowser()` (`node_modules/convex/dist/esm/server/impl/registration_impl.js:82-92`),
which logs *"Convex functions should not be imported in the browser. This will throw an
error in future versions of `convex`"* — once per builder call, on every `/login` load in
dev and most likely in the production chunk too, since those calls have side effects
Rollup keeps. It would also bundle the redemption handler, registration and
`@convex-dev/auth/server` into `/login`. The type import is erased, and the annotation
fails the typecheck the moment the server's id changes — the literal cannot drift, which
is the property the instruction protects.

**The clean fix is a `convex/` edit this phase could not make:** move
`OTP_REDEEM_PROVIDER_ID` into a module that defines no Convex function
(`signInChallengeCore.ts`, or a new `convex/signInShared.ts`) and import it from there in
`otpRedeem.ts`. The form then switches to a value import in one line.

## The import boundary

- **Relative imports, no `@convex/*` alias.** `src/components/AppVersionFooter.tsx`
  already imports `../../convex/_generated/api`; the form follows that convention rather
  than adding a second one, so `vite.config.ts` is unchanged.
- **`tsconfig.app.json` — keels-react's shape.** `include: ["src", "convex"]` with
  `exclude: ["convex/**/*.test.ts"]`, because a composite project must list every file in
  its program and `_generated/api.d.ts` pulls every `convex/` module in (TS6307
  otherwise). `types: ["node", "vite/client"]`, because TS 6 includes no `@types/*` by
  default (`getAutomaticTypeDirectiveNames` returns `options.types ?? []`) and
  `signIn.ts` / `auth.config.ts` read `process.env`.
- **The app's stricter flags now apply to `convex/`** (`noUnusedLocals`,
  `noUnusedParameters`, `verbatimModuleSyntax`, `noFallthroughCasesInSwitch`). A
  parse-only scan of every `convex/*.ts` for unused imports, locals, parameters and
  fallthrough found nothing, and every type-only import there already uses `import type`.
  Not a substitute for the typecheck.
- **This was needed before this phase, not only for it.** `AppVersionFooter.tsx`'s import
  already puts `convex/` modules into the app program. The app project's
  `node_modules/.tmp/tsconfig.app.tsbuildinfo` is dated **4 September** while the convex
  one is from today — `tsc -b` appears to have treated the app project as up to date
  because none of its *root* files (`src/**`) changed, so the app program has not been
  re-checked against today's `api.d.ts` (which now reaches `signIn.ts` and its
  `process.env`). The two new files under `src/` force that re-check; errors surfacing in
  `convex/` files on it would be this, not the form.

## Mounting

`/login` only. The client is created lazily on first render through a module-level cache —
once per page lifetime, so leaving and returning reuses one connection (a per-mount
`useState` would open another each visit). With no `VITE_CONVEX_URL`,
`createConvexClient` throws in render and the router's default error component shows it.
Framed with the kit's `PageFrame roomy` + `Card`, not `FocusTemplate`: that template is
the kit's named frame for sign-in, but it always renders an `<h2>` title, and a title was
not asked for.

On success the route navigates to `/` (the form takes a required `onSignedIn`).

---

## Open questions — each shipped with the default stated

1. **Provider id: type-pinned literal instead of a value import** (above). Default: keep
   it until `OTP_REDEEM_PROVIDER_ID` moves to a function-free `convex/` module; then a
   one-line switch.
2. **Native inputs instead of the kit's `<Input>`** (above). Default: keep. The root fix
   is in my-kit — an opt-in that forwards native `required` — after which both fields go
   back to `<Input>`.
3. **Copy is hardcoded English.** The harness mounts no `I18nProvider` and has no app
   catalog (`src/i18n/index.ts` re-exports the kit seam; `src/routes/index.tsx` and
   `main.tsx` hardcode English), and `useTranslation` throws without a provider. A copied
   project moves six strings into its catalog. Default: keep.
4. **The two sentences are drafts.** `If {email} can sign in here, a code is on its way.`
   and `That code didn't work.` are written to be true on every branch, but sentence copy
   is `user-content`'s. Default: keep unless routed there.
5. **No way back from the code step** — a mistyped address or a spent code means
   reloading `/login`. Not asked for. Default: leave.
6. **Success navigates to `/`.** Nothing was specified; `/` is the harness's only other
   route. Default: keep.
7. **No `FocusTemplate` title** (above). Default: no title.

## Findings in files this phase does not own

- `docs/guides/auth.md:20` says `src/auth/convex-auth.tsx` is "the only client module
  that imports `@convex-dev/auth`". No longer true — `sign-in-form.tsx` imports
  `useAuthActions`. The two code comments saying the same were corrected here.

## Not verified

Not run: no deployment, no sidecar, no `.env*` in this repo. Typecheck and build are the
task owner's; the in-browser flow (request → code → session) needs a deployment with a
registered person and `SIGN_IN_CODE_LOG_ENABLED=true` to read the code from the log.
