// my-shell/components — the component surface (sub-path `my-shell/components`).
//
// The complete component surface — including `UserPreferences` — lives in the visual
// kit `my-kit`. The shell **re-exports** it here so scaffolded projects keep importing
// from `my-shell/components` unchanged; new consumers import `my-kit/components`
// directly.
//
// Ship the kit stylesheet too (`my-shell/components/styles.css` re-exports it):
//   import 'my-shell/components/styles.css'

export * from 'my-kit/components'
