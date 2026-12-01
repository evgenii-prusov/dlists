import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

/** Main navigation (docs/ui.md "Shared components"): List, Shop, Trips, Settings. */
export function BottomMenu() {
  const { t } = useTranslation()
  const items = [
    { to: '/', label: t('menu.list') },
    { to: '/shop', label: t('menu.shop') },
    { to: '/trips', label: t('menu.trips') },
    { to: '/settings', label: t('menu.settings') },
  ] as const

  return (
    <nav aria-label={t('menu.menuLabel')} className="bottom-menu">
      {items.map((item) => (
        <Link
          key={item.to}
          to={item.to}
          className="bottom-menu-item"
          activeProps={{ className: 'bottom-menu-item is-active', 'aria-current': 'page' }}
          activeOptions={{ exact: true }}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  )
}
