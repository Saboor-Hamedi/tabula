import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../types'
import { analyzeConversationSignals, formatUserSignalsForPrompt } from './userContext'

describe('conversation user preference and reaction memory', () => {
  it('learns verbosity, standing rules, corrections, and positive reactions across turns', () => {
    const history: ChatMessage[] = [
      {
        id: 'u1',
        role: 'user',
        content: 'Always show currency in IDR and give me a clean comparison table.',
        createdAt: 1,
      },
      {
        id: 'a1',
        role: 'assistant',
        content: 'Here is the comparison table...',
        createdAt: 2,
      },
      {
        id: 'u2',
        role: 'user',
        content: 'No, exclude cancelled orders and keep it short please.',
        createdAt: 3,
      },
      {
        id: 'a2',
        role: 'assistant',
        content: 'Updated without cancelled orders.',
        createdAt: 4,
      },
    ]

    const signals = analyzeConversationSignals(
      history,
      'Perfect! Now do the same for Q4 with a chart.',
    )

    expect(signals.verbosity).toBe('concise')
    expect(signals.standingRules).toHaveLength(1)
    expect(signals.corrections).toHaveLength(1)
    expect(signals.positiveFeedback).toBe(true)
    expect(signals.formatPreferences).toContain('clean comparison tables')
    expect(signals.formatPreferences).toContain('visual charts/plots')

    const prompt = formatUserSignalsForPrompt(signals)
    expect(prompt).toContain('Adaptive User & Reaction Memory')
    expect(prompt).toContain('Always show currency in IDR')
    expect(prompt).toContain('exclude cancelled orders')
  })

  it('detects Indonesian language cues so the agent mirrors the user language', () => {
    const signals = analyzeConversationSignals(
      [],
      'Tolong analisa laporan penjualan di dokumen ini dan buat ringkasan lengkap.',
    )
    expect(signals.nonEnglishHint).toBe('Indonesian')
    expect(signals.verbosity).toBe('detailed')
  })
})
