import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAppRouter } from '../router'
import type { ListItem, User } from '../api/types'

const user: User = {
  id: 1,
  email: 'me@example.com',
  household_id: 1,
  ui_language: 'en',
  item_language: 'ru',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/** A fake list API that keeps state across calls, including the 200-vs-201 merge rule. */
function fakeListApi(seed: ListItem[] = []) {
  const items = [...seed]
  let nextId = 100
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    if (url.includes('/api/auth/me')) return json(user)
    if (url.endsWith('/api/list') && method === 'GET') {
      // One group, enough for these tests: the grouping itself is tested on the server.
      const groups = items.length ? [{ section_id: 1, name: 'Другое', name_language: 'ru', items }] : []
      return json({ store_id: 1, groups })
    }
    if (url.endsWith('/api/list/items') && method === 'POST') {
      const body = JSON.parse(String(init?.body))
      const existing = items.find((i) => i.name === body.text && i.status === 'open')
      if (existing) return json(existing, 200)
      const created: ListItem = {
        id: nextId++,
        product_id: nextId,
        name: body.text,
        name_language: 'ru',
        name_is_fallback: false,
        quantity: body.quantity ?? null,
        unit: body.unit ?? null,
        note: null,
        status: 'open',
        added_by_id: 1,
        added_at: new Date().toISOString(),
        checked_at: null,
      }
      items.push(created)
      return json(created, 201)
    }
    const del = url.match(/\/api\/list\/items\/(\d+)$/)
    if (del && method === 'DELETE') {
      const index = items.findIndex((i) => i.id === Number(del[1]))
      items.splice(index, 1)
      return new Response(null, { status: 204 })
    }
    return json({ detail: 'Not found' }, 404)
  })
}

function renderList() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createAppRouter(qc, createMemoryHistory({ initialEntries: ['/'] }))
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

afterEach(() => vi.restoreAllMocks())

describe('list screen', () => {
  it('shows the empty state and the item count', async () => {
    fakeListApi()
    renderList()
    expect(await screen.findByText('The list is empty. Add what you need above.')).toBeInTheDocument()
    expect(screen.getByText('0 items')).toBeInTheDocument()
  })

  it('adds an item from the add box and confirms it with a toast', async () => {
    fakeListApi()
    renderList()
    await userEvent.type(await screen.findByLabelText('Add an item'), 'Молоко')
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Added Молоко')
    const section = screen.getByRole('region', { name: 'Другое' })
    expect(within(section).getByText('Молоко')).toBeInTheDocument()
    expect(screen.getByLabelText('Add an item')).toHaveValue('')
  })

  it('says so when the product is already on the list, instead of adding a second line', async () => {
    fakeListApi([
      {
        id: 1,
        product_id: 1,
        name: 'Хлеб',
        name_language: 'ru',
        name_is_fallback: false,
        quantity: null,
        unit: null,
        note: null,
        status: 'open',
        added_by_id: 1,
        added_at: new Date().toISOString(),
        checked_at: null,
      },
    ])
    renderList()
    await screen.findByText('Хлеб')
    await userEvent.type(screen.getByLabelText('Add an item'), 'Хлеб')
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Хлеб is already on the list')
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
  })

  it('removes an item by hand', async () => {
    fakeListApi([
      {
        id: 7,
        product_id: 7,
        name: 'Мыло',
        name_language: 'ru',
        name_is_fallback: false,
        quantity: null,
        unit: null,
        note: null,
        status: 'open',
        added_by_id: 1,
        added_at: new Date().toISOString(),
        checked_at: null,
      },
    ])
    renderList()
    await userEvent.click(await screen.findByRole('button', { name: 'Remove Мыло' }))
    await waitFor(() =>
      expect(screen.getByText('The list is empty. Add what you need above.')).toBeInTheDocument(),
    )
  })

  it('shows a fallback tag with the language the name comes from, and quantities in the item language', async () => {
    fakeListApi([
      {
        id: 2,
        product_id: 2,
        name: 'Milch',
        name_language: 'de',
        name_is_fallback: true,
        quantity: 2,
        unit: 'pcs',
        note: null,
        status: 'open',
        added_by_id: 1,
        added_at: new Date().toISOString(),
        checked_at: null,
      },
    ])
    renderList()
    expect(await screen.findByText('DE')).toBeInTheDocument()
    expect(screen.getByText('2 шт')).toBeInTheDocument()
  })

  it('does not add an empty item', async () => {
    fakeListApi()
    renderList()
    await screen.findByText('The list is empty. Add what you need above.')
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled()
  })
})
