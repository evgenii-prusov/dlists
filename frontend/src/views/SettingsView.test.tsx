import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAppRouter } from '../router'
import type { User } from '../api/types'

const user: User = { id: 1, email: 'me@example.com', household_id: 1, ui_language: 'en', item_language: 'ru' }

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function fakeApi() {
  const state = {
    me: { ...user },
    idle: 2 as 1 | 2 | 3,
    lists: [
      { id: 1, name: 'Groceries', store_id: null, open_items: 0 },
      { id: 2, name: 'Online', store_id: null, open_items: 3 },
    ],
  }
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    if (url.includes('/api/auth/me')) return json(state.me)
    if (url.endsWith('/api/household') && method === 'GET') {
      return json({ trip_idle_hours: state.idle, members: [{ id: 1, is_you: true }, { id: 2, is_you: false }] })
    }
    if (url.endsWith('/api/me') && method === 'PATCH') {
      state.me = { ...state.me, ...JSON.parse(String(init?.body)) }
      return json(state.me)
    }
    if (url.endsWith('/api/household') && method === 'PATCH') {
      state.idle = JSON.parse(String(init?.body)).trip_idle_hours
      return json({ trip_idle_hours: state.idle, members: [{ id: 1, is_you: true }, { id: 2, is_you: false }] })
    }
    if (url.endsWith('/api/lists')) return json(state.lists)
    const listPatch = url.match(/\/api\/lists\/(\d+)$/)
    if (listPatch && method === 'PATCH') {
      const body = JSON.parse(String(init?.body))
      const list = state.lists.find((l) => l.id === Number(listPatch[1]))!
      if (body.archived) state.lists = state.lists.filter((l) => l !== list)
      else Object.assign(list, body)
      return json(list)
    }
    if (url.includes('/api/list')) return json({ list_id: 1, store_id: 1, groups: [] })
    return json({ detail: 'Not found' }, 404)
  })
}

function renderSettings() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createAppRouter(qc, createMemoryHistory({ initialEntries: ['/settings'] }))
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

afterEach(() => vi.restoreAllMocks())

describe('settings', () => {
  it('chooses the interface and item languages separately', async () => {
    const api = fakeApi()
    renderSettings()
    const interfaceGroup = await screen.findByRole('group', { name: 'Interface' })
    const itemGroup = screen.getByRole('group', { name: 'Item names' })
    expect(within(interfaceGroup).getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true')

    await userEvent.click(within(interfaceGroup).getByRole('button', { name: 'Deutsch' }))
    expect(api).toHaveBeenCalledWith(
      '/api/me',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ ui_language: 'de' }) }),
    )

    await userEvent.click(within(itemGroup).getByRole('button', { name: 'English' }))
    expect(api).toHaveBeenCalledWith(
      '/api/me',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ item_language: 'en' }) }),
    )
  })

  it('sets how long a trip stays open without a check-off', async () => {
    const api = fakeApi()
    renderSettings()
    const group = await screen.findByRole('group', { name: 'Close a trip automatically after' })
    await waitFor(() => expect(within(group).getByRole('button', { name: '2 h' })).toHaveAttribute('aria-pressed', 'true'))
    await userEvent.click(within(group).getByRole('button', { name: '3 h' }))
    expect(api).toHaveBeenCalledWith(
      '/api/household',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ trip_idle_hours: 3 }) }),
    )
  })

  it('lists the household members and marks you', async () => {
    fakeApi()
    renderSettings()
    expect(await screen.findByText('You')).toBeInTheDocument()
    expect(screen.getByText('Partner')).toBeInTheDocument()
  })

  it('renames a list and archives only an empty one', async () => {
    const api = fakeApi()
    renderSettings()
    const name = await screen.findByLabelText('List name', { selector: '#list-1' })
    await userEvent.clear(name)
    await userEvent.type(name, 'Продукты{Enter}')
    expect(api).toHaveBeenCalledWith(
      '/api/lists/1',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ name: 'Продукты' }) }),
    )

    await userEvent.click(screen.getByRole('button', { name: 'Archive Online' }))
    expect(await screen.findByText('Empty the list first: 3 items are still on it')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Archive Продукты' }))
    expect(api).toHaveBeenCalledWith(
      '/api/lists/1',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ archived: true }) }),
    )
  })
})
