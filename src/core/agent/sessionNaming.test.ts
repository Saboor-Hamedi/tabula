import { describe, expect, it } from 'vitest'
import { generateSmartSessionTitle, isGenericSessionTitle } from './sessionNaming'

describe('sessionNaming', () => {
  it('turns simple greetings into a generic title that can upgrade later', () => {
    const title = generateSmartSessionTitle('hello!')
    expect(title).toBe('New Conversation')
    expect(isGenericSessionTitle(title)).toBe(true)
  })

  it('extracts smart titles from business prompts and strips filler', () => {
    expect(generateSmartSessionTitle('Can you please compare Chronicle coffee sales in Indonesia?')).toBe(
      'Compare Chronicle Coffee Sales in Indonesia',
    )
    expect(isGenericSessionTitle('Compare Chronicle Coffee Sales in Indonesia')).toBe(false)
  })

  it('generates clean titles from pasted website URLs', () => {
    expect(generateSmartSessionTitle('scrape https://familymart.co.id/menu')).toBe(
      'Familymart Menu Analysis',
    )
    expect(generateSmartSessionTitle('https://tokpee.co/')).toBe('Tokpee Website Analysis')
  })

  it('safely clamps very long prompts on word boundaries', () => {
    const longPrompt =
      'Analyze monthly revenue, customer churn, product margin, regional breakdown, and competitor pricing across every Indonesian retail branch for Q1 through Q4'
    const title = generateSmartSessionTitle(longPrompt)
    expect(title.length).toBeLessThanOrEqual(44)
    expect(title.endsWith('…')).toBe(true)
  })
})
