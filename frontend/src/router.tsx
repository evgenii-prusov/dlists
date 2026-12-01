import type { QueryClient } from '@tanstack/react-query'
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  redirect,
  type RouterHistory,
} from '@tanstack/react-router'
import { ListView } from './views/ListView'
import { SettingsView } from './views/SettingsView'
import { ShopView } from './views/ShopView'
import { StoreOrderView } from './views/StoreOrderView'
import { CatalogView } from './views/CatalogView'
import { ProductView } from './views/ProductView'
import { TripsView } from './views/TripsView'
import { WelcomeView } from './views/WelcomeView'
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

// Signed-in screens share the bottom menu.
const shellRoute = createRoute({
  getParentRoute: () => authedRoute,
  id: 'shell',
  component: AppShell,
})

const listRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/',
  component: ListView,
})

const shopRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/shop',
  component: ShopView,
})

const tripsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/trips',
  component: TripsView,
})

const settingsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/settings',
  component: SettingsView,
})

const storesRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/stores',
  component: StoreOrderView,
})

const catalogRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/catalog',
  component: CatalogView,
})

const productRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/products/$productId',
  component: ProductView,
})

const routeTree = rootRoute.addChildren([
  welcomeRoute,
  authedRoute.addChildren([shellRoute.addChildren([listRoute, shopRoute, tripsRoute, settingsRoute, storesRoute, catalogRoute, productRoute])]),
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
