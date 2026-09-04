/**
 * Which build this tab is running.
 *
 * Both values are inlined at build time by `vite.config.ts` → `define`, from
 * `package.json` "version" and the commit being built. The package version alone
 * cannot identify a build: it changes a few times a year, while a deploy happens
 * several times a day — so the commit is what makes a redeploy of the same version
 * recognisable as a new build.
 *
 * `BUILD` is the shape the kit compares against `release.getCurrentVersion`.
 */

import type { BuildId } from '@kesteinbakk/my-kit/components'

export const APP_VERSION = __APP_VERSION__
export const APP_COMMIT = __APP_COMMIT__

export const BUILD: BuildId = { version: APP_VERSION, commit: APP_COMMIT }
