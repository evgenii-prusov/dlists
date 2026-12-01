export interface User {
  id: number
  email: string
  household_id: number
  ui_language: ItemLanguage
  item_language: ItemLanguage
}

export interface SignupPayload {
  email: string
  password: string
  invite_code: string
}

export interface LoginPayload {
  email: string
  password: string
}

export type Unit = 'pcs' | 'kg' | 'g' | 'l'
export type ItemLanguage = 'ru' | 'de' | 'en'

export interface ListItem {
  id: number
  product_id: number
  name: string
  name_language: ItemLanguage
  name_is_fallback: boolean
  quantity: number | null
  unit: Unit | null
  note: string | null
  status: string
  added_by_id: number
  added_at: string
}

export interface ListGroup {
  section_id: number
  name: string
  name_language: ItemLanguage
  items: ListItem[]
}

export interface ListResponse {
  store_id: number
  groups: ListGroup[]
}

export interface AddItemPayload {
  text?: string
  product_id?: number
  quantity?: number
  unit?: Unit
  note?: string
}
