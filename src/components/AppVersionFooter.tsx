/**
 * The app's one footer band: which build this tab is running, and — once the
 * deployment has moved on beneath it — the reload that puts it back on the
 * current one.
 *
 * Mount it in `<AppShell>`'s `footer` slot so it spans the full width below the
 * scroll cell:
 *
 * ```tsx
 * <AppShell config={shellConfig} useMenu actions={actions}
 *           footer={() => <AppVersionFooter />}>
 * ```
 *
 * The released build comes from the public, unauthenticated
 * `release.getCurrentVersion` query, so a stale tab that crashed before signing in
 * can still see the hint and refresh out of a version-skew failure. While the query
 * is loading it is `undefined`, and before the first release it is `null` — both
 * mean *we do not know what is deployed*, and the band then shows the build line
 * alone rather than guessing.
 *
 * Nothing reloads on its own: a tab holding unsubmitted work must not lose it to a
 * deploy, so the refresh is always a click.
 */

import { useQuery } from 'convex/react'
import { AppVersionFooter as KitAppVersionFooter } from '@kesteinbakk/my-kit/app-shell'
import { api } from '../../convex/_generated/api'
import { BUILD } from '../lib/appVersion'

export function AppVersionFooter() {
  const released = useQuery(api.release.getCurrentVersion)
  return <KitAppVersionFooter current={BUILD} latest={released} />
}
