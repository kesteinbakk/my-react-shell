// my-shell — public API barrel (the package `exports["."]` entry).
//
// The barrel is the **Convex-free core**: the theme module, plus the design size +
// breakpoint scales re-exported from `my-react-kit` (the visual kit this package is
// built on). Anything that imports Convex lives behind a sub-path, so a theme-only
// consumer never pulls it:
//   • providers (Convex client + AppProviders + the auth seam) → `my-shell/providers`
//   • Convex Auth default                                       → `my-shell/auth/convex`
//   • i18n (t() seam + missing-key surface, zero-dep)           → `my-shell/i18n`
// The dev-harness (src/main.tsx, src/routes/**) is NOT exported.

// ── design size + breakpoint scales (re-exported from my-react-kit) ──────────
// These scales live in the kit now; re-exported here so `my-shell` stays the
// stable front door — consumers keep importing them from the barrel unchanged.
export { ICON_GLYPH_PX, TEXT_SIZE_REM } from 'my-kit'
export type { IconSize, TextSize } from 'my-kit'
export { BREAKPOINT_PX, minWidthQuery } from 'my-kit'
export type { Breakpoint, MinWidthBreakpoint } from 'my-kit'

// ── theme (re-exported from my-kit) ─────────────────────────────────────────
// The theme module now lives in the kit — it is design-system infra, so it sits
// with the palettes it drives. Re-exported here unchanged so the barrel stays the
// stable front door; consumers keep importing it from `my-shell` until they are
// retrofitted to `my-kit/theme`.
export { ThemeProvider, useTheme, BUILT_IN_THEMES } from 'my-kit/theme'
export type {
  ThemeProviderProps,
  UseThemeResult,
  BuiltInThemeName,
  ThemeInfo,
  ThemeMode,
  ThemeName,
} from 'my-kit/theme'
