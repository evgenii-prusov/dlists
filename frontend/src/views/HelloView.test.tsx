import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { currentUserQueryOptions } from '../api/hooks'
import i18n from '../i18n'
import { HelloView } from './HelloView'

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
}))

function renderView() {
  const qc = new QueryClient()
  qc.setQueryData(currentUserQueryOptions.queryKey, {
    id: 1,
    email: 'anna@example.com',
    household_id: 1,
  })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  )
  render(<HelloView />, { wrapper })
}

afterEach(() => vi.restoreAllMocks())

describe('HelloView', () => {
  it('greets the user by email and offers a logout button', () => {
    renderView()

    expect(screen.getByRole('heading', { name: 'Hello, anna@example.com' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Log out' })).toBeEnabled()
  })

  it('follows the interface language', async () => {
    await i18n.changeLanguage('de')
    renderView()

    expect(screen.getByRole('heading', { name: 'Hallo, anna@example.com' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Abmelden' })).toBeInTheDocument()
  })
})
