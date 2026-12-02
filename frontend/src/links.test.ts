import { describe, expect, it } from 'vitest'
import { findLink } from './links'

describe('findLink', () => {
  it('finds nothing in plain text', () => {
    expect(findLink('Молоко 2 л')).toBeNull()
  })

  it('finds a bare link', () => {
    expect(findLink('https://www.amazon.de/Anker/dp/B0CHX1W1XY?th=1')).toBe('https://www.amazon.de/Anker/dp/B0CHX1W1XY?th=1')
  })

  it('finds the link inside shared text, without trailing punctuation', () => {
    expect(findLink('Schau dir das an: https://amzn.eu/d/aBc123X.')).toBe('https://amzn.eu/d/aBc123X')
  })
})
