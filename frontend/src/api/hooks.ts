import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { api } from './client'
import type { AddItemPayload, ItemPatch, LoginPayload, MePayload, ProductPatch, SignupPayload } from './types'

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

export function listQueryOptions(listId?: number) {
  return queryOptions({
    queryKey: ['list', 'items', listId ?? 'first'],
    queryFn: () => api.list(listId),
    refetchInterval: LIST_REFRESH_MS,
    refetchOnWindowFocus: true,
    staleTime: 0,
  })
}

export function useList(listId?: number) {
  return useQuery(listQueryOptions(listId))
}

/** The named lists, with their open-item counts (R17). Under ['list'], so item changes refresh it. */
export const listsQueryOptions = queryOptions({
  queryKey: ['list', 'lists'],
  queryFn: api.lists,
  refetchInterval: LIST_REFRESH_MS,
  refetchOnWindowFocus: true,
  staleTime: 0,
})

export function useLists() {
  return useQuery(listsQueryOptions)
}

export function useListMutations() {
  const qc = useQueryClient()
  const refresh = () => qc.invalidateQueries({ queryKey: ['list'] })
  return {
    create: useMutation({ mutationFn: (name: string) => api.createList(name), onSuccess: refresh }),
    update: useMutation({
      mutationFn: ({ id, ...payload }: { id: number; name?: string; archived?: boolean }) =>
        api.updateList(id, payload),
      onSuccess: refresh,
    }),
  }
}

export function useAddItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: AddItemPayload) => api.addItem(payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['list'] }),
  })
}

export function useUpdateItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...payload }: ItemPatch & { id: number }) => api.updateItem(id, payload),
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

/** Shopping view for one list and store: open and checked items. Same 5 s refresh as the list (R21). */
export function shoppingQueryOptions(listId?: number, storeId?: number) {
  return queryOptions({
    queryKey: ['list', 'shopping', listId ?? 'first', storeId ?? 'default'],
    queryFn: () => api.shoppingList(listId, storeId),
    refetchInterval: LIST_REFRESH_MS,
    refetchOnWindowFocus: true,
    staleTime: 0,
  })
}

export function currentTripQueryOptions(storeId?: number) {
  return queryOptions({
    queryKey: ['trips', 'current', storeId ?? 'default'],
    queryFn: () => api.currentTrip(storeId),
    refetchInterval: LIST_REFRESH_MS,
    refetchOnWindowFocus: true,
    staleTime: 0,
  })
}

export function useShoppingList(listId?: number, storeId?: number) {
  return useQuery(shoppingQueryOptions(listId, storeId))
}

export function useCurrentTrip(storeId?: number) {
  return useQuery(currentTripQueryOptions(storeId))
}

/** Any change to the list or the trip refreshes both views. */
function useRefreshShopping() {
  const qc = useQueryClient()
  return () => Promise.all([qc.invalidateQueries({ queryKey: ['list'] }), qc.invalidateQueries({ queryKey: ['trips'] })])
}

export function useCheckItem(storeId?: number) {
  const refresh = useRefreshShopping()
  return useMutation({
    mutationFn: (id: number) => api.checkItem(id, storeId),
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

export function useStartTrip(storeId?: number) {
  const refresh = useRefreshShopping()
  return useMutation({
    mutationFn: () => api.startTrip(storeId),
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

export function useStores() {
  return useQuery({ queryKey: ['stores'], queryFn: api.stores, staleTime: 60_000 })
}

export function useSections() {
  return useQuery({ queryKey: ['sections'], queryFn: api.sections, staleTime: 60_000 })
}

export function useRules() {
  return useQuery({ queryKey: ['section-rules'], queryFn: api.rules, staleTime: 60_000 })
}

export function useStoreSections(storeId: number | undefined) {
  return useQuery({
    queryKey: ['stores', storeId, 'sections'],
    queryFn: () => api.storeSections(storeId!),
    enabled: storeId !== undefined,
    staleTime: 0,
  })
}

/** Creating or changing stores changes what the shopping and order screens show. */
export function useStoreMutations() {
  const qc = useQueryClient()
  const refresh = () => qc.invalidateQueries({ queryKey: ['stores'] })
  return {
    createStore: useMutation({ mutationFn: (name: string) => api.createStore(name), onSuccess: refresh }),
    setDefault: useMutation({ mutationFn: (id: number) => api.setDefaultStore(id), onSuccess: refresh }),
    setOrder: useMutation({
      mutationFn: ({ id, sectionIds }: { id: number; sectionIds: number[] }) =>
        api.setStoreSections(id, sectionIds),
      onSuccess: (_data, vars) => qc.invalidateQueries({ queryKey: ['stores', vars.id, 'sections'] }),
    }),
  }
}

export function useRuleMutations() {
  const qc = useQueryClient()
  const refresh = () => qc.invalidateQueries({ queryKey: ['section-rules'] })
  return {
    create: useMutation({
      mutationFn: (payload: { pattern: string; section_id: number }) => api.createRule(payload),
      onSuccess: refresh,
    }),
    remove: useMutation({ mutationFn: (id: number) => api.deleteRule(id), onSuccess: refresh }),
  }
}

export function useProduct(id: number) {
  return useQuery({ queryKey: ['products', id], queryFn: () => api.product(id), staleTime: 0 })
}

export function useUpdateProduct(id: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: ProductPatch) => api.updateProduct(id, payload),
    onSuccess: (product) => {
      qc.setQueryData(['products', id], product)
      return Promise.all([
        qc.invalidateQueries({ queryKey: ['catalog'] }),
        qc.invalidateQueries({ queryKey: ['list'] }),
      ])
    },
  })
}

/** Drop product `id` from the catalog: hidden, off the open lists, history kept. */
export function useDeleteProduct(id: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api.deleteProduct(id),
    onSuccess: () => {
      qc.removeQueries({ queryKey: ['products', id] })
      void qc.invalidateQueries({ queryKey: ['catalog'] })
      void qc.invalidateQueries({ queryKey: ['list'] })
    },
  })
}

/** Fold product `id` into another one (the duplicate is deleted). */
export function useMergeProduct(id: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (intoId: number) => api.mergeProduct(id, intoId),
    onSuccess: (product) => {
      qc.removeQueries({ queryKey: ['products', id] })
      qc.setQueryData(['products', product.id], product)
      void qc.invalidateQueries({ queryKey: ['catalog'] })
      void qc.invalidateQueries({ queryKey: ['list'] })
    },
  })
}

/** Set or remove product `id`'s photo (R13b); the list rows carry it too, so they refresh. */
export function useProductPhoto(id: number) {
  const qc = useQueryClient()
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['products', id] })
    void qc.invalidateQueries({ queryKey: ['list'] })
  }
  return {
    set: useMutation({ mutationFn: (image: Blob) => api.setProductPhoto(id, image), onSuccess: refresh }),
    remove: useMutation({ mutationFn: () => api.removeProductPhoto(id), onSuccess: refresh }),
  }
}
