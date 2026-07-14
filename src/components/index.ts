// my-react-shell/components — the component surface (sub-path `my-react-shell/components`).
//
// The complete component surface now lives in the visual kit `my-react-kit`; the shell
// **re-exports** it here so consumers keep importing from `my-react-shell/components`
// unchanged. On top of the kit surface the shell adds `UserPreferences` — an
// application settings panel (theme + language + display) that reaches into the
// shell's theme + app-shell foundation, so it lives here, not in the pure kit.
//
// Ship the kit stylesheet too (`my-react-shell/components/styles.css` re-exports it):
//   import 'my-react-shell/components/styles.css'

export * from 'my-react-kit/components'

// ── app-foundation panel that composes the kit + the shell's theme/app-shell ──
export { UserPreferences } from './UserPreferences'
export type { UserPreferencesProps } from './UserPreferences'
