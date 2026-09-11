# Specifications — index

Present-tense technical specs of what exists (or is approved to be built).
One line per spec; keep this index current when specs are added or change
status. Template: [_template.md](_template.md).

| Spec | Status | Summary |
|---|---|---|
| [sign-in-identity](sign-in-identity.md) | approved-pending | Convex Auth OTP sign-in where `users` holds registered people only: a login field writes a challenge and an attempt, never an identity, neither path leaks who is registered, and a code cannot be brute-forced. |

> **Looking for the API reference?** It documents `@kesteinbakk/my-kit`, so it lives
> with that package: [`my-kit/docs/specifications/api-reference.md`](../../../my-kit/docs/specifications/api-reference.md).
> The kit's module guides (theme, components, app-shell, icons, i18n, templates,
> card-grid) are in [`my-kit/docs/guides/`](../../../my-kit/docs/guides/) for the same
> reason. This scaffold keeps only the guides for source **it** owns — `providers.md`,
> `auth.md`, `new-projects.md`, plus a pointer at the kit's `distribution-model.md`.
