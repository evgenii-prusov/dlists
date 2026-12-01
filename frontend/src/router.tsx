import type { QueryClient } from '@tanstack/react-query'
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  redirect,
  type RouterHistory,
} from '@tanstack/react-router'
import { HelloView } from './views/HelloView'
import { WelcomeView } from './views/WelcomeView'
import { PlaceholderView } from './views/PlaceholderView'
import { AppShell } from './components/AppShell'
import { currentUserQueryOptions } from './api/hooks'
import { createQueryClient } from './queryClient'

interface RouterContext {
  queryClient: QueryClient
}

const rootRoute = createRootRouteWithContext<RouterContext>()({ component: Outlet })

const welcomeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/welcome',
  component: WelcomeView,
  beforeLoad: async ({ context }) => {
    const user = await context.queryClient
      .ensureQueryData(currentUserQueryOptions)
      .catch(() => null)
    if (user) throw redirect({ to: '/' })
  },
})

// Pathless layout route: every child requires a session.
const authedRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'authed',
  component: Outlet,
  beforeLoad: async ({ context }) => {
    try {
      await context.queryClient.ensureQueryData(currentUserQueryOptions)
    } catch {
      throw redirect({ to: '/welcome' })
    }
  },
})

// Signed-in screens share the bottom menu. '/' is still the hello page until the
// list screen (dlists-23l.8) replaces it.
const shellRoute = createRoute({
  getParentRoute: () => authedRoute,
  id: 'shell',
  component: AppShell,
})

const helloRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/',
  component: HelloView,
})

const shopRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/shop',
  component: () => <PlaceholderView titleKey="screens.shop" />,
})

const tripsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/trips',
  component: () => <PlaceholderView titleKey="screens.trips" />,
})

const settingsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/settings',
  component: () => <PlaceholderView titleKey="screens.settings" />,
})

const routeTree = rootRoute.addChildren([
  welcomeRoute,
  authedRoute.addChildren([shellRoute.addChildren([helloRoute, shopRoute, tripsRoute, settingsRoute])]),
])

export function createAppRouter(queryClient: QueryClient, history?: RouterHistory) {
  return createRouter({ routeTree, context: { queryClient }, history })
}

export const queryClient = createQueryClient({
  currentPath: () => router.state.location.pathname,
  redirectToWelcome: () => {
    // Drop any cached session so the /welcome guard doesn't bounce back to '/'.
    queryClient.removeQueries({ queryKey: ['auth'] })
    router.navigate({ to: '/welcome' })
  },
})

export const router = createAppRouter(queryClient)

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
