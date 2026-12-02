import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAppRouter } from './router'
import type { User } from './api/types'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

/** A tiny fake of the auth API that keeps the session across calls. */
function mockApi(initialUser: User | null) {
  let user = initialUser
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (url.includes('/api/auth/me')) {
      return user ? json(user) : json({ detail: 'Unauthorized' }, 401)
    }
    if (url.endsWith('/api/lists')) return json([{ id: 1, name: 'Groceries', store_id: null, open_items: 0 }])
    if (url.includes('/api/list')) {
      return json({ list_id: 1, store_id: 1, groups: [] })
    }
    if (url.includes('/api/auth/logout')) {
      user = null
      return new Response(null, { status: 204 })
    }
    return json({ detail: 'Not found' }, 404)
  })
}

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createAppRouter(qc, createMemoryHistory({ initialEntries: [path] }))
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

const user: User = {
  id: 1,
  email: 'user@example.com',
  household_id: 1,
  ui_language: 'en',
  item_language: 'ru',
}

afterEach(() => vi.restoreAllMocks())

describe('route guard', () => {
  it('redirects an anonymous visitor from / to /welcome', async () => {
    mockApi(null)
    const router = renderAt('/')

    expect(await screen.findByLabelText('Invite code')).toBeInTheDocument()
    await waitFor(() => expect(router.state.location.pathname).toBe('/welcome'))
  })

  it('renders the list page for an authenticated user', async () => {
    mockApi(user)
    const router = renderAt('/')

    expect(
      await screen.findByRole('heading', { name: 'List' }),
    ).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/')
  })

  it('redirects an authenticated user away from /welcome', async () => {
    mockApi(user)
    const router = renderAt('/welcome')

    expect(
      await screen.findByRole('heading', { name: 'List' }),
    ).toBeInTheDocument()
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  })
})

describe('logout', () => {
  it('ends the session and returns to /welcome', async () => {
    const fetchMock = mockApi(user)
    const router = renderAt('/settings')

    await userEvent.click(await screen.findByRole('button', { name: 'Log out' }))

    expect(await screen.findByLabelText('Invite code')).toBeInTheDocument()
    await waitFor(() => expect(router.state.location.pathname).toBe('/welcome'))
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/logout',
      expect.objectContaining({ method: 'POST' }),
    )
  })
})

describe('app shell', () => {
  it('shows the bottom menu on every signed-in screen with the current page marked', async () => {
    mockApi(user)
    renderAt('/shop')
    const menu = await screen.findByRole('navigation', { name: 'Main menu' })
    expect(within(menu).getByRole('link', { name: 'List' })).toHaveAttribute('href', '/')
    expect(within(menu).getByRole('link', { name: 'Shop' })).toHaveAttribute('aria-current', 'page')
    expect(within(menu).getByRole('link', { name: 'Shop' })).toHaveAttribute('href', '/shop')
    expect(within(menu).getByRole('link', { name: 'Trips' })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('heading', { name: 'Shopping' })).toBeInTheDocument()
  })

  it('moves between screens from the menu', async () => {
    mockApi(user)
    const router = renderAt('/')
    const menu = await screen.findByRole('navigation', { name: 'Main menu' })
    await userEvent.click(within(menu).getByRole('link', { name: 'Settings' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/settings'))
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument()
  })

  it('still sends anonymous visitors away from every signed-in screen', async () => {
    mockApi(null)
    const router = renderAt('/trips')
    await waitFor(() => expect(router.state.location.pathname).toBe('/welcome'))
    expect(screen.queryByRole('navigation', { name: 'Main menu' })).not.toBeInTheDocument()
  })
})
