import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAppRouter } from '../router'
import type { ListItem, ShoppingTrip, User } from '../api/types'

const user: User = { id: 1, email: 'me@example.com', household_id: 1, ui_language: 'en', item_language: 'ru' }

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function item(id: number, name: string, status = 'open'): ListItem {
  return {
    id,
    product_id: id,
    name,
    name_language: 'ru',
    name_is_fallback: false,
    quantity: null,
    unit: null,
    note: null,
    url: null,
    status,
    added_by_id: 1,
    added_at: new Date().toISOString(),
    checked_at: status === 'checked' ? new Date().toISOString() : null,
    photo_url: null,
  }
}

/** A fake shopping API: items keep their status, and one open trip at a time. */
function fakeShoppingApi(items: ListItem[]) {
  let trip: ShoppingTrip | null = null
  let tripId = 1
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    if (url.includes('/api/auth/me')) return json(user)
    if (url.includes('/api/list?include_checked=true')) {
      const shown = items.filter((i) => i.status === 'open' || i.status === 'checked')
      return json({ store_id: 1, groups: [{ section_id: 1, name: 'Другое', name_language: 'ru', items: shown }] })
    }
    if (url.endsWith('/api/trips/current')) return json({ trip })
    if (url.endsWith('/api/trips/start') && method === 'POST') {
      trip = trip ?? {
        id: tripId,
        store_id: 1,
        started_at: new Date().toISOString(),
        started_via: 'button',
        last_check_off_at: null,
        finished_at: null,
        closed_by: null,
      }
      return json(trip, 201)
    }
    const check = url.match(/\/api\/list\/items\/(\d+)\/(check|uncheck)$/)
    if (check && method === 'POST') {
      const found = items.find((i) => i.id === Number(check[1]))!
      found.status = check[2] === 'check' ? 'checked' : 'open'
      if (check[2] === 'check') {
        // The first check-off starts a trip, as the server does (R25).
        trip = trip ?? {
          id: tripId,
          store_id: 1,
          started_at: new Date().toISOString(),
          started_via: 'check_off',
          last_check_off_at: null,
          finished_at: null,
          closed_by: null,
        }
        trip = { ...trip, last_check_off_at: new Date().toISOString() }
      }
      return json(trip ?? found)
    }
    const finish = url.match(/\/api\/trips\/(\d+)\/finish$/)
    if (finish && method === 'POST') {
      const checked = items.filter((i) => i.status === 'checked')
      for (const i of checked) i.status = 'bought'
      trip = null
      return json({ kept: checked.length > 0 })
    }
    return json({ detail: 'Not found' }, 404)
  })
}

function renderShop() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createAppRouter(qc, createMemoryHistory({ initialEntries: ['/shop'] }))
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

afterEach(() => vi.restoreAllMocks())

describe('shopping view', () => {
  it('offers Start shopping when no trip is open, and says the first check-off starts one too', async () => {
    fakeShoppingApi([item(1, 'Хлеб'), item(2, 'Молоко')])
    renderShop()
    expect(await screen.findByRole('button', { name: 'Start shopping' })).toBeInTheDocument()
    expect(screen.getByText('No trip yet · sections are in walking order')).toBeInTheDocument()
    expect(screen.getByText('Optional: checking off the first item starts the trip too')).toBeInTheDocument()
  })

  it('checks an item off into the cart, with progress, and keeps it struck through', async () => {
    fakeShoppingApi([item(1, 'Хлеб'), item(2, 'Молоко')])
    renderShop()
    await userEvent.click(await screen.findByRole('button', { name: 'Check off Хлеб' }))

    const cart = await screen.findByRole('region', { name: 'In the cart' })
    expect(within(cart).getByText('Хлеб')).toHaveClass('line-through')
    expect(screen.getByText('1 of 2 in the cart')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Finish shopping' })).toBeInTheDocument()
  })

  it('finishes the trip and shows the saved summary, with what stays on the list', async () => {
    fakeShoppingApi([item(1, 'Хлеб'), item(2, 'Молоко')])
    renderShop()
    await userEvent.click(await screen.findByRole('button', { name: 'Check off Хлеб' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Finish shopping' }))

    expect(await screen.findByText('Trip saved')).toBeInTheDocument()
    expect(screen.getByText(/1 item bought/)).toBeInTheDocument()
    expect(screen.getByText('1 unchecked item stays on the list')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'See it in Trips' })).toHaveAttribute('href', '/trips')
  })

  it('shows a camera icon only on items with a photo, and opens the photo full screen', async () => {
    const butter = { ...item(1, 'Масло'), photo_url: '/api/photos/abc.jpg' }
    fakeShoppingApi([butter, item(2, 'Хлеб')])
    renderShop()
    await userEvent.click(await screen.findByRole('button', { name: 'Show photo of Масло' }))
    expect(screen.queryByRole('button', { name: 'Show photo of Хлеб' })).not.toBeInTheDocument()

    const viewer = screen.getByRole('dialog', { name: 'Photo of Масло' })
    expect(within(viewer).getByRole('img')).toHaveAttribute('src', '/api/photos/abc.jpg')
    // Looking at the photo does not check the item off.
    expect(screen.getByRole('button', { name: 'Check off Масло' })).toBeInTheDocument()
    await userEvent.click(within(viewer).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('puts a cart item back when tapped again', async () => {
    fakeShoppingApi([item(1, 'Хлеб')])
    renderShop()
    await userEvent.click(await screen.findByRole('button', { name: 'Check off Хлеб' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Put back Хлеб' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Check off Хлеб' })).toBeInTheDocument())
  })
})
