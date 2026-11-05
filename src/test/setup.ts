import { setKitStrict } from '@kesteinbakk/my-kit/core'

/**
 * Strict mode: every misuse the kit detects (a create hidden in the header's ⋯, a
 * `Button` holding an action glyph, an `ActionButton` given both `action` and `icon`, …)
 * throws instead of warning, so any test that renders a screen fails on it. Off in
 * production builds. Keep this line in every project copied from the scaffold.
 */
setKitStrict(true)
