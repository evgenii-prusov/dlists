import type { CatalogProduct } from '../search'
import type {
  TripsResponse,
  AddItemPayload,
  Household,
  MePayload,
  ListItem,
  ListResponse,
  LoginPayload,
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
  list: () => request<ListResponse>('/api/list'),
  catalog: () => request<{ products: CatalogProduct[] }>('/api/catalog'),
  shoppingList: () => request<ListResponse>('/api/list?include_checked=true'),
  checkItem: (id: number) => request<ShoppingTrip>(`/api/list/items/${id}/check`, { method: 'POST' }),
  uncheckItem: (id: number) => request<ListItem>(`/api/list/items/${id}/uncheck`, { method: 'POST' }),
  currentTrip: () => request<{ trip: ShoppingTrip | null }>('/api/trips/current'),
  startTrip: () => request<ShoppingTrip>('/api/trips/start', { method: 'POST' }),
  updateMe: (payload: MePayload) =>
    request<User>('/api/me', { method: 'PATCH', body: JSON.stringify(payload) }),
  household: () => request<Household>('/api/household'),
  updateHousehold: (payload: { trip_idle_hours: 1 | 2 | 3 }) =>
    request<Household>('/api/household', { method: 'PATCH', body: JSON.stringify(payload) }),
  trips: () => request<TripsResponse>('/api/trips'),
  finishTrip: (id: number) => request<{ kept: boolean }>(`/api/trips/${id}/finish`, { method: 'POST' }),
  addItem: (payload: AddItemPayload) =>
    requestWithStatus<ListItem>('/api/list/items', { method: 'POST', body: JSON.stringify(payload) }),
  updateItem: (id: number, payload: { quantity?: number; unit?: string; note?: string }) =>
    request<ListItem>(`/api/list/items/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  removeItem: (id: number) => request<void>(`/api/list/items/${id}`, { method: 'DELETE' }),
}
