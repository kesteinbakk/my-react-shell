// my-react-shell/templates — the page-template layer (sub-path `my-react-shell/templates`).
//
// The page templates live in the visual kit `my-react-kit`; the shell **re-exports** them
// here so consumers keep importing from `my-react-shell/templates`. Templates are page
// frames a consumer fills — one per confirmed archetype (empty/focus, card stack,
// full-width content, media carousel) — composing the surface ladder into the signed
// design language so quality lives in the default. See the templates guide
// (docs/guides/templates.md) for the archetype set + prop API.
//
// Template layout styles ship inside the component stylesheet — the existing
// `import 'my-react-shell/components/styles.css'` carries them; there is no separate
// templates stylesheet to import.

export * from 'my-react-kit/templates'
