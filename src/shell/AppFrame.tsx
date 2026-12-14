import type { ReactNode } from 'react'
import { AppShell } from '@kesteinbakk/my-kit/app-shell'
import type { HeaderAction } from '@kesteinbakk/my-kit/app-shell'
import { shellConfig } from './shellConfig'

/**
 * The base frame every page of the app renders in: the kit's `<AppShell>` with its
 * defaults. It owns the viewport — the page container is the one scroller, it pads the
 * page on both axes, and the document never scrolls under it.
 *
 * Add inside it, never around it or instead of it:
 * - a page is bare content (no root `p-*`/`py-*`, no `h-screen`/`100dvh`, no scroller of
 *   its own); a card, a panel or a `max-w-*` column inside the page is fine;
 * - panes that scroll on their own → `useFitViewport()`; a full-width table →
 *   `usePageHeader({ bleed: true })`; a chat beside the page → the `aside` prop;
 * - no `contentPadding="none"`, no `html`/`body` overflow rules, no override of the
 *   chrome's look in the shell config.
 * Rules and the why: `@kesteinbakk/my-kit` docs/specifications/app-shell.md.
 *
 * In a copied app, pass the version footer once `AppProviders` mounts Convex:
 * `footer={() => <AppVersionFooter />}`. The harness here runs without Convex.
 */
export function AppFrame({
  children,
  actions = [],
  footer,
  aside,
}: {
  children: ReactNode
  actions?: HeaderAction[]
  footer?: () => ReactNode
  aside?: ReactNode
}) {
  return (
    <AppShell config={shellConfig} layout="header" actions={actions} footer={footer} aside={aside}>
      {children}
    </AppShell>
  )
}
