import { useEffect } from 'react'
import { Outlet } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { useCurrentUser } from '../api/hooks'
import { BottomMenu } from './BottomMenu'

/** Every signed-in screen: the page content, with the bottom menu above the bottom edge. */
export function AppShell() {
  const { i18n } = useTranslation()
  const { data: user } = useCurrentUser()
  // The interface follows the signed-in user's own language setting (R10).
  useEffect(() => {
    if (user && i18n.language !== user.ui_language) void i18n.changeLanguage(user.ui_language)
  }, [user, i18n])

  return (
    <div className="app-shell">
      <div className="app-shell-content">
        <Outlet />
      </div>
      <BottomMenu />
    </div>
  )
}
