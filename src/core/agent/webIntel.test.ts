import { describe, expect, it } from 'vitest'
import {
  assertSafePublicUrl,
  decodeHtmlEntities,
  fetchWithTrendCache,
  isPrivateIp,
  parseGoogleTrendsRss,
  parseSocialTrendsHtml,
  resetTrendCaches,
  // @ts-expect-error ESM server module tested directly by Vitest
} from '../../../server/webIntel.mjs'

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

  it('parses Google Trends live RSS XML into ranked topics with traffic volume', () => {
    const sampleXml = `
      <rss><channel>
        <item>
          <title>Kopi Susu Gula Aren</title>
          <ht:approx_traffic>50,000+</ht:approx_traffic>
          <pubDate>Mon, 02 Dec 2026 04:00:00 +0700</pubDate>
          <ht:news_item>
            <ht:news_item_title>Indonesian Coffee Chains Expand Rapidly</ht:news_item_title>
            <ht:news_item_url>https://example.com/coffee-id</ht:news_item_url>
            <ht:news_item_source>Jakarta Biz</ht:news_item_source>
          </ht:news_item>
        </item>
      </channel></rss>
    `
    const parsed = parseGoogleTrendsRss(sampleXml, 10)
    expect(parsed).toHaveLength(1)
    expect(parsed[0]).toMatchObject({
      rank: 1,
      topic: 'Kopi Susu Gula Aren',
      traffic: '50,000+',
      headline: 'Indonesian Coffee Chains Expand Rapidly',
      url: 'https://example.com/coffee-id',
      source: 'Jakarta Biz',
    })
  })

  it('parses live X/Twitter country hashtags from Trends24 HTML', () => {
    const sampleHtml = `
      <ol class="trend-card__list">
        <li><a href="https://twitter.com/search?q=%23KopiIndonesia">#KopiIndonesia</a><span class="tweet-count">42K</span></li>
        <li><a href="https://twitter.com/search?q=Jakarta">Jakarta</a><span class="tweet-count">18K</span></li>
      </ol>
    `
    const parsed = parseSocialTrendsHtml(sampleHtml, 'Trends24 (X/Twitter)', 10)
    expect(parsed).toHaveLength(2)
    expect(parsed[0]).toMatchObject({
      rank: 1,
      tag: '#KopiIndonesia',
      volume: '42K',
      source: 'Trends24 (X/Twitter)',
    })
    expect(parsed[1].tag).toBe('Jakarta')
  })
})


describe('fetchWithTrendCache (million-user singleflight & SWR protection)', () => {
  it('coalesces concurrent misses into 1 upstream fetch and serves stale cache on upstream failure', async () => {
    resetTrendCaches()
    let upstreamCalls = 0
    const fetcher = async () => {
      upstreamCalls += 1
      await new Promise((resolve) => setTimeout(resolve, 15))
      return [{ rank: 1, tag: '#KopiIndonesia' }]
    }

    // 50 simultaneous callers must trigger only ONE upstream request
    const burst = await Promise.all(
      Array.from({ length: 50 }, () => fetchWithTrendCache('social:indonesia', fetcher)),
    )
    expect(upstreamCalls).toBe(1)
    expect(burst[0]).toEqual([{ rank: 1, tag: '#KopiIndonesia' }])
    expect(burst[49]).toEqual([{ rank: 1, tag: '#KopiIndonesia' }])

    // After fresh TTL expires, if upstream fails (e.g. HTTP 429), serve stale cache instead of failing
    const futureNow = Date.now() + 15 * 60 * 1000
    const staleResult = await fetchWithTrendCache(
      'social:indonesia',
      async () => {
        throw new Error('HTTP 429 Too Many Requests')
      },
      { now: futureNow },
    )
    expect(staleResult).toEqual([{ rank: 1, tag: '#KopiIndonesia' }])
    resetTrendCaches()
  })
})
