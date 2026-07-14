# Page Templates Guide

This is the **read-first** guide for the **page-template layer** — the four archetype
page frames imported from `my-react-shell/templates` (re-exported from the visual kit
`my-react-kit/templates`). They exist to close the gap that produced flat, samey routes:
agents improvise each page's layout, so give them **designed frames to fill** instead.

## The one idea: quality lives in the default

A consumer who passes only content — a title, some cards, children — gets the signed
design language for free: the **floor · in-between band · elevated card · sunken well**
plane ladder, the spacing, the type hierarchy, with **no per-screen art direction**.
Templates are built from kit primitives (`Surface`/`Card`) on the surface ladder — never
raw `bg-*` — so "assemble it correctly" *is* "make it look good".

Import the layout styles via the component stylesheet (they ship inside it — a template
always needs the `Card`/`Surface` styles it composes, so there is no separate sheet):

```ts
import { FocusTemplate } from 'my-react-shell/templates'
import 'my-react-shell/components/styles.css'
```

## Which template?

| Template | Use it for |
| :--- | :--- |
| **`FocusTemplate`** | A single-purpose screen — an empty state, a focused create/confirm step, sign-in. One elevated card centered on the floor, generous space, one primary action. |
| **`CardStackTemplate`** | The list-of-cards route (the most common screen). A responsive, breakpoint-free grid of summary cards on the floor, under a band with breadcrumb · search · tabs. |
| **`ContentTemplate`** | Reading one record in full — a document, an article, a settings page, one criterion. One elevated card capped to a reading measure, with an eyebrow → title → body → actions hierarchy. |
| **`MediaTemplate`** | Media-forward review — a document/image viewer, a gallery, a product carousel. A large elevated media stage over a scrollable thumbnail strip with an accent selection ring. |

## Shared chrome slots (`PageChromeSlots`)

Every template accepts the same optional chrome, rendered as the in-between band on
`background-secondary`:

| Slot | Type | Notes |
| :--- | :--- | :--- |
| `breadcrumbs` | `ReactNode[]` | Separators + "current" styling (last crumb) are baked in. Pass strings, or nodes (links) when a crumb must be interactive. |
| `search` | `ReactNode` | Drop a `<SearchInput>` — it lands as a sunken well inside the band. |
| `tabs` | `ReactNode` | A `<Tabs>` / `<SegmentedControl>`. |

**The band is opt-in.** Supply any slot and the band renders; omit them all and the
template is body-only — so when it sits inside an app-shell that already paints its own
page-header band, you don't get two bands. In a shell app, prefer the app-shell's
page-header for the breadcrumb and pass only `search` / `tabs` (or nothing) to the
template; in a kit-only app, pass the slots and the template supplies the whole frame.

## Per-template props

Beyond the chrome slots:

- **`FocusTemplate`** — `title` (required), `icon?`, `description?`, `actions?`
  (stacked buttons), `children?` (extra body inside the card).
- **`CardStackTemplate`** — `children` (the cards, one `<Card>` per item),
  `minCardWidth?` (default `15.5rem`; the grid is `auto-fill minmax(min, 1fr)`, so it
  reflows with **no breakpoints**).
- **`ContentTemplate`** — `title` (required), `eyebrow?`, `badge?` (a trailing pill),
  `children` (prose, `<InfoBox>` notes, a `<Table>` framed in a `<Card>`), `actions?`
  (footer row), `measure?` (max content width, default `44rem`).
- **`MediaTemplate`** — `stage` (the hero media, fills the frame), `caption?` (a chip
  overlaid on the stage), `items?: MediaThumb[]` (`{ id, label?, media? }`), `activeId?`
  (gets the accent ring), `onSelect?`.

`PageFrame` / `PageBand` — the shared floor + band scaffold behind every template — are
exported too, for a bespoke archetype that still wants the plane ladder.

## The plane ladder these compose

Templates realize the three-plane model the design language settles on:

```
floor (background-primary) · band (background-secondary) · content card (surface-primary) · well (surface-sunken)
```

Titles use `text-primary` (white/near-black); the accent (`primary`) is reserved for
eyebrows, medallions, badges, actions, and the media selection ring — matching the signed
reference. For the ladder itself and how to address surfaces, see the
[components guide → Surfaces & elevation](./components.md#surfaces--elevation) and the
durable surface-hierarchy artifact.
