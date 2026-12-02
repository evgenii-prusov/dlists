const URL_PATTERN = /https?:\/\/[^\s<>"]+/i

/** The first http(s) link in pasted text, or null. The item's name is always typed by hand (R19a). */
export function findLink(text: string): string | null {
  const match = text.match(URL_PATTERN)
  return match ? match[0].replace(/[.,;)]+$/, '') : null
}
