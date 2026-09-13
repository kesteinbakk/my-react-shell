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
  [`distribution-model.md`](../../../my-kit/docs/guides/distribution-model.md); a
  registry install needs neither.
- `vite.config.ts`: `server.port = process.env.PORT ? Number(process.env.PORT) : <port>`
  with `strictPort: !process.env.PORT` — the port the registry assigns, never an
  unconditional `strictPort`.
- Delete what you don't want.

## Docs tree

The scaffold's own task/bug history stays behind. The copy carries:

- `docs/concept.md` — what the app is (replace this scaffold's), with
  `Default role: tm` on its own line.
- `docs/2-tasks/_index/_TEMPLATE.md` + `docs/3-bugs/_index/_TEMPLATE.md`, from
  `~/Developer/dev-docs/docs/guides/task-index-template.md` / `bug-index-template.md`.
- `docs/guides/release-runbook.md` + `next-release-queue.md`, and the ecosystem wiring
  (`projects.toml` block, syncs) — the `register-project` skill.

## Sign-in

Wire it from [`sign-in-identity.md`](../specifications/sign-in-identity.md), never from
the library quickstart. Two decisions come first, and the spec forks on both.

**Is membership open or closed?** Closed, and redemption *finds* a `users` row an
operator created; open, and redemption *creates* it once control is proved. Don't copy
another project's `convex/auth.ts` until you know which answer it was written for.

**Which mechanism — a one-time code, an OAuth / social provider, or both?** An OAuth app
drops most of the one-time-code machinery and inherits an account-takeover default in its
place: Convex Auth links a new provider account to an existing `users` row on an
unverified e-mail address unless you stop it. See [OAuth and social
providers](../specifications/sign-in-identity.md#oauth-and-social-providers).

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
