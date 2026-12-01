import { useTranslation } from 'react-i18next'
import { useLogout } from '../api/hooks'

/**
 * Settings (docs/ui.md "Settings"). For now only sign out; languages and the
 * household settings come with dlists-23l.13.
 */
export function SettingsView() {
  const { t } = useTranslation()
  const logout = useLogout()

  return (
    <main className="page pt-10 pb-6">
      <h1 className="screen-title">{t('screens.settings')}</h1>
      <button
        type="button"
        className="btn btn-secondary mt-8 w-full"
        disabled={logout.isPending}
        onClick={() => logout.mutate()}
      >
        {logout.isPending ? t('hello.loggingOut') : t('hello.logOut')}
      </button>
    </main>
  )
}
