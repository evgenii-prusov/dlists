import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { api } from './client'
import type { AddItemPayload, LoginPayload, MePayload, SignupPayload } from './types'

/** Session query, shared by useCurrentUser and the router's auth guards. */
export const currentUserQueryOptions = queryOptions({
  queryKey: ['auth', 'me'],
  queryFn: api.authMe,
  retry: false,
  staleTime: Infinity,
})

export function useCurrentUser() {
  return useQuery(currentUserQueryOptions)
}

export function useSignup() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  return useMutation({
    mutationFn: (payload: SignupPayload) => api.signup(payload),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['auth', 'me'] })
      navigate({ to: '/' })
    },
  })
}

export function useLogin() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  return useMutation({
    mutationFn: (payload: LoginPayload) => api.login(payload),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['auth', 'me'] })
      navigate({ to: '/' })
    },
  })
}

export function useLogout() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  return useMutation({
    mutationFn: () => api.logout(),
    onSuccess: () => {
      qc.clear()
      navigate({ to: '/welcome' })
    },
  })
}

/**
 * The shared list refreshes every 5 s and on focus, so changes by the other
 * person show up without a reload (R21).
 */
export const LIST_REFRESH_MS = 5_000

export const listQueryOptions = queryOptions({
  queryKey: ['list'],
  queryFn: api.list,
  refetchInterval: LIST_REFRESH_MS,
  refetchOnWindowFocus: true,
  staleTime: 0,
})

export function useList() {
  return useQuery(listQueryOptions)
}

export function useAddItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: AddItemPayload) => api.addItem(payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['list'] }),
  })
}

export function useRemoveItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api.removeItem(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['list'] }),
  })
}

/** Shopping view: open and checked items. Same 5 s refresh as the list (R21). */
export const shoppingQueryOptions = queryOptions({
  queryKey: ['list', 'shopping'],
  queryFn: api.shoppingList,
  refetchInterval: LIST_REFRESH_MS,
  refetchOnWindowFocus: true,
  staleTime: 0,
})

export const currentTripQueryOptions = queryOptions({
  queryKey: ['trips', 'current'],
  queryFn: api.currentTrip,
  refetchInterval: LIST_REFRESH_MS,
  refetchOnWindowFocus: true,
  staleTime: 0,
})

export function useShoppingList() {
  return useQuery(shoppingQueryOptions)
}

export function useCurrentTrip() {
  return useQuery(currentTripQueryOptions)
}

/** Any change to the list or the trip refreshes both views. */
function useRefreshShopping() {
  const qc = useQueryClient()
  return () => Promise.all([qc.invalidateQueries({ queryKey: ['list'] }), qc.invalidateQueries({ queryKey: ['trips'] })])
}

export function useCheckItem() {
  const refresh = useRefreshShopping()
  return useMutation({
    mutationFn: (id: number) => api.checkItem(id),
    onSettled: refresh,
  })
}

export function useUncheckItem() {
  const refresh = useRefreshShopping()
  return useMutation({
    mutationFn: (id: number) => api.uncheckItem(id),
    onSettled: refresh,
  })
}

export function useStartTrip() {
  const refresh = useRefreshShopping()
  return useMutation({
    mutationFn: () => api.startTrip(),
    onSettled: refresh,
  })
}

export function useFinishTrip() {
  const refresh = useRefreshShopping()
  return useMutation({
    mutationFn: (id: number) => api.finishTrip(id),
    onSettled: refresh,
  })
}

export const householdQueryOptions = queryOptions({
  queryKey: ['household'],
  queryFn: api.household,
  staleTime: 60_000,
})

export function useHousehold() {
  return useQuery(householdQueryOptions)
}

export function useUpdateMe() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: MePayload) => api.updateMe(payload),
    onSuccess: (user) => {
      qc.setQueryData(['auth', 'me'], user)
    },
  })
}

export function useUpdateHousehold() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (trip_idle_hours: 1 | 2 | 3) => api.updateHousehold({ trip_idle_hours }),
    onSuccess: (household) => {
      qc.setQueryData(householdQueryOptions.queryKey, household)
    },
  })
}

export const tripsHistoryQueryOptions = queryOptions({
  queryKey: ['trips', 'history'],
  queryFn: api.trips,
  refetchOnWindowFocus: true,
  staleTime: 0,
})

export function useTripsHistory() {
  return useQuery(tripsHistoryQueryOptions)
}

/** The whole catalog, searched on the phone (R18). Refetched at most once a minute. */
export const catalogQueryOptions = queryOptions({
  queryKey: ['catalog'],
  queryFn: api.catalog,
  staleTime: 60_000,
})

export function useCatalog() {
  return useQuery(catalogQueryOptions)
}
