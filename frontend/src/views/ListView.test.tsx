import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAppRouter } from '../router'
import type { ListItem, User } from '../api/types'
import { hasDraft } from '../appUpdate'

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

const catalog = [
  {
    id: 50,
    name_ru: 'Молоко',
    name_de: 'Milch',
    name_en: 'Milk',
    first_language: 'ru',
    section_id: 1,
    aliases: [],
    purchases_90d: 12,
    last_bought_at: null,
  },
  {
    id: 51,
    name_ru: 'Молочный шоколад',
    name_de: null,
    name_en: null,
    first_language: 'ru',
    section_id: 1,
    aliases: [],
    purchases_90d: 0,
    last_bought_at: null,
  },
]

/** A fake list API that keeps state across calls, including the 200-vs-201 merge rule. */
function fakeListApi(seed: ListItem[] = []) {
  const items = [...seed]
  let nextId = 100
  const posts: unknown[] = []
  ;(globalThis as unknown as { __posts: unknown[] }).__posts = posts
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    if (url.includes('/api/auth/me')) return json(user)
    if (url.endsWith('/api/catalog')) return json({ products: catalog })
    if (url.endsWith('/api/list') && method === 'GET') {
      // One group, enough for these tests: the grouping itself is tested on the server.
      const groups = items.length ? [{ section_id: 1, name: 'Другое', name_language: 'ru', items }] : []
      return json({ store_id: 1, groups })
    }
    if (url.endsWith('/api/list/items') && method === 'POST') {
      const body = JSON.parse(String(init?.body))
      posts.push(body)
      const fromCatalog = body.product_id ? catalog.find((p) => p.id === body.product_id) : undefined
      const name: string = fromCatalog ? (fromCatalog.name_ru ?? '') : body.text
      const existing = items.find((i) => i.name === name && i.status === 'open')
      if (existing) return json(existing, 200)
      const created: ListItem = {
        id: nextId++,
        product_id: fromCatalog ? fromCatalog.id : nextId,
        name,
        name_language: 'ru',
        name_is_fallback: false,
        quantity: body.quantity ?? null,
        unit: body.unit ?? null,
        note: null,
        url: body.url ?? null,
        status: 'open',
        added_by_id: 1,
        added_at: new Date().toISOString(),
        checked_at: null,
        photo_url: null,
      }
      items.push(created)
      return json(created, 201)
    }
    const patch = url.match(/\/api\/list\/items\/(\d+)$/)
    if (patch && method === 'PATCH') {
      const item = items.find((i) => i.id === Number(patch[1]))!
      Object.assign(item, JSON.parse(String(init?.body)))
      return json(item)
    }
    const productPatch = url.match(/\/api\/products\/(\d+)$/)
    if (productPatch && method === 'PATCH') {
      const productId = Number(productPatch[1])
      const body = JSON.parse(String(init?.body)) as Record<string, string | undefined>
      const nextName = body[`name_${user.item_language}`]
      if (nextName) {
        const collision = items.find((i) => i.product_id !== productId && i.name === nextName)
        if (collision) {
          return json({ detail: `«${nextName}» already belongs to another product. Merge the two instead.` }, 409)
        }
        for (const item of items) {
          if (item.product_id === productId) {
            item.name = nextName
            item.name_language = user.item_language
            item.name_is_fallback = false
          }
        }
      }
      return json({
        id: productId,
        names: { ru: body.name_ru ?? null, de: body.name_de ?? null, en: body.name_en ?? null },
        first_language: user.item_language,
        section_id: 1,
        photo_url: null,
        aliases: [],
        first_added_at: null,
        times_bought: 0,
        last_bought_at: null,
      })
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
  it('shows the empty state without a count or Go shopping', async () => {
    fakeListApi()
    renderList()
    expect(await screen.findByText(/^The list is empty\./)).toBeInTheDocument()
    expect(screen.queryByText('0 items')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Go shopping' })).not.toBeInTheDocument()
  })

  it('marks the add box as a draft while it holds text, so an app update never reloads over it', async () => {
    fakeListApi()
    renderList()
    const box = await screen.findByLabelText('Add an item')
    expect(hasDraft()).toBe(false)
    await userEvent.type(box, 'Мол')
    box.blur()
    expect(hasDraft()).toBe(true)
    await userEvent.clear(box)
    box.blur()
    expect(hasDraft()).toBe(false)
  })

  it('shows the item count and Go shopping once something is on the list', async () => {
    fakeListApi()
    renderList()
    await userEvent.type(await screen.findByLabelText('Add an item'), 'Молоко')
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(await screen.findByText('1 item')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go shopping' })).toBeInTheDocument()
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
        url: null,
        status: 'open',
        added_by_id: 1,
        added_at: new Date().toISOString(),
        checked_at: null,
        photo_url: null,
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
        url: null,
        status: 'open',
        added_by_id: 1,
        added_at: new Date().toISOString(),
        checked_at: null,
        photo_url: null,
      },
    ])
    renderList()
    await userEvent.click(await screen.findByRole('button', { name: 'Remove Мыло' }))
    await waitFor(() =>
      expect(screen.getByText(/^The list is empty\./)).toBeInTheDocument(),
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
        url: null,
        status: 'open',
        added_by_id: 1,
        added_at: new Date().toISOString(),
        checked_at: null,
        photo_url: null,
      },
    ])
    renderList()
    expect(await screen.findByText('DE')).toBeInTheDocument()
    expect(screen.getByText('2 шт')).toBeInTheDocument()
  })

  it('suggests catalog products as you type, with purchase tags', async () => {
    fakeListApi()
    renderList()
    await userEvent.type(await screen.findByLabelText('Add an item'), 'мол')
    const box = await screen.findByRole('listbox', { name: 'Suggestions' })
    const rows = within(box).getAllByRole('option')
    expect(rows.map((r) => r.textContent)).toEqual(['МолокоBought 12×', 'Молочный шоколадIn catalog'])
  })

  it('adds a suggested product by id, not as new text', async () => {
    fakeListApi()
    renderList()
    await userEvent.type(await screen.findByLabelText('Add an item'), 'молоко')
    await userEvent.click(within(await screen.findByRole('listbox', { name: 'Suggestions' })).getAllByRole('option')[0])
    expect(await screen.findByRole('status')).toHaveTextContent('Added Молоко')
    const posts = (globalThis as unknown as { __posts: unknown[] }).__posts
    expect(posts).toEqual([{ product_id: 50 }])
  })

  it('offers to add unknown text as a new product, and explains a wrong keyboard layout', async () => {
    fakeListApi()
    renderList()
    await userEvent.type(await screen.findByLabelText('Add an item'), 'vjkjrj')
    expect(await screen.findByText(/Showing results for “молоко”/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add “vjkjrj” as a new product' })).toBeInTheDocument()
  })

  it('does not add an empty item', async () => {
    fakeListApi()
    renderList()
    await screen.findByText(/^The list is empty\./)
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled()
  })
})

/** Two lists, each with its own items, as the server keeps them (R17). */
function fakeTwoLists() {
  const lists = [
    { id: 1, name: 'Продукты', store_id: null, open_items: 1 },
    { id: 2, name: 'Онлайн', store_id: null, open_items: 1 },
  ]
  const item = (id: number, name: string): ListItem => ({
    id,
    product_id: id,
    name,
    name_language: 'ru',
    name_is_fallback: false,
    quantity: null,
    unit: null,
    note: null,
    url: null,
    status: 'open',
    added_by_id: 1,
    added_at: new Date().toISOString(),
    checked_at: null,
    photo_url: null,
  })
  const items: Record<number, ListItem[]> = { 1: [item(1, 'Хлеб')], 2: [item(2, 'Батарейки')] }
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    if (url.includes('/api/auth/me')) return json(user)
    if (url.endsWith('/api/catalog')) return json({ products: [] })
    if (url.endsWith('/api/lists') && method === 'GET') return json(lists)
    if (url.endsWith('/api/lists') && method === 'POST') {
      const created = { id: 3, name: JSON.parse(String(init?.body)).name, store_id: null, open_items: 0 }
      lists.push(created)
      items[3] = []
      return json(created, 201)
    }
    const list = url.match(/\/api\/list(?:\?list_id=(\d+))?$/)
    if (list && method === 'GET') {
      const id = Number(list[1] ?? 1)
      const groups = items[id].length ? [{ section_id: 1, name: 'Другое', name_language: 'ru', items: items[id] }] : []
      return json({ list_id: id, store_id: 1, groups })
    }
    if (url.endsWith('/api/list/items') && method === 'POST') {
      const body = JSON.parse(String(init?.body))
      const created = item(50, body.text)
      items[body.list_id ?? 1].push(created)
      return json(created, 201)
    }
    const patch = url.match(/\/api\/list\/items\/(\d+)$/)
    if (patch && method === 'PATCH') {
      const itemId = Number(patch[1])
      const body = JSON.parse(String(init?.body))
      for (const [listKey, listItems] of Object.entries(items)) {
        const idx = listItems.findIndex((i) => i.id === itemId)
        if (idx === -1) continue
        const found = listItems[idx]
        Object.assign(found, body)
        if (body.list_id !== undefined && body.list_id !== Number(listKey)) {
          listItems.splice(idx, 1)
          items[body.list_id].push(found)
        }
        return json(found)
      }
    }
    return json({ detail: 'Not found' }, 404)
  })
}

describe('several lists', () => {
  afterEach(() => window.localStorage.clear())

  it('shows one list at a time and adds to the one shown', async () => {
    const api = fakeTwoLists()
    renderList()
    const picker = await screen.findByRole('group', { name: 'List' })
    expect(within(picker).getByRole('button', { name: 'Продукты' })).toHaveAttribute('aria-pressed', 'true')
    expect(await screen.findByText('Хлеб')).toBeInTheDocument()

    await userEvent.click(within(picker).getByRole('button', { name: 'Онлайн' }))
    expect(await screen.findByText('Батарейки')).toBeInTheDocument()
    expect(screen.queryByText('Хлеб')).not.toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Add an item'), 'Кабель')
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(await screen.findByText('Кабель')).toBeInTheDocument()
    expect(api).toHaveBeenCalledWith(
      '/api/list/items',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ text: 'Кабель', list_id: 2 }) }),
    )
  })

  it('remembers the list this phone showed last', async () => {
    fakeTwoLists()
    window.localStorage.setItem('dlists.listId', '2')
    renderList()
    expect(await screen.findByText('Батарейки')).toBeInTheDocument()
  })

  it('creates a list from the + List chip and switches to it', async () => {
    fakeTwoLists()
    renderList()
    await userEvent.click(await screen.findByRole('button', { name: '+ List' }))
    await userEvent.type(screen.getByLabelText('New list name'), 'Baumarkt{Enter}')
    const picker = screen.getByRole('group', { name: 'List' })
    await waitFor(() =>
      expect(within(picker).getByRole('button', { name: 'Baumarkt' })).toHaveAttribute('aria-pressed', 'true'),
    )
    expect(await screen.findByText(/^The list is empty\./)).toBeInTheDocument()
  })

  it('moves an item to another list from its inline editor', async () => {
    const api = fakeTwoLists()
    renderList()
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Хлеб' }))
    const editor = screen.getByRole('form', { name: 'Edit Хлеб' })
    await userEvent.selectOptions(within(editor).getByLabelText('List'), '2')
    await userEvent.click(within(editor).getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Moved Хлеб → Онлайн')
    expect(screen.queryByText('Хлеб')).not.toBeInTheDocument()
    expect(api).toHaveBeenCalledWith(
      '/api/list/items/1',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ quantity: null, unit: null, note: '', url: '', list_id: 2 }),
      }),
    )

    const picker = screen.getByRole('group', { name: 'List' })
    await userEvent.click(within(picker).getByRole('button', { name: 'Онлайн' }))
    expect(await screen.findByText('Хлеб')).toBeInTheDocument()
    expect(screen.getByText('Батарейки')).toBeInTheDocument()
  })
})

describe('links and notes (the Amazon list)', () => {
  const amazon = 'https://www.amazon.de/Anker-USB-C-Ladekabel/dp/B0EXAMPLE1'

  it('pastes a copied link without filling the name; she types it', async () => {
    const api = fakeListApi()
    Object.defineProperty(navigator, 'clipboard', {
      value: { readText: vi.fn().mockResolvedValue(amazon) },
      configurable: true,
    })
    renderList()
    await userEvent.click(await screen.findByRole('button', { name: 'Paste link' }))
    const box = screen.getByLabelText('Add an item')
    expect(box).toHaveValue('')
    expect(box).toHaveAttribute('placeholder', 'Name for this link')
    expect(screen.getByText('amazon.de')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled()
    await userEvent.type(box, 'Anker USB C Ladekabel')
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))

    expect(await screen.findByRole('link', { name: 'Open the link for Anker USB C Ladekabel' })).toHaveAttribute(
      'href',
      amazon,
    )
    expect(api).toHaveBeenCalledWith(
      '/api/list/items',
      expect.objectContaining({ body: JSON.stringify({ text: 'Anker USB C Ladekabel', list_id: undefined, url: amazon }) }),
    )
  })

  it('keeps a name typed first, then pastes the link onto it', async () => {
    const api = fakeListApi()
    Object.defineProperty(navigator, 'clipboard', {
      value: { readText: vi.fn().mockResolvedValue(amazon) },
      configurable: true,
    })
    renderList()
    await userEvent.type(await screen.findByLabelText('Add an item'), 'Кабель для телефона')
    // The suggestions are open now; the button above the box is still there.
    await userEvent.click(screen.getByRole('button', { name: 'Paste link' }))
    expect(screen.getByLabelText('Add an item')).toHaveValue('Кабель для телефона')
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(await screen.findByRole('link', { name: 'Open the link for Кабель для телефона' })).toHaveAttribute(
      'href',
      amazon,
    )
    expect(api).toHaveBeenCalledWith(
      '/api/list/items',
      expect.objectContaining({ body: JSON.stringify({ text: 'Кабель для телефона', list_id: undefined, url: amazon }) }),
    )
  })

  it('pasting a link into the box also leaves the name empty', async () => {
    fakeListApi()
    renderList()
    const box = await screen.findByLabelText('Add an item')
    await userEvent.click(box)
    await userEvent.paste('https://amzn.eu/d/aBc123X')
    expect(box).toHaveValue('')
    expect(box).toHaveAttribute('placeholder', 'Name for this link')
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled()
    await userEvent.type(box, 'Powerbank')
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(await screen.findByRole('link', { name: 'Open the link for Powerbank' })).toHaveAttribute(
      'href',
      'https://amzn.eu/d/aBc123X',
    )
  })

  it('edits the note and link of an item from its row', async () => {
    const api = fakeListApi([
      {
        id: 9,
        product_id: 9,
        name: 'Чехол',
        name_language: 'ru',
        name_is_fallback: false,
        quantity: null,
        unit: null,
        note: null,
        url: null,
        status: 'open',
        added_by_id: 1,
        added_at: new Date().toISOString(),
        checked_at: null,
        photo_url: null,
      },
    ])
    renderList()
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Чехол' }))
    await userEvent.type(screen.getByLabelText('Note'), 'black, size M')
    await userEvent.type(screen.getByLabelText('Link'), 'amazon.de/dp/B0X')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('black, size M')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Edit Чехол' }))
    // The product page (photo, names) is one tap away from the item (R13b).
    expect(screen.getByRole('link', { name: 'Product page: photo and names' })).toHaveAttribute('href', '/products/9')
    // Only one list exists here, so the list selector is hidden.
    expect(screen.queryByLabelText('List')).not.toBeInTheDocument()
    expect(api).toHaveBeenCalledWith(
      '/api/list/items/9',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ quantity: null, unit: null, note: 'black, size M', url: 'https://amazon.de/dp/B0X' }),
      }),
    )
  })
})

describe('inline rename', () => {
  it('renames an item inline and updates the row immediately on Save', async () => {
    const api = fakeListApi([
      {
        id: 10,
        product_id: 77,
        name: 'Молко',
        name_language: 'ru',
        name_is_fallback: false,
        quantity: null,
        unit: null,
        note: null,
        url: null,
        status: 'open',
        added_by_id: 1,
        added_at: new Date().toISOString(),
        checked_at: null,
        photo_url: null,
      },
    ])
    renderList()
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Молко' }))
    const editor = screen.getByRole('form', { name: 'Edit Молко' })
    const nameInput = within(editor).getByLabelText('Name')
    expect(nameInput).toHaveValue('Молко')
    await userEvent.clear(nameInput)
    await userEvent.type(nameInput, '  Молоко  ')
    await userEvent.click(within(editor).getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('Молоко')).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: /Edit/ })).not.toBeInTheDocument()
    expect(api).toHaveBeenCalledWith(
      '/api/products/77',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ name_ru: 'Молоко' }),
      }),
    )
    expect(api).not.toHaveBeenCalledWith('/api/list/items/10', expect.objectContaining({ method: 'PATCH' }))
  })

  it('sets only the viewer item language when renaming a fallback name, keeping other languages intact', async () => {
    const api = fakeListApi([
      {
        id: 11,
        product_id: 78,
        name: 'Milch',
        name_language: 'de',
        name_is_fallback: true,
        quantity: null,
        unit: null,
        note: null,
        url: null,
        status: 'open',
        added_by_id: 1,
        added_at: new Date().toISOString(),
        checked_at: null,
        photo_url: null,
      },
    ])
    renderList()
    expect(await screen.findByText('DE')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Edit Milch' }))
    const editor = screen.getByRole('form', { name: 'Edit Milch' })
    const nameInput = within(editor).getByLabelText('Name')
    await userEvent.clear(nameInput)
    await userEvent.type(nameInput, 'Молоко')
    await userEvent.click(within(editor).getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('Молоко')).toBeInTheDocument()
    expect(screen.queryByText('DE')).not.toBeInTheDocument()
    expect(api).toHaveBeenCalledWith(
      '/api/products/78',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ name_ru: 'Молоко' }),
      }),
    )
  })

  it('rejects an empty name inline without calling the API', async () => {
    const api = fakeListApi([
      {
        id: 12,
        product_id: 79,
        name: 'Сыр',
        name_language: 'ru',
        name_is_fallback: false,
        quantity: null,
        unit: null,
        note: null,
        url: null,
        status: 'open',
        added_by_id: 1,
        added_at: new Date().toISOString(),
        checked_at: null,
        photo_url: null,
      },
    ])
    renderList()
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Сыр' }))
    const editor = screen.getByRole('form', { name: 'Edit Сыр' })
    const nameInput = within(editor).getByLabelText('Name')
    await userEvent.clear(nameInput)
    await userEvent.type(nameInput, '   ')
    await userEvent.click(within(editor).getByRole('button', { name: 'Save' }))

    expect(within(editor).getByRole('alert')).toHaveTextContent('Name cannot be empty')
    expect(api).not.toHaveBeenCalledWith('/api/products/79', expect.objectContaining({ method: 'PATCH' }))
    expect(api).not.toHaveBeenCalledWith('/api/list/items/12', expect.objectContaining({ method: 'PATCH' }))
  })

  it('surfaces a 409 alias-collision error inline and keeps the editor open', async () => {
    const api = fakeListApi([
      {
        id: 13,
        product_id: 80,
        name: 'Хлеб',
        name_language: 'ru',
        name_is_fallback: false,
        quantity: null,
        unit: null,
        note: null,
        url: null,
        status: 'open',
        added_by_id: 1,
        added_at: new Date().toISOString(),
        checked_at: null,
        photo_url: null,
      },
      {
        id: 14,
        product_id: 81,
        name: 'Хлебушек',
        name_language: 'ru',
        name_is_fallback: false,
        quantity: null,
        unit: null,
        note: null,
        url: null,
        status: 'open',
        added_by_id: 1,
        added_at: new Date().toISOString(),
        checked_at: null,
        photo_url: null,
      },
    ])
    renderList()
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Хлебушек' }))
    const editor = screen.getByRole('form', { name: 'Edit Хлебушек' })
    const nameInput = within(editor).getByLabelText('Name')
    await userEvent.clear(nameInput)
    await userEvent.type(nameInput, 'Хлеб')
    await userEvent.click(within(editor).getByRole('button', { name: 'Save' }))

    expect(await within(editor).findByRole('alert')).toHaveTextContent(
      '«Хлеб» already belongs to another product. Merge the two instead.',
    )
    expect(within(editor).getByRole('link', { name: 'Product page: photo and names' })).toHaveAttribute(
      'href',
      '/products/81',
    )
    expect(api).not.toHaveBeenCalledWith('/api/list/items/14', expect.objectContaining({ method: 'PATCH' }))
  })
})
