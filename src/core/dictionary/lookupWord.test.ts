import { describe, expect, it, vi } from 'vitest'
import {
  lookupDictionaryWord,
  normalizeLookupWord,
  translateText,
} from './lookupWord'

describe('Oxford dictionary and translation service', () => {
  it('normalizes single words cleanly and rejects multi-word sentences', () => {
    expect(normalizeLookupWord('  "Revenue," ')).toBe('revenue')
    expect(normalizeLookupWord('self-learning.')).toBe('self-learning')
    expect(normalizeLookupWord('two separate words')).toBeNull()
    expect(normalizeLookupWord('12345')).toBeNull()
  })

  it('parses phonetics, definitions, examples, and synonyms from dictionary API and caches results', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [
        {
          word: 'retention',
          phonetic: '/rɪˈtɛnʃən/',
          phonetics: [{ text: '/rɪˈtɛnʃən/', audio: 'https://example.com/retention.mp3' }],
          meanings: [
            {
              partOfSpeech: 'noun',
              definitions: [
                {
                  definition: 'The continued possession, use, or control of something.',
                  example: 'Active recall improves long-term retention.',
                  synonyms: ['preservation', 'keeping'],
                },
              ],
              synonyms: ['maintenance'],
              antonyms: ['loss'],
            },
          ],
        },
      ],
    })

    const origFetch = globalThis.fetch
    globalThis.fetch = mockFetch as unknown as typeof fetch
    try {
      const entry = await lookupDictionaryWord('Retention!')
      expect(entry).not.toBeNull()
      expect(entry?.word).toBe('retention')
      expect(entry?.phonetic).toBe('/rɪˈtɛnʃən/')
      expect(entry?.audioUrl).toBe('https://example.com/retention.mp3')
      expect(entry?.meanings[0].partOfSpeech).toBe('noun')
      expect(entry?.meanings[0].definitions[0].example).toContain('Active recall')
      expect(entry?.meanings[0].synonyms).toContain('preservation')

      // Second lookup hits in-memory cache
      const cached = await lookupDictionaryWord('retention')
      expect(cached?.word).toBe('retention')
      expect(mockFetch).toHaveBeenCalledTimes(1)
    } finally {
      globalThis.fetch = origFetch
    }
  })

  it('translates phrases to target languages cleanly', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        responseData: { translatedText: 'pembelajaran mandiri' },
      }),
    })

    const origFetch = globalThis.fetch
    globalThis.fetch = mockFetch as unknown as typeof fetch
    try {
      const result = await translateText('self learning', 'id')
      expect(result).toBe('pembelajaran mandiri')
      expect(mockFetch).toHaveBeenCalledTimes(1)
    } finally {
      globalThis.fetch = origFetch
    }
  })
})
