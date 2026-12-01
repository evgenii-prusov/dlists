import type { ItemLanguage, Unit } from './api/types'

/** Unit labels per item language (docs/design.md, R11): шт / Stk. / pcs, кг / kg, г / g, л / l. */
const LABELS: Record<Unit, Record<ItemLanguage, string>> = {
  pcs: { ru: 'шт', de: 'Stk.', en: 'pcs' },
  kg: { ru: 'кг', de: 'kg', en: 'kg' },
  g: { ru: 'г', de: 'g', en: 'g' },
  l: { ru: 'л', de: 'l', en: 'l' },
}

export function unitLabel(unit: Unit, language: ItemLanguage): string {
  return LABELS[unit][language]
}

/** "2 шт", "1,5 кг" (the decimal separator follows the language). */
export function formatQuantity(quantity: number, unit: Unit | null, language: ItemLanguage): string {
  const number = quantity.toLocaleString(language === 'en' ? 'en-US' : language === 'de' ? 'de-DE' : 'ru-RU', {
    maximumFractionDigits: 3,
  })
  return unit ? `${number} ${unitLabel(unit, language)}` : number
}
