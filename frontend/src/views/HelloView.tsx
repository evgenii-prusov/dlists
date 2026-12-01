import { useTranslation } from 'react-i18next'
import { useCurrentUser, useLogout } from '../api/hooks'

/** Placeholder home for release 1.0's foundation: proves the session works. */
export function HelloView() {
  const { t } = useTranslation()
  const { data: user } = useCurrentUser()
  const logout = useLogout()

  if (!user) return null

  return (
    <main className="page flex min-h-dvh flex-col pt-10 pb-6">
      <h1 className="screen-title [overflow-wrap:anywhere]">
        {t('hello.title', { email: user.email })}
      </h1>
      <p className="mt-2 text-muted">{t('hello.body')}</p>

      <button
        type="button"
        className="btn btn-secondary mt-auto"
        disabled={logout.isPending}
        onClick={() => logout.mutate()}
      >
        {logout.isPending ? t('hello.loggingOut') : t('hello.logOut')}
      </button>
    </main>
  )
}
