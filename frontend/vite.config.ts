import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Not Vite's default 5173: dtasks runs there. strictPort makes a clash
    // fail loudly instead of quietly moving to another port, which would
    // leave Playwright testing whatever else answers on this one.
    port: 5180,
    strictPort: true,
    proxy: {
      // Not 8010 (dtasks) or 8000 (other sibling projects).
      // Keep in sync with playwright.config.ts (and the Makefile, once it exists).
      '/api': 'http://localhost:8020',
    },
  },
})
