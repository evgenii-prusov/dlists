import { Outlet } from '@tanstack/react-router'
import { BottomMenu } from './BottomMenu'

/** Every signed-in screen: the page content, with the bottom menu above the bottom edge. */
export function AppShell() {
  return (
    <div className="app-shell">
      <div className="app-shell-content">
        <Outlet />
      </div>
      <BottomMenu />
    </div>
  )
}
