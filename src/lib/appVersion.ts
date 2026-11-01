/**
 * Which build this tab is running: the package version, inlined at build time by
 * `vite.config.ts` → `define` from `package.json` "version".
 *
 * Only the version drives the "new version available" alert — a tab is behind when
 * the published version is newer than its own. A project that wants a commit shown
 * adds one to `BUILD` and passes `showCommit: true` to the kit's `AppFooter`.
 *
 * `BUILD` is the shape the kit compares against `release.getCurrentVersion`.
 */

import type { BuildId } from '@kesteinbakk/my-kit/components'

export const APP_VERSION = __APP_VERSION__

export const BUILD: BuildId = { version: APP_VERSION }
