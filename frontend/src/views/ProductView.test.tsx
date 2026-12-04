import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAppRouter } from '../router'
import type { ProductDetail, User } from '../api/types'

// jsdom cannot decode or draw images; the shrink step is tested on its own (src/photo.test.ts).
vi.mock('../photo', () => ({ shrinkPhoto: async () => new Blob(['small'], { type: 'image/jpeg' }) }))

const user: User = { id: 1, email: 'me@example.com', household_id: 1, ui_language: 'en', item_language: 'ru' }

const products = [
  { id: 7, name_ru: 'Молоко', name_de: null, name_en: null, first_language: 'ru', section_id: 1, aliases: [], purchases_90d: 0, last_bought_at: null },
  { id: 8, name_ru: 'Хлеб', name_de: 'Brot', name_en: 'Bread', first_language: 'ru', section_id: 1, aliases: [], purchases_90d: 0, last_bought_at: null },
]

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function fakeApi(path: string) {
  const detail: ProductDetail = {
    id: 7,
    names: { ru: 'Молоко', de: null, en: null },
    first_language: 'ru',
    section_id: 1,
    aliases: ['H-MILCH'],
    first_added_at: '2026-11-01T10:00:00',
    times_bought: 3,
    last_bought_at: '2026-11-28T10:00:00',
    photo_url: null,
  }
  const patches: unknown[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    if (url.includes('/api/auth/me')) return json(user)
    if (url.endsWith('/api/catalog')) return json({ products })
    if (url.endsWith('/api/sections')) return json([{ id: 1, name: 'Молочка', name_language: 'ru', names_ru: 'Молочка', names_de: null, names_en: null, is_other: false }])
    if (url.endsWith('/api/products/7') && method === 'GET') return json(detail)
    if (url.endsWith('/api/products/7') && method === 'PATCH') {
      const body = JSON.parse(String(init?.body))
      patches.push(body)
      return json({ ...detail, names: { ...detail.names, ...(body.name_de ? { de: body.name_de } : {}) } })
    }
    if (url.endsWith('/api/products/7/photo') && method === 'PUT') {
      patches.push({ photo: new Headers(init?.headers).get('content-type'), body: init?.body })
      detail.photo_url = '/api/photos/abc.jpg'
      return json({ photo_url: detail.photo_url })
    }
    if (url.endsWith('/api/products/7/photo') && method === 'DELETE') {
      patches.push('DELETE photo')
      detail.photo_url = null
      return new Response(null, { status: 204 })
    }
    if (url.endsWith('/api/products/7') && method === 'DELETE') {
      patches.push('DELETE')
      return new Response(null, { status: 204 })
    }
    if (url.includes('/api/list')) return json({ store_id: 1, groups: [] })
    return json({ detail: 'Not found' }, 404)
  })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createAppRouter(qc, createMemoryHistory({ initialEntries: [path] }))
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return patches
}

afterEach(() => vi.restoreAllMocks())

describe('catalog', () => {
  it('shows a Missing names filter with its count, and lists the products', async () => {
    fakeApi('/catalog')
    expect(await screen.findByRole('button', { name: 'Missing translations · 1' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Missing translations · 1' }))
    expect(screen.getByText('Молоко')).toBeInTheDocument()
    expect(screen.queryByText('Хлеб')).not.toBeInTheDocument()
  })
})

describe('product page', () => {
  it('shows the names, the missing one with its fallback, and the history', async () => {
    fakeApi('/products/7')
    expect(await screen.findByRole('heading', { name: 'Молоко' })).toBeInTheDocument()
    expect(screen.getByLabelText(/Deutsch · Missing/)).toHaveAttribute('placeholder', 'Missing · shown as “Молоко”')
    expect(screen.getByText('Bought 3 times')).toBeInTheDocument()
  })

  it('saves a new name in one language', async () => {
    const patches = fakeApi('/products/7')
    await screen.findByRole('heading', { name: 'Молоко' })
    const save = screen.getByRole('button', { name: 'Save names' })
    expect(save).toBeDisabled()
    await userEvent.type(screen.getByLabelText(/Deutsch/), 'Milch')
    await userEvent.click(save)
    await waitFor(() => expect(patches).toEqual([{ name_ru: 'Молоко', name_de: 'Milch', name_en: '' }]))
    // After saving, the catalog is shown again.
    expect(await screen.findByRole('heading', { name: 'Catalog' })).toBeInTheDocument()
  })

  it('adds and removes other names', async () => {
    const patches = fakeApi('/products/7')
    await screen.findByRole('heading', { name: 'Молоко' })
    expect(screen.getByRole('button', { name: 'Remove H-MILCH' })).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('New name'), 'Vollmilch')
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(patches).toContainEqual({ aliases_add: ['Vollmilch'] }))
    await userEvent.click(screen.getByRole('button', { name: 'Remove H-MILCH' }))
    await waitFor(() => expect(patches).toContainEqual({ aliases_remove: ['H-MILCH'] }))
  })
  it('adds a photo, shrunk on the phone, then shows it and offers to replace or remove it', async () => {
    const calls = fakeApi('/products/7')
    await screen.findByRole('heading', { name: 'Молоко' })
    const input = screen.getByLabelText('Take or choose a photo')
    await userEvent.upload(input, new File(['a big camera picture'], 'IMG_0001.HEIC', { type: 'image/heic' }))

    await waitFor(() => expect(calls).toHaveLength(1))
    const sent = calls[0] as { photo: string; body: Blob }
    expect(sent.photo).toBe('image/jpeg')
    expect(await sent.body.text()).toBe('small')
    expect(await screen.findByRole('img', { name: 'Photo of Молоко' })).toHaveAttribute('src', '/api/photos/abc.jpg')

    await userEvent.click(screen.getByRole('button', { name: 'Remove photo' }))
    await waitFor(() => expect(calls).toContain('DELETE photo'))
    expect(await screen.findByLabelText('Take or choose a photo')).toBeInTheDocument()
  })

  it('deletes the product after asking, then shows the catalog', async () => {
    const calls = fakeApi('/products/7')
    await screen.findByRole('heading', { name: 'Молоко' })
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(screen.getByText('Delete «Молоко»?')).toBeInTheDocument()
    expect(calls).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: 'Yes, delete' }))
    await waitFor(() => expect(calls).toEqual(['DELETE']))
    expect(await screen.findByRole('heading', { name: 'Catalog' })).toBeInTheDocument()
  })
})
