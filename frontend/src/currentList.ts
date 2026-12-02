import { useSyncExternalStore } from 'react'
import { useLists } from './api/hooks'

/**
 * Which list this phone shows (R17). Only the choice is kept on the device, never
 * the list itself, so it cannot drift from the server.
 */
const STORAGE_KEY = 'dlists.listId'
const listeners = new Set<() => void>()

function readChosen(): number | undefined {
  const raw = window.localStorage.getItem(STORAGE_KEY)
  return raw ? Number(raw) : undefined
}

export function chooseList(id: number) {
  window.localStorage.setItem(STORAGE_KEY, String(id))
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The list being shown: the one picked last on this phone if it still exists, else the first. */
export function useCurrentList() {
  const chosen = useSyncExternalStore(subscribe, readChosen)
  const lists = useLists()
  const current = lists.data?.find((l) => l.id === chosen) ?? lists.data?.[0]
  return { list: current, lists: lists.data ?? [] }
}
