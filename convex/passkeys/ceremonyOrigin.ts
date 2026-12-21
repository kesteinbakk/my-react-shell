// THE ORIGIN ALLOWLIST. No Convex function sees an `Origin` header, so the client NAMES its
// origin when it begins a ceremony. That is safe only because the server accepts the named
// origin when it is in this deployment's own list, and answers with the relying-party id the
// challenge is then bound to. Verification later checks the browser-reported origin and the
// rpID hash against what was stored here.
//
// The list is configuration, and it is an allowlist: an unset, empty or misspelt value admits
// nothing — never a default.
//
//   PASSKEY_ORIGINS   comma-separated EXACT origins the app is served from, e.g.
//                     `https://app.example.com`. `http://localhost` (no port) admits any
//                     port of it, for a development server.
//   PASSKEY_RP_ID     the relying-party id for every non-localhost origin: the host of the
//                     origin or a parent domain of it that sister hosts share
//                     (`example.com`). A localhost origin always uses its own hostname.

/** `localhost` as the one origin family that admits any port. */
const LOCALHOST_ORIGIN = 'http://localhost'
const PORT_PATTERN = /^[1-9]\d{0,4}$/

/** The configured origins, exact strings. Anything unset or empty is an empty list. */
export function configuredOrigins(raw: string | undefined = process.env.PASSKEY_ORIGINS): string[] {
  if (raw === undefined) return []
  return raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter((origin) => origin !== '')
}

function originMatches(configured: string, origin: string): boolean {
  if (origin === configured) return true
  if (configured !== LOCALHOST_ORIGIN || !origin.startsWith(`${LOCALHOST_ORIGIN}:`)) return false
  const port = origin.slice(LOCALHOST_ORIGIN.length + 1)
  return PORT_PATTERN.test(port) && Number(port) <= 65535
}

/** Is `rpId` the host or a registrable parent of it? Exact labels, never a substring. */
function rpIdCoversHost(rpId: string, host: string): boolean {
  return rpId !== '' && (host === rpId || host.endsWith(`.${rpId}`))
}

/**
 * The origin and rpID a ceremony may be bound to, or `null`: the origin is not in the
 * list, or the rpID is not configured for it (or does not cover its host). Exact string
 * comparison throughout: never a prefix, never a suffix.
 */
export function admitCeremonyOrigin(
  origin: string,
  config: { origins?: string[]; rpId?: string | undefined } = {},
): { origin: string; rpId: string } | null {
  const origins = config.origins ?? configuredOrigins()
  if (!origins.some((configured) => originMatches(configured, origin))) return null
  let url: URL
  try {
    url = new URL(origin)
  } catch {
    return null
  }
  // A URL that re-serialises differently (a path, a trailing dot, a userinfo) is not an origin.
  if (url.origin !== origin) return null
  if (url.hostname === 'localhost') return { origin, rpId: 'localhost' }
  const rpId = 'rpId' in config ? config.rpId : process.env.PASSKEY_RP_ID
  if (rpId === undefined || !rpIdCoversHost(rpId, url.hostname)) return null
  return { origin, rpId }
}
