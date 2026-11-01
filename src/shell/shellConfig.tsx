import { defineShellConfig } from '@kesteinbakk/my-kit/app-shell'
import type { ReactNode } from 'react'

// The shell config a copied app starts from. Pages, the brand and the icons are the
// app's; the look of the chrome (header raised, breadcrumb band sunken, md padding, the
// page container's padding and width) is the kit's default and stays it — that is the
// base every app shares.
//
// The scaffold brings no icon library: these are the glyphs the shell itself asks for
// (any kit action key — settings, search, close, … — the kit draws on its own). Swap in
// the app's icon set (`createIconRenderer` from `@kesteinbakk/my-kit/icons`) when it has one.

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const

const PATHS: Record<string, ReactNode> = {
  home: <path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z" />,
  arrowUp: <path d="M12 19V5M5 12l7-7 7 7" />,
  chevronRight: <path d="m9 6 6 6-6 6" />,
  chevronDown: <path d="m6 9 6 6 6-6" />,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  alert: <path d="M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />,
}

export const shellConfig = defineShellConfig({
  appName: 'my-shell',
  pages: [],
  renderIcon: (key, size) =>
    PATHS[key] === undefined ? null : (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
        {PATHS[key]}
      </svg>
    ),
})
