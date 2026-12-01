import { describe, expect, it } from 'vitest'
import manifestText from '../../public/manifest.webmanifest?raw'
import indexHtml from '../../index.html?raw'

const manifest = JSON.parse(manifestText)
const publicPngs = Object.keys(import.meta.glob('/public/*.png'))

describe('home screen install', () => {
  it('is a standalone app that opens at the start page', () => {
    expect(manifest.display).toBe('standalone')
    expect(manifest.start_url).toBe('/')
    expect(manifest.scope).toBe('/')
    expect(manifest.name).toBe('dlists')
  })

  it('ships 192 and 512 px icons that exist in public/', () => {
    const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes)
    expect(sizes).toContain('192x192')
    expect(sizes).toContain('512x512')
    for (const icon of manifest.icons as { src: string }[]) {
      expect(publicPngs).toContain(`/public${icon.src}`)
    }
  })

  it('links the manifest and the iPhone icon from the page', () => {
    expect(indexHtml).toContain('rel="manifest" href="/manifest.webmanifest"')
    expect(indexHtml).toContain('rel="apple-touch-icon" href="/apple-touch-icon.png"')
    expect(indexHtml).toContain('apple-mobile-web-app-capable')
  })

  it('does not claim offline use: there is no service worker (ui.md, R22)', () => {
    expect(indexHtml).not.toContain('serviceWorker')
  })
})
