import { useState, type ChangeEvent, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useRouter } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../api/client'
import type { ItemLanguage, ProductPatch } from '../api/types'
import {
  useCatalog,
  useCurrentUser,
  useDeleteProduct,
  useMergeProduct,
  useProduct,
  useProductPhoto,
  useSections,
  useUpdateProduct,
} from '../api/hooks'
import { PhotoViewer } from '../components/Photo'
import { shrinkPhoto } from '../photo'

const LANGS: { code: ItemLanguage; label: string }[] = [
  { code: 'ru', label: 'Русский' },
  { code: 'de', label: 'Deutsch' },
  { code: 'en', label: 'English' },
]

/** Product page (ui.md "Product"; R12, R13, R16). Names, section, aliases and history. */
export function ProductView() {
  const { t, i18n } = useTranslation()
  const { productId } = useParams({
    from: '/authed/shell/products/$productId',
  })
  const id = Number(productId)
  const { data: user } = useCurrentUser()
  const product = useProduct(id)
  const sections = useSections()
  const update = useUpdateProduct(id)
  const merge = useMergeProduct(id)
  const remove = useDeleteProduct(id)
  const photo = useProductPhoto(id)
  const [viewing, setViewing] = useState(false)
  const catalog = useCatalog()
  const navigate = useNavigate()
  const router = useRouter()
  const [mergeInto, setMergeInto] = useState<number | null>(null)
  // Asked in the page, not with window.confirm: in-app browsers on iOS answer "cancel" silently.
  const [confirmMerge, setConfirmMerge] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [names, setNames] = useState<Record<ItemLanguage, string> | null>(null)
  const [section, setSection] = useState<number | null>(null)
  const [alias, setAlias] = useState('')
  const [error, setError] = useState<string | null>(null)

  if (!user) return null
  if (!product.data) return null
  const detail = product.data
  const current = names ?? {
    ru: detail.names.ru ?? '',
    de: detail.names.de ?? '',
    en: detail.names.en ?? '',
  }
  const dirty = names !== null || (section !== null && section !== detail.section_id)
  const language = user.item_language as ItemLanguage
  const fallback = detail.names[language] ?? detail.names[detail.first_language] ?? ''

  function run(action: () => Promise<unknown>) {
    setError(null)
    action().catch((err: unknown) => setError(err instanceof ApiError ? err.message : t('common.genericError')))
  }

  function saveNames() {
    const payload: ProductPatch = {}
    for (const { code } of LANGS) {
      const value = names?.[code]
      if (value !== undefined) payload[`name_${code}`] = value
    }
    if (section !== null && section !== detail.section_id) payload.section_id = section
    run(async () => {
      await update.mutateAsync(payload)
      setNames(null)
      setSection(null)
      // Saved: go back to where the product was opened from (the catalog by default).
      if (router.history.canGoBack()) router.history.back()
      else await navigate({ to: '/catalog' })
    })
  }

  function addAlias(event: FormEvent) {
    event.preventDefault()
    if (!alias.trim()) return
    run(async () => {
      await update.mutateAsync({ aliases_add: [alias.trim()] })
      setAlias('')
    })
  }

  const others = (catalog.data?.products ?? [])
    .filter((p) => p.id !== id)
    .map((p) => ({
      id: p.id,
      name:
        p[`name_${language}` as 'name_ru'] ??
        p[`name_${p.first_language}` as 'name_ru'] ??
        p.name_ru ??
        p.name_de ??
        p.name_en ??
        '',
    }))
    .sort((a, b) => a.name.localeCompare(b.name))

  const mergeTarget = others.find((p) => p.id === mergeInto) ?? null

  function mergeNow() {
    if (!mergeTarget) return
    run(async () => {
      const kept = await merge.mutateAsync(mergeTarget.id)
      setMergeInto(null)
      setConfirmMerge(false)
      await navigate({ to: '/products/$productId', params: { productId: String(kept.id) }, replace: true })
    })
  }

  function deleteNow() {
    run(async () => {
      await remove.mutateAsync()
      await navigate({ to: '/catalog', replace: true })
    })
  }

  function onPhotoPicked(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = '' // picking the same file again still fires a change
    if (!file) return
    run(async () => {
      // A picture the browser cannot draw (rare) goes up as it is; the server checks its type and size.
      const image = await shrinkPhoto(file).catch(() => file)
      await photo.set.mutateAsync(image)
    })
  }

  const addedIn = LANGS.find((l) => l.code === detail.first_language)?.label ?? detail.first_language

  return (
    <main className="page pt-10 pb-6">
      {/* Opened from a list item or the catalog: go back there. The Home Screen app has no back button. */}
      {router.history.canGoBack() ? (
        <button type="button" className="link-back" onClick={() => router.history.back()}>
          {t('product.backPrevious')}
        </button>
      ) : (
        <Link to="/catalog" className="link-back">
          {t('product.back')}
        </Link>
      )}
      <h1 className="screen-title mt-2 [overflow-wrap:anywhere]">{fallback}</h1>
      <p className="mt-1 text-sm text-muted">{t('product.addedIn', { language: addedIn })}</p>

      <h2 className="field-label mt-6">{t('photo.title')}</h2>
      {detail.photo_url ? (
        <button type="button" className="block w-full" aria-label={t('photo.show', { name: fallback })} onClick={() => setViewing(true)}>
          <img src={detail.photo_url} alt={t('photo.alt', { name: fallback })} className="photo-preview" />
        </button>
      ) : (
        <p className="mb-2 text-sm text-muted">{t('photo.intro')}</p>
      )}
      <div className="mt-3 flex gap-2">
        <label className={`btn btn-secondary flex-1 ${photo.set.isPending ? 'opacity-60' : ''}`}>
          {photo.set.isPending ? t('photo.uploading') : detail.photo_url ? t('photo.replace') : t('photo.add')}
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            disabled={photo.set.isPending}
            onChange={onPhotoPicked}
          />
        </label>
        {detail.photo_url ? (
          <button
            type="button"
            className="btn btn-secondary flex-1"
            disabled={photo.remove.isPending}
            onClick={() => run(() => photo.remove.mutateAsync())}
          >
            {t('photo.remove')}
          </button>
        ) : null}
      </div>
      {viewing && detail.photo_url ? (
        <PhotoViewer url={detail.photo_url} name={fallback} onClose={() => setViewing(false)} />
      ) : null}

      <h2 className="field-label mt-6">{t('product.names')}</h2>
      <div className="card space-y-3 px-4 py-4">
        {LANGS.map(({ code, label }) => {
          const missing = !current[code]
          return (
            <div key={code}>
              <label htmlFor={`name-${code}`} className="text-sm text-muted">
                {label}
                {' · '}
                {missing
                  ? t('product.missing')
                  : code === detail.first_language
                    ? t('product.addedHere')
                    : t('product.set')}
              </label>
              <input
                id={`name-${code}`}
                className="input mt-1 w-full"
                value={current[code]}
                placeholder={missing ? t('product.placeholder', { name: fallback }) : undefined}
                onChange={(e) => setNames({ ...current, [code]: e.target.value })}
              />
            </div>
          )
        })}
      </div>

      <h2 className="field-label mt-6">{t('product.section')}</h2>
      <select
        className="input w-full"
        aria-label={t('product.section')}
        value={section ?? detail.section_id ?? ''}
        onChange={(e) => setSection(Number(e.target.value))}
      >
        {(sections.data ?? []).map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>

      <h2 className="field-label mt-6">{t('product.aliases')}</h2>
      <div className="chips">
        {detail.aliases.map((text) => (
          <span key={text} className="chip chip-static">
            {text}
            <button
              type="button"
              className="chip-remove"
              aria-label={t('product.removeAlias', { name: text })}
              onClick={() => run(() => update.mutateAsync({ aliases_remove: [text] }))}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      <form onSubmit={addAlias} className="mt-3 flex gap-2">
        <label htmlFor="alias" className="sr-only">
          {t('product.newAlias')}
        </label>
        <input
          id="alias"
          className="input min-w-0 flex-1"
          value={alias}
          placeholder={t('product.aliasPlaceholder')}
          onChange={(e) => setAlias(e.target.value)}
        />
        <button type="submit" className="btn btn-secondary btn-inline" disabled={!alias.trim()}>
          {t('product.addAlias')}
        </button>
      </form>

      <h2 className="field-label mt-6">{t('product.history')}</h2>
      <ul className="card space-y-2 px-4 py-3 text-sm">
        <li>
          {t('product.firstAdded')}:{' '}
          {detail.first_added_at ? new Date(detail.first_added_at).toLocaleDateString(i18n.language) : '—'}
        </li>
        <li>{t('product.timesBought', { count: detail.times_bought })}</li>
        <li>
          {t('product.lastBought')}:{' '}
          {detail.last_bought_at ? new Date(detail.last_bought_at).toLocaleDateString(i18n.language) : '—'}
        </li>
      </ul>

      {others.length > 0 ? (
        <>
          <h2 className="field-label mt-6">{t('product.merge')}</h2>
          <p className="mb-2 text-sm text-muted">{t('product.mergeIntro')}</p>
          <div className="flex gap-2">
            <select
              className="input min-w-0 flex-1"
              aria-label={t('product.mergeInto')}
              value={mergeInto ?? ''}
              onChange={(e) => {
                setMergeInto(e.target.value ? Number(e.target.value) : null)
                setConfirmMerge(false)
              }}
            >
              <option value="">{t('product.mergeChoose')}</option>
              {others.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-secondary btn-inline"
              disabled={mergeTarget === null || confirmMerge}
              onClick={() => setConfirmMerge(true)}
            >
              {t('product.mergeButton')}
            </button>
          </div>
          {confirmMerge && mergeTarget ? (
            <div className="card mt-3 px-4 py-3" role="group" aria-label={t('product.mergeButton')}>
              <p className="text-sm">{t('product.mergeConfirm', { name: fallback, into: mergeTarget.name })}</p>
              <div className="mt-3 flex gap-2">
                <button type="button" className="btn btn-primary" disabled={merge.isPending} onClick={mergeNow}>
                  {t('product.mergeYes')}
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => setConfirmMerge(false)}>
                  {t('product.mergeCancel')}
                </button>
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      <h2 className="field-label mt-6">{t('product.delete')}</h2>
      <p className="mb-2 text-sm text-muted">{t('product.deleteIntro')}</p>
      {confirmDelete ? (
        <div className="card px-4 py-3" role="group" aria-label={t('product.delete')}>
          <p className="text-sm">{t('product.deleteConfirm', { name: fallback })}</p>
          <div className="mt-3 flex gap-2">
            <button type="button" className="btn btn-primary" disabled={remove.isPending} onClick={deleteNow}>
              {t('product.deleteYes')}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setConfirmDelete(false)}>
              {t('product.deleteCancel')}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn btn-secondary btn-inline" onClick={() => setConfirmDelete(true)}>
          {t('product.deleteButton')}
        </button>
      )}

      {error ? (
        <p role="alert" className="mt-3 text-warn-text">
          {error}
        </p>
      ) : null}

      <button
        type="button"
        className="btn btn-primary mt-6 w-full"
        disabled={!dirty || update.isPending}
        onClick={saveNames}
      >
        {t('product.save')}
      </button>
    </main>
  )
}
