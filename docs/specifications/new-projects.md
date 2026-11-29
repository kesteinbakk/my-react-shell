# New project from this scaffold

**Copy, then own.** Nothing installs my-shell — the copy is yours outright, and
`@kesteinbakk/my-kit` is the one dependency that keeps rippling. Everything from the
kit stays imported from `@kesteinbakk/my-kit/*`; nothing of it is copied in.

## Make the copy yours

- Rename the package, set your own `version`, point at your own remote and Convex
  deployment (`eu-west-1`).
- `@kesteinbakk/my-kit` stays a registry range. `link:../my-kit` is a local redirect
  only — the committed-link guard (`.githooks/pre-commit`, enabled by
  `pnpm setup:hooks`) rejects it staged. The `resolve.dedupe` / `server.fs.allow`
  entries a `link:` loop needs are in the kit's
  [`distribution-model.md`](../../../my-kit/docs/specifications/distribution-model.md); a
  registry install needs neither.
- `vite.config.ts`: `server.port = process.env.PORT ? Number(process.env.PORT) : <port>`
  with `strictPort: !process.env.PORT` — the port the registry assigns, never an
  unconditional `strictPort`.
- Delete what you don't want.

## Docs tree

The scaffold's own docs — its tasks, bugs, proposals, reports and role — stay behind. A
copy is an ordinary project on the work setup (`~/Developer/work-setup.md`: planner,
builder, reviewer, assistant), not a kit-family project. It carries:

- `docs/concept.md` — what the app is, in 100–250 words (replace this scaffold's), with
  no `Default role:` line.
- The synced work contract and folder readmes (`docs/plans`, `docs/code`,
  `docs/designs`, `docs/bugs`, `docs/reports`, `docs/resources`), the release runbook
  and queue, and the ecosystem wiring (`projects.toml` block, syncs) — the
  `register-project` skill sets them up.

## Sign-in

The copy starts with a working sign-in under `convex/`, built to
[`sign-in-identity.md`](sign-in-identity.md): a mailed one-time code,
closed membership, the gates, the prunes and the erase path. [`auth.md`](auth.md) is the
guide to it. Two decisions are already made, and both can be revisited:

**Membership is closed.** Only an operator registers a person; sign-in finds the row and
never creates one. Opening sign-up is an [enumerated change
list](auth.md#closed-membership-and-switching-to-open), not a flag.

**The mechanism is a mailed code, and mail is a seam.** Real delivery goes into
`sendCode` in `convex/signIn.ts`. Registering the library's own e-mail provider instead —
or any e-mail, phone or OAuth provider — silently flips properties this backend rests on;
read [the provider list is load-bearing](auth.md#the-provider-list-is-load-bearing)
first. An OAuth provider also brings [the account-takeover
rule](auth.md#adding-an-oauth-provider).

**The first rows of `next-release-queue.md`.** The copy creates that file (see *Docs
tree* above); nothing here ships one. Its first four rows are [First
deploy](auth.md#first-deploy) in `auth.md` — provision the signing keys, wire
`sendCode`, register the first admin, alert on the sign-in log lines — each marked
*before deploy* or *after deploy* there. Until the first three have run on production
and been read back, nobody can sign in there; the fourth is what tells you when that
stops being true.

To sign in on the dev deployment before mail works: generate the keys there with
`pnpm exec auth`, set `SIGN_IN_CODE_LOG_ENABLED` to `true` on dev only, and register
yourself there with `registration:registerMember` ([Environment](auth.md#environment)).

## Dev-only: silence `@convex-dev/auth`'s `beforeunload` dialog

`@convex-dev/auth` registers a `beforeunload` listener while a token refresh is in
flight; a Convex restart retriggers the refresh and Vite's HMR reload lands inside that
window, so Chrome asks "reload the site?" on every save. In `src/main.tsx`, before
`createRoot().render()`:

```ts
if (import.meta.env.DEV) {
  const add = window.addEventListener.bind(window)
  ;(window as unknown as Record<string, unknown>).addEventListener = (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ) => {
    if (type === 'beforeunload') return
    return add(type, listener, options as AddEventListenerOptions)
  }
}
```

Safe only while nothing in the app relies on that dialog to protect unsaved input —
which, with self-saving fields, nothing does.
