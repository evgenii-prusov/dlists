import { afterEach, describe, expect, it, vi } from 'vitest'
import { entryScript, hasDraft, newVersionDeployed, watchForUpdates } from './appUpdate'

const page = (bundle: string) =>
  `<!doctype html><head><script type="module" crossorigin src="${bundle}"></script></head><body><div id="root"></div></body>`

const serving = (bundle: string) => vi.fn(async () => new Response(page(bundle), { status: 200 })) as unknown as typeof fetch

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('entryScript', () => {
  it('finds the bundle a built page loads', () => {
    expect(entryScript(page('/assets/index-xD4OsyqN.js'))).toBe('/assets/index-xD4OsyqN.js')
  })
  it('finds nothing in the dev page', () => {
    expect(entryScript('<script type="module" src="/src/main.tsx"></script>')).toBeNull()
  })
})

describe('newVersionDeployed', () => {
  it('is true when the server serves another bundle, asking past every cache', async () => {
    const fetcher = serving('/assets/index-new.js')
    expect(await newVersionDeployed('/assets/index-old.js', fetcher)).toBe(true)
    expect(fetcher).toHaveBeenCalledWith('/', { cache: 'no-store' })
  })
  it('is false for the same bundle', async () => {
    expect(await newVersionDeployed('/assets/index-old.js', serving('/assets/index-old.js'))).toBe(false)
  })
  it('is false offline or on a server error', async () => {
    const offline = vi.fn(async () => {
      throw new TypeError('Load failed')
    }) as unknown as typeof fetch
    const broken = vi.fn(async () => new Response('', { status: 502 })) as unknown as typeof fetch
    expect(await newVersionDeployed('/assets/index-old.js', offline)).toBe(false)
    expect(await newVersionDeployed('/assets/index-old.js', broken)).toBe(false)
  })
  it('never fires in dev, where no bundle is running', async () => {
    const fetcher = serving('/assets/index-new.js')
    expect(await newVersionDeployed(null, fetcher)).toBe(false)
    expect(fetcher).not.toHaveBeenCalled()
  })
})

describe('hasDraft', () => {
  it('sees a form marked as a draft and a focused field', () => {
    expect(hasDraft()).toBe(false)
    document.body.innerHTML = '<form data-draft=""><input id="x"></form>'
    expect(hasDraft()).toBe(true)
    document.body.innerHTML = '<input id="x">'
    document.getElementById('x')!.focus()
    expect(hasDraft()).toBe(true)
  })
})

describe('watchForUpdates', () => {
  function comeBack() {
    document.dispatchEvent(new Event('visibilitychange'))
  }

  it('reloads when the app comes back after a deploy', async () => {
    const reload = vi.fn()
    const stop = watchForUpdates({ reload, fetcher: serving('/assets/index-new.js'), current: '/assets/index-old.js' })
    comeBack()
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce())
    stop()
  })

  it('keeps the page while something is being typed', async () => {
    document.body.innerHTML = '<form data-draft=""><input></form>'
    const reload = vi.fn()
    const fetcher = serving('/assets/index-new.js')
    const stop = watchForUpdates({ reload, fetcher, current: '/assets/index-old.js' })
    comeBack()
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalled())
    await Promise.resolve()
    expect(reload).not.toHaveBeenCalled()
    stop()
  })

  it('does nothing when nothing was deployed', async () => {
    const reload = vi.fn()
    const fetcher = serving('/assets/index-old.js')
    const stop = watchForUpdates({ reload, fetcher, current: '/assets/index-old.js' })
    comeBack()
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalled())
    await Promise.resolve()
    expect(reload).not.toHaveBeenCalled()
    stop()
  })
})
