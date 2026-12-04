import type { CatalogProduct } from '../search'
import type {
  ProductDetail,
  ProductPatch,
  SectionInfo,
  SectionRule,
  Store,
  TripsResponse,
  AddItemPayload,
  Household,
  MePayload,
  ItemPatch,
  ListItem,
  ListResponse,
  LoginPayload,
  ShoppingList,
  ShoppingTrip,
  SignupPayload,
  User,
} from './types'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...init?.headers,
    },
  })
  if (!res.ok) {
    let detail = res.statusText
    try {
      const body = await res.json()
      if (body?.detail) detail = body.detail
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, detail)
  }
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

/** Adds ?store_id= (or &store_id=) when a store is chosen; otherwise the default store is used. */
function withStore(path: string, storeId?: number): string {
  if (storeId === undefined) return path
  return `${path}${path.includes('?') ? '&' : '?'}store_id=${storeId}`
}

/** Adds ?list_id= when a list is chosen; otherwise the server uses the first list. */
function withList(path: string, listId?: number): string {
  if (listId === undefined) return path
  return `${path}${path.includes('?') ? '&' : '?'}list_id=${listId}`
}

/** Like request, but also reports whether the server created something (201) or merged (200). */
async function requestWithStatus<T>(url: string, init?: RequestInit): Promise<{ data: T; status: number }> {
  const res = await fetch(url, {
    ...init,
    headers: { 'content-type': 'application/json', ...init?.headers },
  })
  if (!res.ok) {
    let detail = res.statusText
    try {
      const body = await res.json()
      if (body?.detail) detail = body.detail
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, detail)
  }
  return { data: (await res.json()) as T, status: res.status }
}

export const api = {
  authMe: () => request<User>('/api/auth/me'),
  signup: (payload: SignupPayload) =>
    request<User>('/api/auth/signup', { method: 'POST', body: JSON.stringify(payload) }),
  login: (payload: LoginPayload) =>
    request<User>('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  logout: () => request<void>('/api/auth/logout', { method: 'POST' }),
  lists: () => request<ShoppingList[]>('/api/lists'),
  createList: (name: string) =>
    request<ShoppingList>('/api/lists', { method: 'POST', body: JSON.stringify({ name }) }),
  updateList: (id: number, payload: { name?: string; archived?: boolean }) =>
    request<ShoppingList>(`/api/lists/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  list: (listId?: number) => request<ListResponse>(withList('/api/list', listId)),
  catalog: () => request<{ products: CatalogProduct[] }>('/api/catalog'),
  shoppingList: (listId?: number, storeId?: number) =>
    request<ListResponse>(withStore(withList('/api/list?include_checked=true', listId), storeId)),
  checkItem: (id: number, storeId?: number) =>
    request<ShoppingTrip>(withStore(`/api/list/items/${id}/check`, storeId), { method: 'POST' }),
  uncheckItem: (id: number) => request<ListItem>(`/api/list/items/${id}/uncheck`, { method: 'POST' }),
  currentTrip: (storeId?: number) =>
    request<{ trip: ShoppingTrip | null }>(withStore('/api/trips/current', storeId)),
  startTrip: (storeId?: number) =>
    request<ShoppingTrip>(withStore('/api/trips/start', storeId), { method: 'POST' }),
  stores: () => request<Store[]>('/api/stores'),
  createStore: (name: string) =>
    request<Store>('/api/stores', { method: 'POST', body: JSON.stringify({ name }) }),
  setDefaultStore: (id: number) =>
    request<Store>(`/api/stores/${id}`, { method: 'PATCH', body: JSON.stringify({ is_default: true }) }),
  storeSections: (id: number) => request<number[]>(`/api/stores/${id}/sections`),
  setStoreSections: (id: number, sectionIds: number[]) =>
    request<number[]>(`/api/stores/${id}/sections`, {
      method: 'PUT',
      body: JSON.stringify({ section_ids: sectionIds }),
    }),
  sections: () => request<SectionInfo[]>('/api/sections'),
  product: (id: number) => request<ProductDetail>(`/api/products/${id}`),
  updateProduct: (id: number, payload: ProductPatch) =>
    request<ProductDetail>(`/api/products/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  mergeProduct: (id: number, intoId: number) =>
    request<ProductDetail>(`/api/products/${id}/merge`, { method: 'POST', body: JSON.stringify({ into_id: intoId }) }),
  /** The body is the image itself, already shrunk on the phone (src/photo.ts). */
  setProductPhoto: (id: number, image: Blob) =>
    request<{ photo_url: string }>(`/api/products/${id}/photo`, {
      method: 'PUT',
      body: image,
      headers: { 'content-type': image.type || 'image/jpeg' },
    }),
  removeProductPhoto: (id: number) => request<void>(`/api/products/${id}/photo`, { method: 'DELETE' }),
  deleteProduct: (id: number) => request<void>(`/api/products/${id}`, { method: 'DELETE' }),
  rules: () => request<SectionRule[]>('/api/section-rules'),
  createRule: (payload: { pattern: string; section_id: number }) =>
    request<SectionRule>('/api/section-rules', { method: 'POST', body: JSON.stringify(payload) }),
  deleteRule: (id: number) => request<void>(`/api/section-rules/${id}`, { method: 'DELETE' }),
  updateMe: (payload: MePayload) =>
    request<User>('/api/me', { method: 'PATCH', body: JSON.stringify(payload) }),
  household: () => request<Household>('/api/household'),
  updateHousehold: (payload: { trip_idle_hours: 1 | 2 | 3 }) =>
    request<Household>('/api/household', { method: 'PATCH', body: JSON.stringify(payload) }),
  trips: () => request<TripsResponse>('/api/trips'),
  finishTrip: (id: number) => request<{ kept: boolean }>(`/api/trips/${id}/finish`, { method: 'POST' }),
  addItem: (payload: AddItemPayload) =>
    requestWithStatus<ListItem>('/api/list/items', { method: 'POST', body: JSON.stringify(payload) }),
  updateItem: (id: number, payload: ItemPatch) =>
    request<ListItem>(`/api/list/items/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  removeItem: (id: number) => request<void>(`/api/list/items/${id}`, { method: 'DELETE' }),
}
