import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAppRouter } from '../router'
import type { TripsResponse, User } from '../api/types'

const user: User = { id: 1, email: 'me@example.com', household_id: 1, ui_language: 'en', item_language: 'ru' }

const history: TripsResponse = {
  stats: { this_week: 2, this_month: 3, avg_minutes: 26 },
  trips: [
    {
      id: 1,
      store_name: 'EDEKA',
      started_at: '2026-11-28T10:42:00',
      finished_at: '2026-11-28T11:08:00',
      closed_by: 'user',
      minutes: 26,
      shoppers: 'both',
      items: [
        { name: 'Молоко', name_language: 'ru', quantity: 2, unit: 'l', planned: true, by: 'you' },
        { name: 'Хлеб', name_language: 'ru', quantity: null, unit: null, planned: true, by: 'partner' },
      ],
    },
    {
      id: 2,
      store_name: 'EDEKA',
      started_at: '2026-11-21T18:00:00',
      finished_at: '2026-11-21T18:20:00',
      closed_by: 'auto',
      minutes: 20,
      shoppers: 'you',
      items: [{ name: 'Яблоки', name_language: 'ru', quantity: 1, unit: 'kg', planned: true, by: 'you' }],
    },
  ],
}

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
}

function renderTrips() {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (url.includes('/api/auth/me')) return json(user)
    if (url.endsWith('/api/trips')) return json(history)
    if (url.includes('/api/list')) return json({ store_id: 1, groups: [] })
    if (url.includes('/api/trips/current')) return json({ trip: null })
    return json({ detail: 'Not found' })
  })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createAppRouter(qc, createMemoryHistory({ initialEntries: ['/trips'] }))
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

afterEach(() => vi.restoreAllMocks())

describe('trips page', () => {
  it('shows the stats and one card per trip', async () => {
    renderTrips()
    expect(await screen.findByRole('button', { name: /EDEKA · 2 items/ })).toBeInTheDocument()
    expect(screen.getByText('This week').previousElementSibling).toHaveTextContent('2')
    expect(screen.getByText('Avg minutes').previousElementSibling).toHaveTextContent('26')
    expect(screen.getByText(/Both of you/)).toBeInTheDocument()
  })

  it('expands one trip at a time to show its items, and says how it closed', async () => {
    renderTrips()
    const first = await screen.findByRole('button', { name: /EDEKA · 2 items/ })
    await userEvent.click(first)
    const panel = first.closest('section') as HTMLElement
    expect(within(panel).getByText('Молоко')).toBeInTheDocument()
    expect(within(panel).getByText('2 л')).toBeInTheDocument()
    expect(within(panel).getByText('Finished by hand')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /EDEKA · 1 item/ }))
    expect(screen.getByText('Closed automatically')).toBeInTheDocument()
    expect(screen.queryByText('Молоко')).not.toBeInTheDocument()
  })
})
