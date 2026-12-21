import { describe, expect, it } from 'vitest'
import { admitCeremonyOrigin, configuredOrigins } from './ceremonyOrigin'

const config = { origins: ['https://app.example.test', 'http://localhost'], rpId: 'example.test' }

describe('the origin allowlist', () => {
  it('admits an exact origin and binds it to the configured rpID', () => {
    expect(admitCeremonyOrigin('https://app.example.test', config)).toEqual({
      origin: 'https://app.example.test',
      rpId: 'example.test',
    })
  })

  it.each([
    'https://app.example.test/',
    'https://app.example.test:8443',
    'http://app.example.test',
    'https://evil.example.test',
    'https://app.example.test.evil.test',
    'https://example.test',
    'https://user@app.example.test',
    '',
    'not a url',
  ])('refuses %j', (origin) => {
    expect(admitCeremonyOrigin(origin, config)).toBeNull()
  })

  it('admits localhost on any valid port, with its own hostname as rpID', () => {
    expect(admitCeremonyOrigin('http://localhost:3500', config)).toEqual({
      origin: 'http://localhost:3500',
      rpId: 'localhost',
    })
    expect(admitCeremonyOrigin('http://localhost:99999', config)).toBeNull()
    expect(admitCeremonyOrigin('http://localhost:0', config)).toBeNull()
  })

  it('refuses everything when nothing is configured', () => {
    expect(admitCeremonyOrigin('https://app.example.test', { origins: [], rpId: 'example.test' })).toBeNull()
    expect(configuredOrigins(undefined)).toEqual([])
    expect(configuredOrigins(' ')).toEqual([])
  })

  it('refuses a non-localhost origin when the rpID is unset or does not cover its host', () => {
    expect(
      admitCeremonyOrigin('https://app.example.test', { origins: config.origins, rpId: undefined }),
    ).toBeNull()
    expect(
      admitCeremonyOrigin('https://app.example.test', { origins: config.origins, rpId: 'other.test' }),
    ).toBeNull()
    expect(
      admitCeremonyOrigin('https://app.example.test', { origins: config.origins, rpId: 'test' }),
    ).not.toBeNull()
  })

  it('reads a comma list and drops trailing slashes', () => {
    expect(configuredOrigins('https://a.test/, https://b.test')).toEqual(['https://a.test', 'https://b.test'])
  })
})
