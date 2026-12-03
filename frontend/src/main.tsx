// Manrope for titles, Inter for everything else (docs/ui.md). Both cover
// Latin, German and Cyrillic; each face is unicode-ranged, so browsers fetch
// only the subsets a page actually shows.
import '@fontsource/manrope/700.css'
import '@fontsource/manrope/800.css'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import './index.css'
import './i18n'
import { queryClient, router } from './router'
import { watchForUpdates } from './appUpdate'

watchForUpdates()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
