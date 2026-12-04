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
  list_id?: number
  name: string
  name_language: ItemLanguage
  name_is_fallback: boolean
  quantity: number | null
  unit: Unit | null
  note: string | null
  url: string | null
  status: string
  added_by_id: number
  added_at: string
  checked_at: string | null
  /** The product's photo (R13b), served by the API; null when it has none. */
  photo_url: string | null
}

export interface ListGroup {
  section_id: number
  name: string
  name_language: ItemLanguage
  items: ListItem[]
}

/** A named list (R17): groceries, online… */
export interface ShoppingList {
  id: number
  name: string
  store_id: number | null
  open_items: number
}

export interface ListResponse {
  list_id: number
  store_id: number
  groups: ListGroup[]
}

export interface AddItemPayload {
  list_id?: number
  text?: string
  product_id?: number
  quantity?: number
  unit?: Unit
  note?: string
  url?: string
}

/** Only the fields sent change; null or '' clears one. */
export interface ItemPatch {
  quantity?: number | null
  unit?: Unit | null
  note?: string | null
  url?: string | null
  list_id?: number
}

export interface ShoppingTrip {
  id: number
  store_id: number
  started_at: string
  started_via: 'button' | 'check_off'
  last_check_off_at: string | null
  finished_at: string | null
  closed_by: 'user' | 'auto' | null
}

export interface Household {
  trip_idle_hours: 1 | 2 | 3
  members: { id: number; is_you: boolean }[]
}

export interface MePayload {
  ui_language?: ItemLanguage
  item_language?: ItemLanguage
}

export interface TripItem {
  name: string
  name_language: ItemLanguage
  quantity: number | null
  unit: Unit | null
  planned: boolean
  by: 'you' | 'partner'
}

export interface HistoryTrip {
  id: number
  store_name: string
  started_at: string
  finished_at: string
  closed_by: 'user' | 'auto' | null
  minutes: number
  shoppers: 'you' | 'partner' | 'both'
  items: TripItem[]
}

export interface TripsResponse {
  trips: HistoryTrip[]
  stats: { this_week: number; this_month: number; avg_minutes: number }
}

export interface Store {
  id: number
  name: string
  is_default: boolean
}

export interface SectionInfo {
  id: number
  name: string
  name_language: ItemLanguage
  names_ru: string | null
  names_de: string | null
  names_en: string | null
  is_other: boolean
}

export interface SectionRule {
  id: number
  pattern: string
  section_id: number
  priority: number
}

export interface ProductDetail {
  id: number
  names: { ru: string | null; de: string | null; en: string | null }
  first_language: ItemLanguage
  section_id: number | null
  photo_url: string | null
  aliases: string[]
  first_added_at: string | null
  times_bought: number
  last_bought_at: string | null
}

export interface ProductPatch {
  name_ru?: string
  name_de?: string
  name_en?: string
  section_id?: number
  aliases_add?: string[]
  aliases_remove?: string[]
}
