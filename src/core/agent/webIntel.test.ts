import { describe, expect, it } from 'vitest'
// @ts-expect-error ESM server module tested directly by Vitest
import { assertSafePublicUrl, decodeHtmlEntities, isPrivateIp } from '../../../server/webIntel.mjs'

describe('webIntel security and helpers', () => {
  it('blocks private, loopback, link-local, and metadata IP addresses', () => {
    expect(isPrivateIp('127.0.0.1')).toBe(true)
    expect(isPrivateIp('10.0.0.5')).toBe(true)
    expect(isPrivateIp('172.16.0.1')).toBe(true)
    expect(isPrivateIp('192.168.1.10')).toBe(true)
    expect(isPrivateIp('169.254.169.254')).toBe(true)
    expect(isPrivateIp('::1')).toBe(true)
    expect(isPrivateIp('::ffff:127.0.0.1')).toBe(true)
    expect(isPrivateIp('fc00::1')).toBe(true)
    expect(isPrivateIp('8.8.8.8')).toBe(false)
    expect(isPrivateIp('1.1.1.1')).toBe(false)
  })

  it('rejects localhost, internal hostnames, and non-HTTP schemes', async () => {
    await expect(assertSafePublicUrl('http://localhost:8787')).rejects.toThrow(/not allowed/i)
    await expect(assertSafePublicUrl('http://127.0.0.1/secret')).rejects.toThrow(/not allowed/i)
    await expect(assertSafePublicUrl('http://metadata.google.internal')).rejects.toThrow(/not allowed/i)
    await expect(assertSafePublicUrl('file:///etc/passwd')).rejects.toThrow(/http/i)
  })

  it('decodes named and numeric HTML entities cleanly', () => {
    expect(decodeHtmlEntities('Coffee &amp; Tea &#8212; Rp&nbsp;18.000 &quot;Special&quot;')).toBe(
      'Coffee & Tea — Rp 18.000 "Special"',
    )
  })
})
