/**
 * THE PER-IP CEILING — the one sign-in limit that binds the CALLER rather than
 * the address they name, and the one decision the request path makes.
 *
 * Spec: `docs/specifications/sign-in-identity.md`; the rule is `email-otp-door` →
 * *A login field writes a challenge, never an identity*: the unauthenticated send
 * endpoint carries a per-IP ceiling beside its per-address budget, because a
 * per-address limit alone bounds nothing when the attacker picks the addresses.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * WHAT IT BOUNDS. The per-address budget and the deployment ceiling
 * (`convex/signInGate.ts`) bound what is MAILED, and they hold exactly under a
 * flood. What they cannot bound is the queue: every request is a `signInRequests`
 * row and a scheduled decision until that decision runs, so a script that
 * outpaces the scheduler builds a backlog every legitimate code waits behind
 * (`convex/signIn.ts` → *What a flood costs*). This refuses a caller past
 * `signInGate.MAX_REQUESTS_PER_IP_PER_WINDOW` in the hour BEFORE the row is
 * inserted and the decision scheduled — so one key can put at most that many jobs
 * an hour into the queue, and the refusal costs the scheduler nothing.
 *
 * WHY THIS DECISION MAY SIT ON THE REQUEST PATH WHEN NO OTHER MAY. The path is
 * kept free of decisions so that its timing says nothing about the ADDRESS: no
 * `users` row, no attempt record, no earlier request for it. This reads exactly one
 * thing — the caller's own counter row, found by the caller's own IP key — and
 * never registration state, the attempt record or anything keyed on an address.
 * What a caller can time here is whether THEY have made sixty requests this hour,
 * which they already know. It is no enumeration oracle, and every input — member,
 * stranger, malformed — does the same work in it.
 *
 * And the answer does not change: the public action returns `null` on a refusal
 * here exactly as on every other branch, and never throws.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * THE KEY ({@link ipKey}). IPv4 as is; an IPv4-mapped IPv6 address as its IPv4;
 * any other IPv6 address as its /64, in RFC 5952 form — a single IPv6 host
 * normally controls a whole /64, so keying the full address would let it take a
 * fresh key per request. A string that parses as neither yields no key, and the
 * request is refused the same as one with no IP at all: an invented key would put
 * every unparseable caller into one shared bucket, or into none.
 *
 * THE ROW. One `signInIpCounters` row per (key, attempt window), counting the
 * requests it ADMITTED. A refused request writes nothing, except the first refusal
 * in a window, which stamps `refusedAt` once (see {@link admitRequestFromIp} for
 * the log line that goes with it). So under a flood from one key the row stops
 * changing at the ceiling, and the flood's mutations read one row and write none.
 * Retention is the window itself: `crons.ts` → `pruneSignInIpCounters` deletes a
 * row once its hour has passed.
 *
 * The IP is read by the public entry point alone (`convex/requestIp.ts`) and
 * arrives here as an argument; nothing in this module reads request metadata.
 */

import type { MutationCtx } from './_generated/server'
import { MAX_REQUESTS_PER_IP_PER_WINDOW, attemptWindowStart } from './signInGate'

/* -------------------------------------------------------------------------- */
/* The key                                                                     */
/* -------------------------------------------------------------------------- */

/** Parse dotted-quad IPv4 into its four octets, or null. */
function parseIpv4(text: string): number[] | null {
  const parts = text.split('.')
  if (parts.length !== 4) return null
  const octets: number[] = []
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const octet = Number(part)
    if (octet > 255) return null
    octets.push(octet)
  }
  return octets
}

/** Parse the groups on one side of a `::`. A dotted IPv4 tail is allowed only as
 *  the final group of the whole address (`allowIpv4Tail`). */
function parseIpv6Groups(text: string, allowIpv4Tail: boolean): number[] | null {
  if (text === '') return []
  const parts = text.split(':')
  const groups: number[] = []
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    if (allowIpv4Tail && i === parts.length - 1 && part.includes('.')) {
      const octets = parseIpv4(part)
      if (octets === null) return null
      groups.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3])
      continue
    }
    if (!/^[0-9a-f]{1,4}$/.test(part)) return null
    groups.push(parseInt(part, 16))
  }
  return groups
}

/** Parse an IPv6 address (lower-cased) into its eight 16-bit groups, or null. */
function parseIpv6(text: string): number[] | null {
  const halves = text.split('::')
  if (halves.length > 2) return null
  if (halves.length === 1) {
    const groups = parseIpv6Groups(text, true)
    return groups !== null && groups.length === 8 ? groups : null
  }
  const head = parseIpv6Groups(halves[0], false)
  const tail = parseIpv6Groups(halves[1], true)
  if (head === null || tail === null) return null
  if (head.length + tail.length > 7) return null
  const zeros = new Array<number>(8 - head.length - tail.length).fill(0)
  return [...head, ...zeros, ...tail]
}

/** Eight groups in RFC 5952 form: lower-case hex, no leading zeros, the longest
 *  run (two or more, the first on a tie) of zero groups as `::`. */
function formatIpv6(groups: number[]): string {
  let bestStart = -1
  let bestLength = 0
  for (let i = 0; i < groups.length; ) {
    if (groups[i] !== 0) {
      i++
      continue
    }
    let j = i
    while (j < groups.length && groups[j] === 0) j++
    if (j - i > bestLength) {
      bestStart = i
      bestLength = j - i
    }
    i = j
  }
  const hex = groups.map((group) => group.toString(16))
  if (bestLength < 2) return hex.join(':')
  const head = hex.slice(0, bestStart).join(':')
  const tail = hex.slice(bestStart + bestLength).join(':')
  return `${head}::${tail}`
}

/**
 * THE CALLER KEY for an IP address, or `null` when the string is not one.
 *
 *   - IPv4 → itself, octets canonical (`203.0.113.7`).
 *   - IPv4-mapped IPv6 (`::ffff:203.0.113.7`, `::ffff:cb00:7107`) → its IPv4, so
 *     one host reaching the edge over both stacks is one key.
 *   - any other IPv6 → its /64 prefix, `2001:db8:0:1::/64`.
 *
 * Brackets and a zone index (`%eth0`) are stripped first. Anything else — a
 * hostname, a port suffix, an empty string — is not an address and gets no key:
 * the caller is refused rather than handed one made up.
 */
export function ipKey(raw: string): string | null {
  let text = raw.trim().toLowerCase()
  if (text.startsWith('[') && text.endsWith(']')) text = text.slice(1, -1)
  const zone = text.indexOf('%')
  if (zone !== -1) text = text.slice(0, zone)
  if (text === '') return null

  const v4 = parseIpv4(text)
  if (v4 !== null) return v4.join('.')

  const v6 = parseIpv6(text)
  if (v6 === null) return null
  const mapped = v6[0] === 0 && v6[1] === 0 && v6[2] === 0 && v6[3] === 0 && v6[4] === 0 && v6[5] === 0xffff
  if (mapped) return [v6[6] >> 8, v6[6] & 0xff, v6[7] >> 8, v6[7] & 0xff].join('.')
  return `${formatIpv6([...v6.slice(0, 4), 0, 0, 0, 0])}/64`
}

/* -------------------------------------------------------------------------- */
/* The ceiling                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * MAY THIS CALLER'S REQUEST BE RECORDED AND SCHEDULED? Counts it when yes.
 * Called by `signIn.enqueueSignInRequest` as its first statement, inside the same
 * transaction as the insert and the schedule it guards.
 *
 *   - `ip` null, or not an address → `false`, and nothing written.
 *   - under the ceiling → `true`, and the key's count for this window goes up one.
 *   - at the ceiling → `false`. The count stays where it is.
 *
 * It takes the IP and NOTHING ELSE about the request — not the address, not
 * whether it is well-formed — so nothing it does can depend on what was typed.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * THE TRACE A REFUSAL LEAVES — two log lines, each matched by an alert rule
 * (`docs/specifications/auth.md` → *First deploy*, step 4):
 *
 *     [sign-in] PER-IP REQUEST CEILING REACHED
 *
 * **ONCE PER KEY PER WINDOW, not once per refusal.** A stranger can reach this
 * branch at will — that is what it is for — so a line per refusal would hand them
 * a log-flood lever. The first refusal in a window stamps `refusedAt` on the row
 * and logs; every later one in that window sees the stamp and writes nothing. The
 * volume is therefore the number of keys that hit the ceiling this hour, which is
 * the size of the incident. The deployment ceiling logs on every refusal for the
 * opposite reason: only a registered, active, in-budget member can reach it.
 *
 *     [sign-in] request refused: no usable caller IP
 *
 * **On every refusal, and that is safe for the same reason it is rare:** the IP
 * comes from the platform's connection, not from anything the caller sends, and a
 * public call always carries one. No caller can choose to land here, so a run of
 * these is a platform change to look at, and its volume is the number of people it
 * is locking out. There is no row to dedupe on — nothing is keyed without a key.
 *
 * **Neither line carries the key or the address.** An IP is personal data, and a
 * log stream outlives the table's one-hour retention. The key of a caller who hit
 * the ceiling is in the table, on the row with `refusedAt` set, until the prune.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * OCC: concurrent requests from one key conflict on its row and Convex retries
 * them. That is the caller's own row; contention on it says nothing about anybody
 * else, and a request that exhausts its retries is the action's `request not
 * enqueued` line, answered `null` like everything else.
 */
export async function admitRequestFromIp(
  ctx: MutationCtx,
  ip: string | null,
  now: number = Date.now(),
): Promise<boolean> {
  if (ip === null) {
    console.error('[sign-in] request refused: no usable caller IP', { reason: 'absent' })
    return false
  }
  const key = ipKey(ip)
  if (key === null) {
    console.error('[sign-in] request refused: no usable caller IP', { reason: 'not-an-address' })
    return false
  }

  const windowStart = attemptWindowStart(now)
  // `.first()` for the attempt record's reason: a duplicate row (which OCC should
  // make impossible) must not become the thing that fails a sign-in.
  const row = await ctx.db
    .query('signInIpCounters')
    .withIndex('by_ip_window', (q) => q.eq('ipKey', key).eq('windowStart', windowStart))
    .first()

  if (row === null) {
    await ctx.db.insert('signInIpCounters', { ipKey: key, windowStart, requests: 1 })
    return true
  }
  if (row.requests < MAX_REQUESTS_PER_IP_PER_WINDOW) {
    await ctx.db.patch(row._id, { requests: row.requests + 1 })
    return true
  }

  if (row.refusedAt === undefined) {
    await ctx.db.patch(row._id, { refusedAt: now })
    console.error('[sign-in] PER-IP REQUEST CEILING REACHED — one caller refused for the rest of the window', {
      ceiling: MAX_REQUESTS_PER_IP_PER_WINDOW,
      windowStart,
    })
  }
  return false
}
