/** A web link found in typed or pasted text, with a readable name for the list (R19). */
export interface ParsedLink {
  url: string
  /** From the text around the link, else from the URL's words; '' when neither has any. */
  name: string
}

const URL_PATTERN = /https?:\/\/[^\s<>"]+/i
// Words that shops and phones put around a shared link; they are not the item's name.
const BOILERPLATE = [
  /^(check out|look at|schau dir|sieh dir|посмотри)[^:]*:?/i,
  /\b(this|das|diesen|dieses) (deal|product|produkt|artikel)?\s*(an|on amazon)?:?$/i,
  /^amazon\.[a-z.]+:\s*/i,
  /\s:\s[^:]+$/, // "Amazon.de: Name : Elektronik & Foto" ends with the category
]

/** The first http(s) link in the text, or null. */
export function parseLink(text: string): ParsedLink | null {
  const match = text.match(URL_PATTERN)
  if (!match) return null
  const url = match[0].replace(/[.,;)]+$/, '')
  let around = text.replace(match[0], ' ')
  for (const pattern of BOILERPLATE) around = around.replace(pattern, ' ')
  around = around.replace(/\s+/g, ' ').trim().replace(/^[:\-–—,\s]+|[:\-–—\s]+$/g, '')
  return { url, name: around || nameFromUrl(url) }
}

/** "…/Spigen-Ultra-Hybrid-Hülle/dp/B0…" → "Spigen Ultra Hybrid Hülle". */
function nameFromUrl(url: string): string {
  let segments: string[]
  try {
    segments = new URL(url).pathname.split('/').map((s) => decodeURIComponent(s))
  } catch {
    return ''
  }
  // The longest segment made of several words joined by - or _ (a slug), without trailing ids.
  const slugs = segments
    .filter((s) => /[-_]/.test(s) && /\p{L}{3,}/u.test(s))
    .map((s) =>
      s
        .split(/[-_]+/)
        .filter((word) => !/\d{5,}/.test(word))
        .join(' ')
        .replace(/\.html?$/, '')
        .trim(),
    )
    .filter((s) => s.split(' ').length >= 2)
  return slugs.sort((a, b) => b.length - a.length)[0] ?? ''
}
