import { describe, expect, it } from 'vitest'
import { parseLink } from './links'

describe('parseLink', () => {
  it('finds nothing in plain text', () => {
    expect(parseLink('Молоко 2 л')).toBeNull()
  })

  it('takes the name from an Amazon URL slug', () => {
    expect(parseLink('https://www.amazon.de/Spigen-Ultra-Hybrid-H%C3%BClle/dp/B0CHX1W1XY?th=1')).toEqual({
      url: 'https://www.amazon.de/Spigen-Ultra-Hybrid-H%C3%BClle/dp/B0CHX1W1XY?th=1',
      name: 'Spigen Ultra Hybrid Hülle',
    })
  })

  it('leaves the name empty for a short link with no words in it', () => {
    expect(parseLink('https://amzn.eu/d/aBc123X')).toEqual({ url: 'https://amzn.eu/d/aBc123X', name: '' })
  })

  it('uses the text around a shared link as the name', () => {
    expect(parseLink('Anker USB-C Ladekabel, 2 m https://amzn.eu/d/aBc123X')).toEqual({
      url: 'https://amzn.eu/d/aBc123X',
      name: 'Anker USB-C Ladekabel, 2 m',
    })
    expect(parseLink('Amazon.de: Anker Powerbank : Elektronik & Foto\nhttps://amzn.eu/d/x1')?.name).toBe(
      'Anker Powerbank',
    )
  })

  it('drops share boilerplate and falls back to the slug', () => {
    expect(parseLink('Schau dir das an: https://www.otto.de/p/philips-wasserkocher-hd9350-1234567/')?.name).toBe(
      'philips wasserkocher hd9350',
    )
  })
})
