// my-react-shell/i18n — the i18n core seam (sub-path `my-react-shell/i18n`).
//
// The `t()` core seam — provider + hook, pure translator core, the central-key
// contract, the bundled `mrs.*` chrome catalog, locale metadata, typed-key helpers,
// and the dev missing-key surface — lives in the visual kit `my-react-kit` (components
// there read it for their built-in chrome copy). The shell **re-exports** it here so
// consumers keep importing from `my-react-shell/i18n` unchanged. The app-level
// provider *wiring* (composing `<I18nProvider>` into `AppProviders`) stays in the
// shell — see `my-react-shell/providers`. See docs/guides/i18n.md.

export * from 'my-react-kit/i18n'
