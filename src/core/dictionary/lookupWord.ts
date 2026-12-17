/**
 * Reusable Oxford-style Dictionary & Multi-Language Translation service.
 *
 * - Single words: fetches IPA phonetics, audio pronunciation, parts of speech,
 *   numbered definitions, usage examples, synonyms, and antonyms.
 * - Multi-language translation: translates words or phrases into the user's
 *   chosen target language with in-memory caching and AbortSignal support.
 */

export interface DictionaryDefinition {
  definition: string
  example?: string
  synonyms: string[]
  antonyms: string[]
}

export interface DictionaryMeaning {
  partOfSpeech: string
  definitions: DictionaryDefinition[]
  synonyms: string[]
  antonyms: string[]
}

export interface DictionaryEntry {
  word: string
  phonetic?: string
  audioUrl?: string
  meanings: DictionaryMeaning[]
}

export interface TranslationLanguage {
  code: string
  label: string
}

export const TRANSLATION_LANGUAGES: readonly TranslationLanguage[] = [
  { code: 'en', label: 'English (Oxford)' },
  { code: 'id', label: 'Indonesian' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'ar', label: 'Arabic' },
  { code: 'zh-CN', label: 'Chinese' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ko', label: 'Korean' },
  { code: 'hi', label: 'Hindi' },
  { code: 'tr', label: 'Turkish' },
  { code: 'pt', label: 'Portuguese' },
] as const

const CACHE_LIMIT = 120
const dictionaryCache = new Map<string, DictionaryEntry | null>()
const translationCache = new Map<string, string>()

function setBoundedCache<K, V>(map: Map<K, V>, key: K, value: V): void {
  if (map.has(key)) map.delete(key)
  else if (map.size >= CACHE_LIMIT) {
    const oldest = map.keys().next().value
    if (oldest !== undefined) map.delete(oldest)
  }
  map.set(key, value)
}

/** Extracts a clean single lookup headword if the selection is a single word (or short hyphenated word). */
export function normalizeLookupWord(raw: string): string | null {
  const cleaned = (raw || '')
    .trim()
    .replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '')
    .toLowerCase()
  if (!cleaned || cleaned.length > 42 || /\s/.test(cleaned)) return null
  if (!/^[a-z]+(?:[-'][a-z]+)*$/.test(cleaned)) return null
  return cleaned
}

interface RawDictApiResponse {
  word?: string
  phonetic?: string
  phonetics?: Array<{ text?: string; audio?: string }>
  meanings?: Array<{
    partOfSpeech?: string
    definitions?: Array<{
      definition?: string
      example?: string
      synonyms?: string[]
      antonyms?: string[]
    }>
    synonyms?: string[]
    antonyms?: string[]
  }>
}

/**
 * Looks up an English word's Oxford-style definitions, phonetics, examples, and synonyms.
 */
export async function lookupDictionaryWord(
  rawText: string,
  signal?: AbortSignal,
): Promise<DictionaryEntry | null> {
  const word = normalizeLookupWord(rawText)
  if (!word) return null

  if (dictionaryCache.has(word)) {
    return dictionaryCache.get(word) ?? null
  }

  try {
    const response = await fetch(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
      { signal },
    )
    if (!response.ok) {
      if (response.status === 404) {
        setBoundedCache(dictionaryCache, word, null)
      }
      return null
    }
    const payload = (await response.json()) as RawDictApiResponse[]
    if (!Array.isArray(payload) || payload.length === 0) {
      setBoundedCache(dictionaryCache, word, null)
      return null
    }

    const first = payload[0]
    const phonetics = Array.isArray(first.phonetics) ? first.phonetics : []
    const phonetic =
      first.phonetic?.trim() ||
      phonetics.find((p) => typeof p.text === 'string' && p.text.trim())?.text?.trim() ||
      undefined
    const audioUrl =
      phonetics.find((p) => typeof p.audio === 'string' && p.audio.trim().startsWith('http'))?.audio?.trim() ||
      undefined

    const meaningsMap = new Map<string, DictionaryMeaning>()
    for (const entry of payload.slice(0, 2)) {
      for (const m of entry.meanings ?? []) {
        const pos = (m.partOfSpeech || 'term').trim().toLowerCase()
        const existing = meaningsMap.get(pos) ?? {
          partOfSpeech: pos,
          definitions: [],
          synonyms: [],
          antonyms: [],
        }

        const synSet = new Set(existing.synonyms)
        const antSet = new Set(existing.antonyms)
        for (const s of m.synonyms ?? []) if (s?.trim()) synSet.add(s.trim())
        for (const a of m.antonyms ?? []) if (a?.trim()) antSet.add(a.trim())

        for (const d of (m.definitions ?? []).slice(0, 4)) {
          if (!d?.definition?.trim()) continue
          const dSyns = (d.synonyms ?? []).filter(Boolean)
          const dAnts = (d.antonyms ?? []).filter(Boolean)
          for (const s of dSyns) synSet.add(s)
          for (const a of dAnts) antSet.add(a)
          if (existing.definitions.length < 4) {
            existing.definitions.push({
              definition: d.definition.trim(),
              example: d.example?.trim() || undefined,
              synonyms: dSyns.slice(0, 6),
              antonyms: dAnts.slice(0, 4),
            })
          }
        }

        existing.synonyms = Array.from(synSet).slice(0, 10)
        existing.antonyms = Array.from(antSet).slice(0, 6)
        if (existing.definitions.length > 0) {
          meaningsMap.set(pos, existing)
        }
      }
    }

    const result: DictionaryEntry = {
      word: first.word?.trim() || word,
      phonetic,
      audioUrl,
      meanings: Array.from(meaningsMap.values()),
    }
    setBoundedCache(dictionaryCache, word, result)
    return result
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    return null
  }
}

/**
 * Translates a word or phrase from English to the target language code (e.g. 'id', 'es', 'ar').
 */
export async function translateText(
  rawText: string,
  targetLang: string,
  signal?: AbortSignal,
): Promise<string | null> {
  const clean = (rawText || '').replace(/\s+/g, ' ').trim().slice(0, 320)
  if (!clean || targetLang === 'en') return null

  const cacheKey = `${targetLang}::${clean.toLowerCase()}`
  const cached = translationCache.get(cacheKey)
  if (cached) return cached

  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean)}&langpair=en|${encodeURIComponent(targetLang)}`
    const response = await fetch(url, { signal })
    if (!response.ok) return null
    const data = (await response.json()) as {
      responseData?: { translatedText?: string }
    }
    const translated = data?.responseData?.translatedText?.trim()
    if (!translated || /^MYMEMORY WARNING/i.test(translated)) return null
    setBoundedCache(translationCache, cacheKey, translated)
    return translated
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    return null
  }
}
