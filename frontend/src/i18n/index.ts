import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import de from './de.json'
import en from './en.json'
import ru from './ru.json'

/**
 * Interface languages (docs/ui.md). Item names follow a separate, per-user item
 * language that comes from the data, not from these catalogs.
 */
export const LANGUAGES = ['en', 'de', 'ru'] as const
export type Language = (typeof LANGUAGES)[number]
const KEY = 'dlists_lang'

function isLanguage(value: string | null | undefined): value is Language {
  return (LANGUAGES as readonly (string | null | undefined)[]).includes(value)
}

/**
 * Until the interface language is a per-user setting on the server, it comes
 * from a stored choice or the browser, with English as the fallback.
 */
export function detectLanguage(): Language {
  const stored = localStorage.getItem(KEY)
  if (isLanguage(stored)) return stored
  const browser = navigator.language?.toLowerCase().slice(0, 2)
  return isLanguage(browser) ? browser : 'en'
}

i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, de: { translation: de }, ru: { translation: ru } },
  lng: detectLanguage(),
  fallbackLng: 'en',
  // Resources are bundled, so init synchronously: t() is usable right away
  // and components never suspend waiting for catalogs.
  initAsync: false,
  interpolation: { escapeValue: false },
})

document.documentElement.lang = i18n.language

export default i18n
