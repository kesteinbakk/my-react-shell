// src/i18n — this app's re-export of the i18n core seam.
//
// The `t()` core seam — provider + hook, pure translator core, the central-key
// contract, the bundled `mrs.*` chrome catalog, locale metadata, typed-key helpers,
// and the dev missing-key surface — lives in the visual kit `@kesteinbakk/my-kit`
// (components there read it for their built-in chrome copy). This file **re-exports**
// it so app code imports the seam from one local path. The app-level provider
// *wiring* (composing `<I18nProvider>` into `AppProviders`) lives in
// `src/providers`. See the kit's i18n guide (my-kit/docs/specifications/i18n.md).

export * from '@kesteinbakk/my-kit/i18n'
