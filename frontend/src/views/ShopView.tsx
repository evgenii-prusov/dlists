import { useState, type FormEvent } from 'react'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../api/client'
import type { ItemLanguage, ListItem } from '../api/types'
import {
  useCheckItem,
  useCurrentUser,
  useCurrentTrip,
  useFinishTrip,
  useShoppingList,
  useStartTrip,
  useStoreMutations,
  useStores,
  useUncheckItem,
} from '../api/hooks'
import { formatQuantity } from '../units'
import { ListPicker } from '../components/ListPicker'
import { useCurrentList } from '../currentList'
import { ItemLink } from '../components/ItemExtras'
import { CameraIcon, PhotoViewer } from '../components/Photo'

/** Summary shown after a trip is saved (docs/ui.md "Shopping", step 5). */
interface Saved {
  bought: number
  staying: number
  startedAt: string
}

/** Shopping view (docs/ui.md "Shopping"; R23-R27). Items in the store's walking order. */
export function ShopView() {
  const { t, i18n } = useTranslation()
  const { data: user } = useCurrentUser()
  const stores = useStores()
  const { list } = useCurrentList()
  const [chosen, setChosen] = useState<number | undefined>(undefined)
  const [addingStore, setAddingStore] = useState(false)
  const [newStore, setNewStore] = useState('')
  const storeMutations = useStoreMutations()
  // The store being shopped: the one picked, else where this list was last shopped, else the default (R23).
  const storeId = chosen ?? list?.store_id ?? stores.data?.find((s) => s.is_default)?.id
  const storeName = stores.data?.find((s) => s.id === storeId)?.name ?? ''
  const shopping = useShoppingList(list?.id, storeId)
  const trip = useCurrentTrip(storeId)
  const check = useCheckItem(storeId)
  const uncheck = useUncheckItem()
  const start = useStartTrip(storeId)
  const finish = useFinishTrip()
  const [saved, setSaved] = useState<Saved | null>(null)
  const [error, setError] = useState<string | null>(null)
  // The item whose product photo is open full screen (R13b).
  const [viewing, setViewing] = useState<ListItem | null>(null)

  async function onAddStore(event: FormEvent) {
    event.preventDefault()
    const name = newStore.trim()
    if (!name) return
    try {
      const created = await storeMutations.createStore.mutateAsync(name)
      setChosen(created.id)
      setNewStore('')
      setAddingStore(false)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.genericError'))
    }
  }

  if (!user) return null
  const language = user.item_language as ItemLanguage
  const currentTrip = trip.data?.trip ?? null
  const groups = shopping.data?.groups ?? []

  const open: { section: string; sectionIndex: number; item: ListItem }[] = []
  const inCart: ListItem[] = []
  groups.forEach((group, index) => {
    for (const item of group.items) {
      if (item.status === 'checked') inCart.push(item)
      else open.push({ section: group.name, sectionIndex: index + 1, item })
    }
  })
  inCart.sort((a, b) => (b.checked_at ?? '').localeCompare(a.checked_at ?? ''))
  const total = open.length + inCart.length

  async function run(action: () => Promise<unknown>) {
    setError(null)
    try {
      await action()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.genericError'))
    }
  }

  async function onFinish() {
    if (!currentTrip) return
    const summary: Saved = {
      bought: inCart.length,
      staying: open.length,
      startedAt: currentTrip.started_at,
    }
    await run(async () => {
      const result = await finish.mutateAsync(currentTrip.id)
      // A trip with nothing checked is discarded: no summary card.
      if (result.kept) setSaved(summary)
    })
  }

  const time = (iso: string) =>
    new Date(iso).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' })

  return (
    <main className="page pt-10 pb-6">
      <h1 className="screen-title">{t('screens.shop')}</h1>
      <ListPicker
        onChange={() => {
          setChosen(undefined)
          setSaved(null)
        }}
      />

      <div role="group" aria-label={t('shop.store')} className="chips mt-4">
        {stores.data?.map((store) => (
          <button
            key={store.id}
            type="button"
            className="chip"
            aria-pressed={store.id === storeId}
            onClick={() => setChosen(store.id)}
          >
            {store.name}
          </button>
        ))}
        {addingStore ? (
          <form onSubmit={onAddStore} className="chip-form">
            <label htmlFor="new-store" className="sr-only">
              {t('shop.newStore')}
            </label>
            <input
              id="new-store"
              className="input"
              value={newStore}
              onChange={(e) => setNewStore(e.target.value)}
              placeholder={t('shop.newStorePlaceholder')}
              autoFocus
            />
          </form>
        ) : (
          <button type="button" className="chip chip-add" onClick={() => setAddingStore(true)}>
            {t('shop.addStore')}
          </button>
        )}
      </div>

      <section className="card mt-5 px-4 py-3" aria-live="polite">
        {currentTrip ? (
          <>
            <p className="font-semibold">{t('shop.tripStarted', { time: time(currentTrip.started_at) })}</p>
            <p className="mt-1 text-sm text-muted">
              {currentTrip.started_via === 'button' ? t('shop.startedByButton') : t('shop.startedByCheckOff')}
              {' · '}
              {t('shop.bothCheckOff')}
            </p>
          </>
        ) : (
          <p className="text-muted">{t('shop.noTrip')}</p>
        )}
        <p className="mt-2 text-sm text-muted">
          {t('shop.progress', { done: inCart.length, total, count: total })}
        </p>
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={inCart.length}>
          <div className="progress-fill" style={{ width: total ? `${(inCart.length / total) * 100}%` : '0%' }} />
        </div>
      </section>

      {saved ? (
        <section className="card mt-4 px-4 py-3" aria-label={t('shop.tripSaved')}>
          <p className="font-semibold">{t('shop.tripSaved')}</p>
          <p className="mt-1 text-sm text-muted">
            {t('shop.savedSummary', { time: time(saved.startedAt), count: saved.bought })}
          </p>
          {saved.staying > 0 ? (
            <p className="mt-1 text-sm text-muted">{t('shop.staysOnList', { count: saved.staying })}</p>
          ) : null}
          <Link to="/trips" className="btn btn-secondary mt-3 w-full">
            {t('shop.seeTrips')}
          </Link>
        </section>
      ) : null}

      {error ? (
        <p role="alert" className="mt-3 text-warn-text">
          {error}
        </p>
      ) : null}

      {open.length === 0 && inCart.length === 0 ? (
        <p className="mt-8 text-muted">{t('shop.empty')}</p>
      ) : null}

      {storeName ? <p className="mt-2 text-sm text-muted">{t('shop.shoppingAt', { store: storeName })}</p> : null}

      {groups.map((group, index) => {
        const rows = group.items.filter((item) => item.status !== 'checked')
        if (rows.length === 0) return null
        return (
          <section key={group.section_id} className="mt-6" aria-label={group.name}>
            <h2 className="field-label">{`${index + 1}. ${group.name}`}</h2>
            <ul className="card divide-y divide-line-soft">
              {rows.map((item) => (
                <li key={item.id} className="flex items-center pr-2">
                  <button
                    type="button"
                    className="check-row min-w-0 flex-1"
                    onClick={() => run(() => check.mutateAsync(item.id))}
                    disabled={check.isPending}
                    aria-label={t('shop.check', { name: item.name })}
                  >
                    <span className="check-circle" aria-hidden="true" />
                    <span className="min-w-0 flex-1 text-left">
                      <span className="block [overflow-wrap:anywhere]">{item.name}</span>
                      {item.quantity !== null || item.note ? (
                        <span className="block text-sm text-muted [overflow-wrap:anywhere]">
                          {[
                            item.note,
                            item.quantity !== null ? formatQuantity(item.quantity, item.unit, language) : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      ) : null}
                    </span>
                  </button>
                  {item.photo_url ? (
                    <button
                      type="button"
                      className="btn-icon is-accent"
                      aria-label={t('photo.show', { name: item.name })}
                      onClick={() => setViewing(item)}
                    >
                      <CameraIcon />
                    </button>
                  ) : null}
                  <ItemLink item={item} />
                </li>
              ))}
            </ul>
          </section>
        )
      })}

      {inCart.length > 0 ? (
        <section className="mt-6" aria-label={t('shop.inCart')}>
          <h2 className="field-label">{t('shop.inCart')}</h2>
          <ul className="card divide-y divide-line-soft">
            {inCart.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="check-row is-checked"
                  onClick={() => run(() => uncheck.mutateAsync(item.id))}
                  disabled={uncheck.isPending}
                  aria-label={t('shop.uncheck', { name: item.name })}
                  aria-pressed="true"
                >
                  <span className="check-circle is-checked" aria-hidden="true">✓</span>
                  <span className="min-w-0 flex-1 text-left">
                    <span className="block line-through text-checked-text [overflow-wrap:anywhere]">{item.name}</span>
                    {item.quantity !== null ? (
                      <span className="block text-sm text-muted">
                        {formatQuantity(item.quantity, item.unit, language)}
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="mt-8">
        {currentTrip ? (
          <>
            <button
              type="button"
              className="btn btn-finish w-full"
              disabled={finish.isPending}
              onClick={onFinish}
            >
              {t('shop.finishShopping')}
            </button>
            <p className="mt-2 text-center text-sm text-muted">{t('shop.finishHint', { hours: 2 })}</p>
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn btn-primary w-full"
              disabled={start.isPending}
              onClick={() => run(() => start.mutateAsync())}
            >
              {t('shop.startShopping')}
            </button>
            <p className="mt-2 text-center text-sm text-muted">{t('shop.startHint')}</p>
          </>
        )}
      </div>

      {viewing?.photo_url ? (
        <PhotoViewer url={viewing.photo_url} name={viewing.name} onClose={() => setViewing(null)} />
      ) : null}
    </main>
  )
}
