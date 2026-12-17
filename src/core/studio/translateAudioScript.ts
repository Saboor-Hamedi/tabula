import { generateText } from 'ai'
import { createDeepSeekModel } from '../deepseek/client'
import type { ModelId } from '../types'
import { stripMarkdownForSpeech, type StudioLanguage } from './studioUtils'

/**
 * Uses the DeepSeek agent to rewrite/translate an audio briefing script into
 * 100% fluent, natural spoken English, Bahasa Indonesia, or Chinese (no mixed languages).
 */
export async function translateAudioScriptWithAgent({
  sourceText,
  targetLanguage,
  model,
}: {
  sourceText: string
  targetLanguage: StudioLanguage
  model: ModelId
}): Promise<string> {
  const cleanSource = stripMarkdownForSpeech(sourceText).slice(0, 6500)
  if (!cleanSource) return ''

  const langGuide =
    targetLanguage === 'Bahasa Indonesia'
      ? 'natural, fluent spoken Bahasa Indonesia (100% Bahasa Indonesia — translate all English concepts and terms cleanly, do NOT mix English sentences or phrases).'
      : targetLanguage === 'Chinese'
        ? 'natural, fluent spoken Simplified Chinese (100% 中文 — translate all English concepts and terms cleanly, do NOT mix English sentences or phrases).'
        : 'natural, fluent spoken English.'

  const system = [
    'You are an executive audio script editor and translator inside Lumina Tabula.',
    `Rewrite the source briefing below into ${langGuide}`,
    'Rules:',
    '- Output ONLY the clean spoken narration paragraphs ready to be read aloud.',
    '- No Markdown symbols, no bullet dashes, no headings with #, no stage directions, and no preamble.',
    '- Preserve every key insight, number, and takeaway accurately while making it flow effortlessly when spoken.',
    '',
    '## Source Content',
    cleanSource,
  ].join('\n')

  const { text } = await generateText({
    model: createDeepSeekModel(model),
    system,
    prompt: `Produce the complete spoken narration in ${targetLanguage}.`,
    providerOptions: {
      deepseek: {
        thinking: { type: 'disabled' as const },
      },
    },
  })

  return (text || '').trim()
}
