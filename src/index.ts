// my-react-shell — public API barrel (the package `exports["."]` entry).
//
// The barrel is the **Convex-free core**: the theme module, plus the design size +
// breakpoint scales re-exported from `my-react-kit` (the visual kit this package is
// built on). Anything that imports Convex lives behind a sub-path, so a theme-only
// consumer never pulls it:
//   • providers (Convex client + AppProviders + the auth seam) → `my-react-shell/providers`
//   • Convex Auth default                                       → `my-react-shell/auth/convex`
//   • i18n (t() seam + missing-key surface, zero-dep)           → `my-react-shell/i18n`
// The dev-harness (src/main.tsx, src/routes/**) is NOT exported.

// ── design size + breakpoint scales (re-exported from my-react-kit) ──────────
// These scales live in the kit now; re-exported here so `my-react-shell` stays the
// stable front door — consumers keep importing them from the barrel unchanged.
export { ICON_GLYPH_PX, TEXT_SIZE_REM } from 'my-react-kit'
export type { IconSize, TextSize } from 'my-react-kit'
export { BREAKPOINT_PX, minWidthQuery } from 'my-react-kit'
export type { Breakpoint, MinWidthBreakpoint } from 'my-react-kit'

// ── theme ───────────────────────────────────────────────────────────────────
export { ThemeProvider } from './theme/ThemeProvider'
export type { ThemeProviderProps } from './theme/ThemeProvider'
export { useTheme } from './theme/useTheme'
export type { UseThemeResult } from './theme/useTheme'
export { BUILT_IN_THEMES } from './theme/themeContext'
export type { BuiltInThemeName, ThemeInfo, ThemeMode, ThemeName } from './theme/themeContext'
