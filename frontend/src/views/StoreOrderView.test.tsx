import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAppRouter } from '../router'
import type { User } from '../api/types'

const user: User = { id: 1, email: 'me@example.com', household_id: 1, ui_language: 'en', item_language: 'ru' }

const sections = [
  { id: 1, name: 'Хлеб', name_language: 'ru', names_ru: 'Хлеб', names_de: 'Brot', names_en: 'Bread', is_other: false },
  { id: 2, name: 'Молочка', name_language: 'ru', names_ru: 'Молочка', names_de: null, names_en: null, is_other: false },
  { id: 3, name: 'Другое', name_language: 'ru', names_ru: 'Другое', names_de: null, names_en: null, is_other: true },
]

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function fakeApi() {
  let order = [1, 2, 3]
  const calls: { method: string; url: string; body?: unknown }[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ method, url, body })
    if (url.includes('/api/auth/me')) return json(user)
    if (url.endsWith('/api/stores') && method === 'GET') return json([{ id: 1, name: 'EDEKA', is_default: true }])
    if (url.endsWith('/api/sections')) return json(sections)
    if (url.endsWith('/api/section-rules') && method === 'GET') return json([])
    if (url.endsWith('/api/section-rules') && method === 'POST') return json({ id: 9, ...body, priority: 0 }, 201)
    if (url.endsWith('/api/stores/1/sections') && method === 'GET') return json(order)
    if (url.endsWith('/api/stores/1/sections') && method === 'PUT') {
      order = body.section_ids
      return json(order)
    }
    if (url.includes('/api/list')) return json({ store_id: 1, groups: [] })
    return json({ detail: 'Not found' }, 404)
  })
  return calls
}

function renderOrder() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createAppRouter(qc, createMemoryHistory({ initialEntries: ['/stores'] }))
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

afterEach(() => vi.restoreAllMocks())

describe('store order', () => {
  it('shows the default store and the sections in order, with Other last', async () => {
    fakeApi()
    renderOrder()
    const list = await screen.findByRole('list', { name: 'Section order' })
    await within(list).findByText('Хлеб')
    const rows = within(list).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('Хлеб')
    expect(rows[2]).toHaveTextContent('Другое')
    expect(screen.getByRole('button', { name: 'EDEKA · default' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('moves a section down and saves the whole order', async () => {
    const calls = fakeApi()
    renderOrder()
    await userEvent.click(await screen.findByRole('button', { name: 'Move Хлеб down' }))
    await waitFor(() =>
      expect(calls).toContainEqual(
        expect.objectContaining({ method: 'PUT', url: '/api/stores/1/sections', body: { section_ids: [2, 1, 3] } }),
      ),
    )
  })

  it('cannot move Other, and nothing can move past it', async () => {
    fakeApi()
    renderOrder()
    await screen.findByRole('button', { name: 'Move Другое up' })
    expect(screen.getByRole('button', { name: 'Move Другое up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Другое down' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Молочка down' })).toBeDisabled()
  })

  it('adds a keyword rule for a section', async () => {
    const calls = fakeApi()
    renderOrder()
    await userEvent.type(await screen.findByLabelText('Keyword (use * for the start of a word)'), 'молок*')
    await waitFor(() => expect(screen.getByLabelText('Section')).toHaveValue('1'))
    await userEvent.selectOptions(screen.getByLabelText('Section'), '2')
    await userEvent.click(screen.getByRole('button', { name: 'Add rule' }))
    await waitFor(() =>
      expect(calls).toContainEqual(
        expect.objectContaining({ method: 'POST', url: '/api/section-rules', body: { pattern: 'молок*', section_id: 2 } }),
      ),
    )
  })
})
