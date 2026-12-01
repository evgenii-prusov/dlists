import { describe, expect, it } from 'vitest'
import { detectLanguage } from './index'
import de from './de.json'
import en from './en.json'
import ru from './ru.json'

function keysOf(obj: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    v !== null && typeof v === 'object'
      ? keysOf(v as Record<string, unknown>, `${prefix}${k}.`)
      : [`${prefix}${k}`],
  )
}

// Locales need different plural forms (en/de: one/other, ru: one/few/many/other),
// so parity is checked on base keys with the plural suffix stripped.
const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/
function baseKeysOf(obj: Record<string, unknown>): string[] {
  return [...new Set(keysOf(obj).map((k) => k.replace(PLURAL_SUFFIX, '')))].sort()
}

function withBrowserLanguage(language: string, fn: () => void) {
  const original = Object.getOwnPropertyDescriptor(window.navigator, 'language')
  Object.defineProperty(window.navigator, 'language', { value: language, configurable: true })
  try {
    fn()
  } finally {
    if (original) Object.defineProperty(window.navigator, 'language', original)
    else delete (window.navigator as { language?: string }).language
  }
}

describe('i18n catalogs', () => {
  it.each([
    ['de', de],
    ['ru', ru],
  ])('%s has exactly the same keys as en (modulo plural forms)', (_, catalog) => {
    expect(baseKeysOf(catalog)).toEqual(baseKeysOf(en))
  })

  it('has no empty messages', () => {
    for (const catalog of [en, de, ru]) {
      const walk = (obj: Record<string, unknown>) => {
        for (const v of Object.values(obj)) {
          if (v !== null && typeof v === 'object') walk(v as Record<string, unknown>)
          else expect(String(v).trim()).not.toBe('')
        }
      }
      walk(catalog)
    }
  })
})

describe('detectLanguage', () => {
  it('prefers the stored choice over the browser language', () => {
    localStorage.setItem('dlists_lang', 'de')
    withBrowserLanguage('ru-RU', () => expect(detectLanguage()).toBe('de'))
  })

  it('ignores invalid stored values and falls back to the browser language', () => {
    localStorage.setItem('dlists_lang', 'fr')
    withBrowserLanguage('ru-RU', () => expect(detectLanguage()).toBe('ru'))
  })

  it.each([
    ['ru-RU', 'ru'],
    ['de-DE', 'de'],
    ['de', 'de'],
    ['en-GB', 'en'],
    ['fr-FR', 'en'],
  ])('maps browser locale %s to %s', (browser, expected) => {
    withBrowserLanguage(browser, () => expect(detectLanguage()).toBe(expected))
  })
})
