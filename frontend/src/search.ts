/**
 * On-device product search for the add box (docs/ui.md "List", R18).
 *
 * Matching, in order: the start of a name or alias, the start of any word in it,
 * a typo of up to two letters, and the same text typed on the wrong keyboard
 * layout (`vjkjrj` → «молоко»). Ranking: match quality, then purchases in the
 * last 90 days, then how recently we bought it.
 */

export interface CatalogProduct {
  id: number
  name_ru: string | null
  name_de: string | null
  name_en: string | null
  first_language: string
  section_id: number | null
  aliases: string[]
  purchases_90d: number
  last_bought_at: string | null
}

export interface Suggestion {
  product: CatalogProduct
  /** The name shown in the list: the item language's name, else the first one we have. */
  label: string
  /** How well it matched: 3 start of a name, 2 word start or layout, 1 typo. */
  quality: number
  onList: boolean
}

export const MAX_SUGGESTIONS = 5
const MAX_TYPO = 2

/** Lower case, ё → е, trimmed, spaces collapsed. */
export function normalize(text: string): string {
  return text.trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ')
}

// Russian letters on the same keys as the Latin letters of a QWERTY layout (ЙЦУКЕН).
const QWERTY_TO_RU: Record<string, string> = {
  q: 'й', w: 'ц', e: 'у', r: 'к', t: 'е', y: 'н', u: 'г', i: 'ш', o: 'щ', p: 'з', '[': 'х', ']': 'ъ',
  a: 'ф', s: 'ы', d: 'в', f: 'а', g: 'п', h: 'р', j: 'о', k: 'л', l: 'д', ';': 'ж', "'": 'э',
  z: 'я', x: 'ч', c: 'с', v: 'м', b: 'и', n: 'т', m: 'ь', ',': 'б', '.': 'ю',
}

/** Text typed on a Russian keyboard while the layout was Latin (`vjkjrj` → `молоко`). */
export function fromWrongLayout(text: string): string {
  return normalize(text)
    .split('')
    .map((ch) => QWERTY_TO_RU[ch] ?? ch)
    .join('')
}

/** A German (QWERTZ) keyboard puts Z and Y on each other's keys. */
export function swapGermanKeys(text: string): string {
  return text.replace(/[yz]/gi, (ch) => (ch === ch.toLowerCase() ? (ch === 'y' ? 'z' : 'y') : ch === 'Y' ? 'Z' : 'Y'))
}

export function hasLatin(text: string): boolean {
  return /[a-z]/i.test(text)
}

/** Levenshtein distance, capped: anything above `limit` returns limit + 1. */
export function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const current = [i]
    let rowMin = current[0]
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost)
      rowMin = Math.min(rowMin, current[j])
    }
    if (rowMin > limit) return limit + 1
    previous = current
  }
  return Math.min(previous[b.length], limit + 1)
}

/** Every normalized name and alias the product can be found by. */
function searchTexts(product: CatalogProduct): string[] {
  const names = [product.name_ru, product.name_de, product.name_en, ...product.aliases]
  return names.filter((n): n is string => Boolean(n)).map(normalize)
}

/** Best match quality of one query against one text: 0 for no match. */
function textQuality(query: string, text: string): number {
  if (!query) return 0
  if (text.startsWith(query)) return 3
  const words = text.split(' ')
  if (words.some((word) => word.startsWith(query))) return 2
  if (query.length >= 4) {
    // A typo: compare against the same-length start of each word.
    for (const word of words) {
      const head = word.slice(0, query.length)
      if (editDistance(query, head, MAX_TYPO) <= MAX_TYPO) return 1
    }
  }
  return 0
}

function bestQuality(query: string, product: CatalogProduct): number {
  return Math.max(0, ...searchTexts(product).map((text) => textQuality(query, text)))
}

function labelFor(product: CatalogProduct, itemLanguage: string): string {
  const own = product[`name_${itemLanguage}` as 'name_ru' | 'name_de' | 'name_en']
  if (own) return own
  return (
    product[`name_${product.first_language}` as 'name_ru' | 'name_de' | 'name_en'] ??
    product.name_ru ??
    product.name_de ??
    product.name_en ??
    ''
  )
}

function rank(a: Suggestion, b: Suggestion): number {
  if (a.onList !== b.onList) return a.onList ? 1 : -1 // items already on the list go last
  if (a.quality !== b.quality) return b.quality - a.quality
  if (a.product.purchases_90d !== b.product.purchases_90d) {
    return b.product.purchases_90d - a.product.purchases_90d
  }
  return (b.product.last_bought_at ?? '').localeCompare(a.product.last_bought_at ?? '')
}

export interface SearchResult {
  suggestions: Suggestion[]
  /** Set when nothing matched as typed and the layout-swapped text was used instead. */
  layoutQuery: string | null
}

/**
 * Suggestions for the add box. `onListIds` are the product ids already on the list.
 * Tries the text as typed; if nothing matches and the text has Latin letters, tries the
 * wrong-layout and German-layout readings too, and says which one it used.
 */
export function searchCatalog(
  input: string,
  products: CatalogProduct[],
  onListIds: Set<number>,
  itemLanguage: string,
): SearchResult {
  const query = normalize(input)
  if (!query) return { suggestions: [], layoutQuery: null }

  const run = (q: string): Suggestion[] =>
    products
      .map((product) => ({
        product,
        label: labelFor(product, itemLanguage),
        quality: bestQuality(q, product),
        onList: onListIds.has(product.id),
      }))
      .filter((s) => s.quality > 0)
      .sort(rank)
      .slice(0, MAX_SUGGESTIONS)

  const direct = run(query)
  if (direct.length > 0 || !hasLatin(query)) return { suggestions: direct, layoutQuery: null }

  for (const alternative of [fromWrongLayout(query), fromWrongLayout(swapGermanKeys(query))]) {
    if (alternative === query) continue
    const found = run(alternative)
    if (found.length > 0) {
      // The layout match is ranked like a word-start match, so it never beats a direct one.
      return { suggestions: found.map((s) => ({ ...s, quality: Math.min(s.quality, 2) })), layoutQuery: alternative }
    }
  }
  return { suggestions: [], layoutQuery: null }
}
