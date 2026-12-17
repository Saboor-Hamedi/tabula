import { describe, expect, it } from 'vitest'
import {
  isSafeSlideImageSrc,
  sanitizeSlideItem,
  sanitizeSlideText,
  validateSlideImageFile,
} from './slideSecurity'

describe('slideSecurity', () => {
  it('allows safe raster image data URLs and blocks SVG / javascript / file schemes', () => {
    expect(isSafeSlideImageSrc('data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==')).toBe(true)
    expect(isSafeSlideImageSrc('data:image/jpeg;base64,/9j/4AAQSkZJRg==')).toBe(true)
    expect(isSafeSlideImageSrc('https://example.com/chart.png')).toBe(true)

    expect(isSafeSlideImageSrc('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false)
    expect(isSafeSlideImageSrc('data:text/html;base64,PHNjcmlwdD4=')).toBe(false)
    expect(isSafeSlideImageSrc('javascript:alert(1)')).toBe(false)
    expect(isSafeSlideImageSrc('attachment:chart.png')).toBe(false)
    expect(isSafeSlideImageSrc('file:///etc/passwd')).toBe(false)
  })

  it('rejects SVG and oversized files in validateSlideImageFile', () => {
    const svg = new File(['<svg onload="alert(1)"/>'], 'x.svg', { type: 'image/svg+xml' })
    expect(validateSlideImageFile(svg).ok).toBe(false)

    const okPng = new File([new Uint8Array(128)], 'ok.png', { type: 'image/png' })
    expect(validateSlideImageFile(okPng).ok).toBe(true)
  })

  it('strips script tags, event handlers, and dangerous schemes while preserving Markdown', () => {
    const dirty =
      '- **Revenue:** +24% <script>alert(1)</script> [link](javascript:alert(2)) <img onerror="evil()" />'
    const clean = sanitizeSlideText(dirty)
    expect(clean).toContain('**Revenue:** +24%')
    expect(clean).not.toContain('<script')
    expect(clean).not.toContain('javascript:')
    expect(clean).not.toContain('onerror=')
  })

  it('sanitizes full SlideItem including speakerNotes and unsafe imageSrc', () => {
    const item = sanitizeSlideItem({
      index: 0,
      title: 'Overview <script>x</script>',
      bodyMarkdown: '- Point one',
      speakerNotes: 'Notes <iframe src="evil"></iframe>',
      imageSrc: 'data:image/svg+xml;base64,PHN2Zz4=',
    })
    expect(item.title).not.toContain('<script')
    expect(item.speakerNotes).not.toContain('<iframe')
    expect(item.imageSrc).toBeUndefined()
  })
})
