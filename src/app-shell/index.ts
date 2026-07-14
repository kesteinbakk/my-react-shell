// my-shell/app-shell — RE-EXPORT SHIM over `my-kit/app-shell`.
//
// The app-shell module itself now lives in `my-kit` (the design system): the
// chrome, the page-header/tab system, and the shell-config contract all travel
// with the component surface they consume. This file keeps the historical
// `my-shell/app-shell` import path resolving unchanged while consumers are
// retrofitted to import from `my-kit/app-shell` directly.
//
// The matching stylesheet re-export is `my-shell/app-shell/styles.css`, which
// `@import`s the kit's `my-kit/app-shell/styles.css`.
//
// Nothing is redefined here — this is a pure pass-through. Add nothing to it;
// changes belong in `my-kit/src/app-shell/`.

export * from 'my-kit/app-shell'
