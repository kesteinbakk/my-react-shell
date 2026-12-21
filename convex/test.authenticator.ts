/**
 * A SOFTWARE WEBAUTHN AUTHENTICATOR — test code only. Two dots in the name: Convex never
 * bundles it, and `test.helpers.ts` leaves it out of the function modules.
 *
 * It answers `navigator.credentials.create` / `.get` the way a platform authenticator does, in
 * the JSON shape the browser's `toJSON()` produces, so the REAL `@simplewebauthn/server` verify
 * accepts it. The backend has no bypass and never imports this file.
 *
 *   - ES256 key pair from WebCrypto; the public key goes out as a COSE_Key in the attested
 *     credential data of a CBOR `attestationObject` with `fmt: 'none'`.
 *   - authData = rpIdHash | flags | signCount (+ the attested credential data on registration).
 *   - WebCrypto signs ECDSA as raw `r || s`; WebAuthn wants ASN.1 DER ({@link rawToDer}).
 *   - The assertion signs `authData || SHA-256(clientDataJSON)`.
 */

type Bytes = Uint8Array<ArrayBuffer>
type Cbor = number | string | Uint8Array | Map<Cbor, Cbor>

export interface CreationOptions {
  challenge: string
  rp: { id?: string; name: string }
  user: { id: string; name: string; displayName: string }
  pubKeyCredParams: Array<{ type: string; alg: number }>
  excludeCredentials?: Array<{ id: string }>
}

export interface RequestOptions {
  challenge: string
  rpId?: string
  allowCredentials?: Array<{ id: string }>
}

/** A per-call tamper hook: every field overrides an honest value. */
export interface CallOverrides {
  fmt?: string
  clientDataType?: string
  challenge?: string
  signCount?: number
  userVerified?: boolean
}

export interface AuthenticatorOptions {
  /** The UV flag. Default true. */
  userVerified?: boolean
  /** `'zero'` is what a synced passkey reports; `'increment'` a hardware key. Default `'zero'`. */
  signCount?: 'zero' | 'increment'
}

export interface Authenticator {
  create(
    options: CreationOptions,
    context: { origin: string },
    overrides?: CallOverrides,
  ): Promise<RegistrationJson>
  get(options: RequestOptions, context: { origin: string }, overrides?: CallOverrides): Promise<AssertionJson>
  credentialIds(): string[]
}

export interface RegistrationJson {
  id: string
  rawId: string
  type: 'public-key'
  authenticatorAttachment: 'platform'
  clientExtensionResults: Record<string, never>
  response: {
    clientDataJSON: string
    attestationObject: string
    authenticatorData: string
    transports: string[]
    publicKeyAlgorithm: number
    publicKey: string
  }
}

export interface AssertionJson {
  id: string
  rawId: string
  type: 'public-key'
  authenticatorAttachment: 'platform'
  clientExtensionResults: Record<string, never>
  response: { clientDataJSON: string; authenticatorData: string; signature: string; userHandle?: string }
}

const FLAG_UP = 0x01
const FLAG_UV = 0x04
const FLAG_AT = 0x40

export function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromBase64Url(text: string): Bytes {
  const padded = text
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(text.length / 4) * 4, '=')
  const binary = atob(padded)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

function concat(parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

const utf8 = (text: string): Bytes => new Uint8Array(new TextEncoder().encode(text))
const sha256 = async (bytes: Uint8Array<ArrayBuffer>): Promise<Bytes> =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))

function uint32(value: number): Bytes {
  const out = new Uint8Array(4)
  new DataView(out.buffer).setUint32(0, value >>> 0, false)
  return out
}

function head(major: number, n: number): Bytes {
  if (n < 24) return Uint8Array.of((major << 5) | n)
  if (n < 0x100) return Uint8Array.of((major << 5) | 24, n)
  if (n < 0x10000) return Uint8Array.of((major << 5) | 25, n >> 8, n & 0xff)
  return concat([Uint8Array.of((major << 5) | 26), uint32(n)])
}

/** The CBOR subset WebAuthn needs: integers, text, bytes, maps. */
function cbor(value: Cbor): Bytes {
  if (typeof value === 'number') return value >= 0 ? head(0, value) : head(1, -1 - value)
  if (typeof value === 'string') {
    const text = utf8(value)
    return concat([head(3, text.length), text])
  }
  if (value instanceof Uint8Array) return concat([head(2, value.length), value])
  const parts: Uint8Array[] = [head(5, value.size)]
  for (const [k, v] of value) parts.push(cbor(k), cbor(v))
  return concat(parts)
}

function derInteger(raw: Uint8Array): Bytes {
  let start = 0
  while (start < raw.length - 1 && raw[start] === 0) start++
  let body: Uint8Array = raw.slice(start)
  if (body[0] >= 0x80) body = concat([Uint8Array.of(0), body])
  return concat([Uint8Array.of(0x02, body.length), body])
}

/** WebCrypto gives ECDSA as raw `r || s`; WebAuthn wants ASN.1 DER. */
export function rawToDer(raw: Uint8Array): Bytes {
  const half = raw.length / 2
  const body = concat([derInteger(raw.slice(0, half)), derInteger(raw.slice(half))])
  return concat([Uint8Array.of(0x30, body.length), body])
}

/** Mirrors the browser's own check: an rpId must be the origin's host or a parent domain of it. */
function assertRpIdAllowed(rpId: string, origin: string): void {
  const host = new URL(origin).hostname
  if (host !== rpId && !host.endsWith(`.${rpId}`)) {
    throw new Error(`SecurityError: rpId "${rpId}" is not a suffix of "${host}"`)
  }
}

const clientData = (type: string, challenge: string, origin: string): Bytes =>
  utf8(JSON.stringify({ type, challenge, origin, crossOrigin: false }))

interface Held {
  id: string
  rpId: string
  userHandle: string
  privateKey: CryptoKey
  counter: number
}

export function createAuthenticator(options: AuthenticatorOptions = {}): Authenticator {
  const { userVerified = true, signCount = 'zero' } = options
  const credentials = new Map<string, Held>()
  const flags = (uv: boolean | undefined, attested: boolean) =>
    FLAG_UP | ((uv ?? userVerified) ? FLAG_UV : 0) | (attested ? FLAG_AT : 0)

  return {
    credentialIds: () => [...credentials.keys()],

    async create(creation, { origin }, overrides = {}) {
      const rpId = creation.rp.id
      if (rpId === undefined) throw new Error('the authenticator needs an explicit rp.id')
      assertRpIdAllowed(rpId, origin)
      if (!creation.pubKeyCredParams.some((p) => p.alg === -7))
        throw new Error('NotSupportedError: ES256 only')
      for (const excluded of creation.excludeCredentials ?? []) {
        if (credentials.get(excluded.id)?.rpId === rpId)
          throw new Error('InvalidStateError: already registered')
      }
      const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
        'sign',
        'verify',
      ])
      const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey)
      const idBytes = crypto.getRandomValues(new Uint8Array(32))
      const id = toBase64Url(idBytes)
      credentials.set(id, { id, rpId, userHandle: creation.user.id, privateKey: pair.privateKey, counter: 0 })

      const cose = cbor(
        new Map<Cbor, Cbor>([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, fromBase64Url(jwk.x ?? '')],
          [-3, fromBase64Url(jwk.y ?? '')],
        ]),
      )
      const authData = concat([
        await sha256(utf8(rpId)),
        Uint8Array.of(flags(overrides.userVerified, true)),
        uint32(overrides.signCount ?? 0),
        new Uint8Array(16),
        Uint8Array.of(idBytes.length >> 8, idBytes.length & 0xff),
        idBytes,
        cose,
      ])
      const attestationObject = cbor(
        new Map<Cbor, Cbor>([
          ['fmt', overrides.fmt ?? 'none'],
          ['attStmt', new Map<Cbor, Cbor>()],
          ['authData', authData],
        ]),
      )
      const data = clientData(
        overrides.clientDataType ?? 'webauthn.create',
        overrides.challenge ?? creation.challenge,
        origin,
      )
      return {
        id,
        rawId: id,
        type: 'public-key',
        authenticatorAttachment: 'platform',
        clientExtensionResults: {},
        response: {
          clientDataJSON: toBase64Url(data),
          attestationObject: toBase64Url(attestationObject),
          authenticatorData: toBase64Url(authData),
          transports: ['internal'],
          publicKeyAlgorithm: -7,
          publicKey: toBase64Url(new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey))),
        },
      }
    },

    async get(request, { origin }, overrides = {}) {
      const rpId = request.rpId
      if (rpId === undefined) throw new Error('the authenticator needs an explicit rpId')
      assertRpIdAllowed(rpId, origin)
      const allowed = request.allowCredentials ?? []
      const discoverable = allowed.length === 0
      const candidates = discoverable
        ? [...credentials.values()].filter((c) => c.rpId === rpId)
        : allowed
            .map((a) => credentials.get(a.id))
            .filter((c): c is Held => c !== undefined && c.rpId === rpId)
      const credential = candidates[0]
      if (credential === undefined) throw new Error('NotAllowedError: no credential for this request')

      credential.counter = signCount === 'increment' ? credential.counter + 1 : 0
      const authData = concat([
        await sha256(utf8(rpId)),
        Uint8Array.of(flags(overrides.userVerified, false)),
        uint32(overrides.signCount ?? credential.counter),
      ])
      const data = clientData(
        overrides.clientDataType ?? 'webauthn.get',
        overrides.challenge ?? request.challenge,
        origin,
      )
      const signed = concat([authData, await sha256(data)])
      const raw = new Uint8Array(
        await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, credential.privateKey, signed),
      )
      return {
        id: credential.id,
        rawId: credential.id,
        type: 'public-key',
        authenticatorAttachment: 'platform',
        clientExtensionResults: {},
        response: {
          clientDataJSON: toBase64Url(data),
          authenticatorData: toBase64Url(authData),
          signature: toBase64Url(rawToDer(raw)),
          ...(discoverable ? { userHandle: credential.userHandle } : {}),
        },
      }
    },
  }
}
