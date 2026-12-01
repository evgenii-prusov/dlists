import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { api } from './client'
import type { AddItemPayload, LoginPayload, SignupPayload } from './types'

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
