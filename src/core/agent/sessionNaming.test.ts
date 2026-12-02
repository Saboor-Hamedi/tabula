import { describe, expect, it } from 'vitest'
import {
  generateSessionTitleFromResponse,
  generateSmartSessionTitle,
  isGenericSessionTitle,
} from './sessionNaming'

describe('sessionNaming', () => {
  it('flags greetings, generic names, and single-word titles for upgrade', () => {
    const title = generateSmartSessionTitle('Hello')
    expect(isGenericSessionTitle(title)).toBe(true)
    expect(isGenericSessionTitle('Hello')).toBe(true)
    expect(isGenericSessionTitle('New Conversation')).toBe(true)
    expect(isGenericSessionTitle('Sales')).toBe(true)
    expect(isGenericSessionTitle('orders.xlsx')).toBe(false)
  })

  it('derives a clean 3-to-5-word title from the agent response when user says Hello', () => {
    const title = generateSessionTitleFromResponse(
      'Hello! I am Lumina Tabula. I can help you analyze spreadsheet revenue, compare competitor pricing, and discover regional market trends.',
      'Hello',
    )
    const words = title.split(/\s+/).filter(Boolean)
    expect(words.length).toBeGreaterThanOrEqual(3)
    expect(words.length).toBeLessThanOrEqual(5)
    expect(title.toLowerCase()).not.toContain('hello')
    expect(title.toLowerCase()).not.toContain('new conversation')
    expect(isGenericSessionTitle(title)).toBe(false)
  })

  it('prefers clean markdown headings from the agent response', () => {
    const title = generateSessionTitleFromResponse(
      '## Coffee Shop Margin & Pricing Strategy\nHere is a full breakdown of your Indonesian outlets.',
      'hi',
    )
    const words = title.split(/\s+/).filter(Boolean)
    expect(words.length).toBeGreaterThanOrEqual(3)
    expect(words.length).toBeLessThanOrEqual(5)
    expect(title).toBe('Coffee Shop Margin & Pricing')
  })

  it('extracts 3-to-5-word titles from business prompts and strips filler', () => {
    const title = generateSmartSessionTitle('Can you please compare Chronicle coffee sales in Indonesia?')
    const words = title.split(/\s+/).filter(Boolean)
    expect(words.length).toBeGreaterThanOrEqual(3)
    expect(words.length).toBeLessThanOrEqual(5)
    expect(isGenericSessionTitle(title)).toBe(false)
  })

  it('generates clean 3-to-5-word titles from pasted website URLs', () => {
    const menuTitle = generateSmartSessionTitle('scrape https://familymart.co.id/menu')
    expect(menuTitle.split(/\s+/).length).toBeGreaterThanOrEqual(3)
    expect(menuTitle.split(/\s+/).length).toBeLessThanOrEqual(5)

    const rootTitle = generateSmartSessionTitle('https://tokpee.co/')
    expect(rootTitle.split(/\s+/).length).toBeGreaterThanOrEqual(3)
    expect(rootTitle.split(/\s+/).length).toBeLessThanOrEqual(5)
  })
})
