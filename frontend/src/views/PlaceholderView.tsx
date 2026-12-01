import { useTranslation } from 'react-i18next'

/** Stand-in for a screen that is built in a later bead. Shows only its title. */
export function PlaceholderView({ titleKey }: { titleKey: 'screens.shop' | 'screens.trips' | 'screens.settings' }) {
  const { t } = useTranslation()
  return (
    <main className="page pt-10">
      <h1 className="screen-title">{t(titleKey)}</h1>
    </main>
  )
}
