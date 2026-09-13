---
title: <Concept or module name>
summary: >
  One sentence — the standalone essence: what this is and the problem it
  solves. Feeds the README index; keep it tight.
status: current          # current | approved-pending
area: <subsystem this belongs to, e.g. shell, providers, i18n>
applies_to: >
  When this spec holds, and when it does not — the product shapes, deployment
  models or configurations it was written for. A spec with no applicability
  statement reads as universal, so a rule that is really a product decision gets
  copied into an app it is wrong for. Write "Every app copied from this scaffold"
  if that is genuinely true; never leave it blank.
last_updated: <YYYY-MM-DD>
---

# <Concept or module name>

## Summary

The "enough to understand it" layer — a few sentences to a short paragraph.
What the thing is, why it exists, the mental model. A reader who stops here
walks away with the concept correct, if not complete.

If `applies_to` is a **fork** rather than a filter — the spec holds either way but
answers differently depending on a product decision — give the fork its own section
immediately after this one, and mark every later section that assumes one branch.
A narrowing nobody can see reads as a universal.

## How it works

The detailed layer: mechanics, data flow, states, invariants, edge cases —
described as they are **today**. Prose, bullets, small tables. No code dumps,
no line numbers, no task/bug/proposal references, no inline dates.

## Key code

High-level anchors only — the symbols a reader should grep for, not where they
sit by line.

| Symbol | Module | Role |
|--------|--------|------|
| `exampleFn()` | `src/lib/example` | One-line role |

## Related

- [[other-spec]]
