import { describe, expect, it } from 'vitest'
import { splitQuantity } from './units'

describe('splitQuantity', () => {
  it.each([
    ['Яблоки зеленые 4шт', { name: 'Яблоки зеленые', quantity: 4, unit: 'pcs' }],
    ['Яблоки зеленые 8 шт.', { name: 'Яблоки зеленые', quantity: 8, unit: 'pcs' }],
    ['Яйца 1', { name: 'Яйца', quantity: 1, unit: null }],
    ['Мука 1,5 кг', { name: 'Мука', quantity: 1.5, unit: 'kg' }],
    ['10 Eier', { name: 'Eier', quantity: 10, unit: null }],
    ['Äpfel 6 Stk.', { name: 'Äpfel', quantity: 6, unit: 'pcs' }],
    ['Молоко 3,5%', { name: 'Молоко 3,5%', quantity: null, unit: null }],
    ['Vitamin B12', { name: 'Vitamin B12', quantity: null, unit: null }],
    ['Cola 0', { name: 'Cola 0', quantity: null, unit: null }],
  ])('%s', (text, expected) => {
    expect(splitQuantity(text)).toEqual(expected)
  })
})
