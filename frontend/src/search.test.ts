import { describe, expect, it } from 'vitest'
import { type CatalogProduct, editDistance, fromWrongLayout, searchCatalog, swapGermanKeys } from './search'

function product(partial: Partial<CatalogProduct> & { id: number }): CatalogProduct {
  return {
    name_ru: null,
    name_de: null,
    name_en: null,
    first_language: 'ru',
    section_id: 1,
    aliases: [],
    purchases_90d: 0,
    last_bought_at: null,
    ...partial,
  }
}

const catalog: CatalogProduct[] = [
  product({ id: 1, name_ru: 'Молоко', name_de: 'Milch', name_en: 'Milk', aliases: ['молоко 3,5%', 'H-MILCH 3,5%'] }),
  product({ id: 2, name_ru: 'Молочный шоколад', first_language: 'ru' }),
  product({ id: 3, name_ru: 'Хлеб', name_de: 'Brot', name_en: 'Bread' }),
  product({ id: 4, name_de: 'Äpfel', first_language: 'de' }),
  product({ id: 5, name_en: 'Olive oil', first_language: 'en', purchases_90d: 2 }),
]

describe('matching', () => {
  it('finds a product by the start of any name or alias, in any language', () => {
    expect(searchCatalog('мол', catalog, new Set(), 'ru').suggestions.map((s) => s.product.id)).toEqual([1, 2])
    expect(searchCatalog('milch', catalog, new Set(), 'ru').suggestions[0].product.id).toBe(1)
    expect(searchCatalog('H-MILCH', catalog, new Set(), 'ru').suggestions[0].product.id).toBe(1)
  })

  it('matches the start of a word, not only the start of the name', () => {
    expect(searchCatalog('oil', catalog, new Set(), 'ru').suggestions[0].product.id).toBe(5)
  })

  it('tolerates a typo of up to two letters', () => {
    const result = searchCatalog('молако', catalog, new Set(), 'ru')
    expect(result.suggestions.map((s) => s.product.id)).toContain(1)
    expect(result.suggestions.find((s) => s.product.id === 1)!.quality).toBe(1)
  })

  it('treats ё as е', () => {
    expect(searchCatalog('хлёб', catalog, new Set(), 'ru').suggestions[0].product.id).toBe(3)
  })

  it('finds a product typed on the wrong keyboard layout and says so', () => {
    const result = searchCatalog('vjkjrj', catalog, new Set(), 'ru')
    expect(result.layoutQuery).toBe('молоко')
    expect(result.suggestions[0].product.id).toBe(1)
  })

  it('finds a product typed on a German keyboard layout', () => {
    expect(fromWrongLayout(swapGermanKeys('vjkjrj'))).toBe('молоко')
    const german = searchCatalog('vjkjrj', catalog, new Set(), 'ru')
    expect(german.suggestions.length).toBeGreaterThan(0)
  })

  it('returns nothing for empty input or no match', () => {
    expect(searchCatalog('   ', catalog, new Set(), 'ru').suggestions).toEqual([])
    expect(searchCatalog('zzzzqq', catalog, new Set(), 'ru')).toEqual({ suggestions: [], layoutQuery: null })
  })
})

describe('ranking', () => {
  it('puts start-of-name matches before word-start matches', () => {
    const items = [
      product({ id: 20, name_ru: 'Яблочный сок' }), // «сок» is a word in the middle
      product({ id: 21, name_ru: 'Сок ананас' }), // «сок» is the start
    ]
    const ids = searchCatalog('сок', items, new Set(), 'ru').suggestions.map((s) => s.product.id)
    expect(ids).toEqual([21, 20])
  })

  it('ranks by purchases in the last 90 days, then by how recently', () => {
    const items = [
      product({ id: 10, name_ru: 'Соль', purchases_90d: 1 }),
      product({ id: 11, name_ru: 'Сок', purchases_90d: 5 }),
      product({ id: 12, name_ru: 'Сахар', purchases_90d: 5, last_bought_at: '2026-11-30T00:00:00' }),
    ]
    const ids = searchCatalog('с', items, new Set(), 'ru').suggestions.map((s) => s.product.id)
    expect(ids).toEqual([12, 11, 10])
  })

  it('puts items already on the list last, marked', () => {
    const result = searchCatalog('мол', catalog, new Set([2]), 'ru')
    expect(result.suggestions[result.suggestions.length - 1].product.id).toBe(2)
    expect(result.suggestions.find((s) => s.product.id === 2)!.onList).toBe(true)
  })

  it('shows at most five suggestions', () => {
    const many = Array.from({ length: 9 }, (_, i) => product({ id: 100 + i, name_ru: `Сок ${i}` }))
    expect(searchCatalog('сок', many, new Set(), 'ru').suggestions).toHaveLength(5)
  })
})

describe('labels', () => {
  it('uses the item language name, and falls back to the first language', () => {
    expect(searchCatalog('milch', catalog, new Set(), 'en').suggestions[0].label).toBe('Milk')
    expect(searchCatalog('äpfel', catalog, new Set(), 'en').suggestions[0].label).toBe('Äpfel')
  })
})

describe('helpers', () => {
  it('computes a capped edit distance', () => {
    expect(editDistance('молако', 'молоко', 2)).toBe(1)
    expect(editDistance('abc', 'xyz', 2)).toBe(3)
    expect(editDistance('abcdef', 'x', 2)).toBe(3)
  })
})
