/**
 * A Home Screen app on iPhone has no reload button, and iOS resumes it from memory
 * instead of loading it again. So each time the app comes back to the foreground we
 * ask the server which bundle is current, and reload when a deploy has replaced ours.
 *
 * We never reload over unsaved input: the add box with text or a link, an open item
 * editor (both mark themselves with `data-draft`), or a focused field. The check runs
 * again the next time the app comes back.
 */

const ENTRY = /<script[^>]*\ssrc="(\/assets\/[^"]+\.js)"/

/** The entry bundle a page loads, e.g. "/assets/index-xD4OsyqN.js"; null in dev. */
export function entryScript(html: string): string | null {
  return ENTRY.exec(html)?.[1] ?? null
}

/** The bundle this page is running. */
function runningScript(): string | null {
  const src = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/"]')?.getAttribute('src')
  return src ?? null
}

/** True when the server now serves a different bundle than `current`. */
export async function newVersionDeployed(current: string | null, fetcher: typeof fetch = fetch): Promise<boolean> {
  if (!current) return false
  try {
    const response = await fetcher('/', { cache: 'no-store' })
    if (!response.ok) return false
    const latest = entryScript(await response.text())
    return latest !== null && latest !== current
  } catch {
    return false // offline or a flaky network: try again next time
  }
}

/** Something on screen would be lost by a reload. */
export function hasDraft(doc: Document = document): boolean {
  if (doc.querySelector('[data-draft]')) return true
  const active = doc.activeElement
  return active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || active instanceof HTMLSelectElement
}

const MIN_GAP_MS = 30_000

/** Check for a new deploy whenever the app returns to the foreground. */
export function watchForUpdates({
  reload = () => window.location.reload(),
  fetcher = fetch,
  current = runningScript(),
}: { reload?: () => void; fetcher?: typeof fetch; current?: string | null } = {}): () => void {
  let lastCheck = 0
  let checking = false

  async function check() {
    if (document.visibilityState !== 'visible' || checking) return
    const now = Date.now()
    if (now - lastCheck < MIN_GAP_MS) return
    lastCheck = now
    checking = true
    try {
      if ((await newVersionDeployed(current, fetcher)) && !hasDraft()) reload()
    } finally {
      checking = false
    }
  }

  const onVisible = () => void check()
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('pageshow', onVisible)
  window.addEventListener('focus', onVisible)
  return () => {
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('pageshow', onVisible)
    window.removeEventListener('focus', onVisible)
  }
}
