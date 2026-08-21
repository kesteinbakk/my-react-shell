# Proposal: Stop scaffolded projects inheriting my-shell's dependencies and docs

**Date**: 2026-08-21 | **Status**: draft

<!--
Written for an agent working in ~/Developer/my-shell, cold. It carries the
evidence from ikomm-aksjer because that is where the drift was measured, but the
change it asks for is my-shell's, not ikomm-aksjer's. Two of the three items
below are cross-project; the third is local and is flagged as such.
-->

## What

A project scaffolded from `my-shell` copies its `package.json` and its `docs/`
wholesale, and nothing keeps either in step afterwards. Both drift silently, and
the drift is only ever found by someone reading the files with fresh eyes.

Make the scaffold hand over what the new project actually needs, and give it a
way to notice when that stops being true.

## Why

Found by the 2026-08-21 whole-app review of `ikomm-aksjer` (findings #8 and #10),
which is thirteen months downstream of its scaffold commit. Three separate
symptoms, one cause.

**1. Nineteen dependencies the app never imports.** `ikomm-aksjer/package.json`
declared all fifteen `@radix-ui/*` packages plus `class-variance-authority`,
`clsx`, `isomorphic-dompurify` and `tailwind-merge`. Nothing in `src/` or
`convex/` imported any of them. They are `@kesteinbakk/my-kit`'s **own**
dependencies — not its peers; the kit's actual peers (`@tanstack/react-router`,
`date-fns`, `emojibase-data`, `react`, `react-dom`, `react-colorful`,
`react-day-picker`, `tw-animate-css`) were all declared correctly and are still
needed.

They arrived in the scaffold commit and never left. `my-shell` has since dropped
them — it now declares `@kesteinbakk/my-kit` and `isomorphic-dompurify` — but the
copy had no way to learn that. Removing them from `ikomm-aksjer` was verified
safe with `tsc -b` and `vite build` after a reinstall; note that **typecheck alone
proves nothing here**, since a package resolving transitively passes it and fails
only at bundle time.

**2. Documentation describing a package the reader is not looking at.** Three
files in `ikomm-aksjer` still frame themselves as `my-shell`'s:

- `src/providers/index.ts:1` opened "`my-shell/providers` — the Convex-coupled
  providers module"
- `src/auth/convex-auth.tsx:12` documented its import path as
  `my-shell/auth/convex`, with a usage example that does not apply
- `src/auth/seam.ts:14-17` carries the same framing

Two more are whole copies of `my-shell`'s package documentation —
`docs/guides/providers.md` and `docs/specifications/api-reference.md` — and both
still list `ConvexClientProvider` as a live export. It was deleted from
`ikomm-aksjer` as dead code in the same review. Whether a scaffolded project
should carry another package's reference documentation **at all** is the question
underneath this one, and it is worth answering deliberately rather than by
default.

**3. Nothing detects either.** `ikomm-aksjer` has no linter and `tsc -b` is its
only static gate — and neither an unused dependency nor a stale doc-comment is
something a typechecker can see.

## User Goals

The user here is the next person to scaffold a project, and the agent working in
one a year later.

- A freshly scaffolded project declares the dependencies **it** imports — not the
  ones its scaffold happened to need on the day it was copied.
- A scaffolded project does not ship another package's reference docs. Whatever
  it inherits describes the project the reader has open.
- Drift of this shape is **detected rather than discovered**. The ecosystem
  already has the tool: the `dead-code-audit` skill wraps `knip`, which reports
  unused dependencies directly. It simply is not run on these projects. Making it
  part of scaffolding — or of a periodic pass — would have caught all of item 1
  and some of item 2.
- The distinction that actually matters is written down where the scaffold can be
  read: **a consumer declares the kit's peers, never the kit's own dependencies.**
  That single sentence is the whole of finding #8.

## Not part of this proposal

`ikomm-aksjer` has a local defect that surfaced in the same pass and is recorded
here only because it was batched with the two above — it is **not** a `my-shell`
concern and an agent working there should ignore it:

- `ManualSharesCell.commit` in `src/modules/shares/CapTable.tsx` guards on
  `next === row.shares`, where `row.shares` is the prop. Between pressing Enter
  and the Convex subscription pushing the recomputed count back down, the prop
  still holds the old value, so Enter followed by leaving the field sends the same
  correction twice. Harmless in effect — a duplicate toast — and `PopulationCell`
  has the identical shape. It belongs in `ikomm-aksjer`'s own bug index.

## Open Questions

- Should the scaffold stop copying `package.json` wholesale, or keep copying it
  and gain a post-scaffold prune step? The first is cleaner; the second survives
  a scaffold that drifts again.
- Should a scaffolded project inherit `docs/guides/` and `docs/specifications/`
  from `my-shell` at all? If the answer is "some of it", what marks a file as
  reference-only-and-not-yours?
- Is `knip` run at scaffold time, on a schedule, or in `pre-push-checks`? Only the
  last one catches drift that appears after the project is running.
- `my-shell` is a scaffold, not a dependency — so there is no version to compare
  against. Is there a way for a copied project to ask "what has the scaffold
  changed since I was made", or is periodic detection the only realistic answer?

## References

- `ikomm-aksjer` — `docs/4-reports/reviews/2026-08-21-whole-app-code-review.md`,
  findings #8 and #10
- `ikomm-aksjer` — `docs/2-tasks/T006-review-findings-round-2/`, which fixed both
  locally: commit `8c6ec8e` (dependencies) and `6bd2380` (doc framing)
- `ikomm-aksjer` — scaffold commit `9e34971`, where the nineteen arrived
- `docs/guides/distribution-model.md` → "`my-kit` — a DIRECT dependency of each
  consumer", which states the peer-vs-dependency rule that was not followed
- `dead-code-audit` skill — the existing knip wrapper
