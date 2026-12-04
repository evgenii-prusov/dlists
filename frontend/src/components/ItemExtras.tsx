import { useState, type FormEvent } from 'react'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../api/client'
import { useUpdateItem, useUpdateProduct } from '../api/hooks'
import type { ItemLanguage, ListItem, ProductPatch, ShoppingList, Unit } from '../api/types'
import { unitLabel } from '../units'
import { CameraIcon } from './Photo'

const UNITS: Unit[] = ['pcs', 'kg', 'g', 'l']

/** "amazon.de/dp/…" typed by hand means https://amazon.de/dp/… */
function withScheme(url: string): string {
  return url && !/^[a-z][a-z0-9+.-]*:/i.test(url) ? `https://${url}` : url
}

/** Lucide "link", 1.8 px stroke: the paste-a-link action in the add box and its hint. */
export function LinkIcon({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="inline-block align-[-0.15em]"
    >
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  )
}

/** Lucide "trash-2", 1.8 px stroke: remove an item. Not ×, which reads as "close" next to an open editor. */
export function TrashIcon({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 6h18" />
      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </svg>
  )
}

/** A link icon (Lucide "external-link", 1.8 px stroke) that opens the item's page in a new tab. */
export function ItemLink({ item }: { item: ListItem }) {
  const { t } = useTranslation()
  if (!item.url) return null
  return (
    <a
      href={item.url}
      target="_blank"
      rel="noopener noreferrer"
      className="btn-icon is-accent"
      aria-label={t('item.openLink', { name: item.name })}
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M15 3h6v6" />
        <path d="M10 14 21 3" />
        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      </svg>
    </a>
  )
}

/** Edit an item's name, quantity, note, link and list (docs/ui.md "List", item editor). */
export function ItemEditor({
  item,
  language,
  listId,
  lists = [],
  onDone,
}: {
  item: ListItem
  language: ItemLanguage
  listId?: number
  lists?: ShoppingList[]
  onDone: (movedTo?: ShoppingList, name?: string) => void
}) {
  const { t } = useTranslation()
  const update = useUpdateItem()
  const updateProduct = useUpdateProduct(item.product_id)
  const [name, setName] = useState(item.name)
  const [quantity, setQuantity] = useState(item.quantity === null ? '' : String(item.quantity))
  const [unit, setUnit] = useState<Unit>(item.unit ?? 'pcs')
  const [note, setNote] = useState(item.note ?? '')
  const [url, setUrl] = useState(item.url ?? '')
  const [targetListId, setTargetListId] = useState<number | undefined>(listId)
  const [error, setError] = useState<string | null>(null)

  async function onSave(event: FormEvent) {
    event.preventDefault()
    setError(null)
    const trimmedName = name.trim()
    if (!trimmedName) {
      setError(t('item.emptyName'))
      return
    }
    const amount = quantity.trim() ? Number(quantity.replace(',', '.')) : null
    if (amount !== null && !(amount > 0)) {
      setError(t('item.badQuantity'))
      return
    }
    const effectiveUnit = amount === null ? null : unit
    const trimmedNote = note.trim()
    const trimmedUrl = withScheme(url.trim())
    const moved = targetListId !== undefined && targetListId !== listId
    const renamed = trimmedName !== item.name.trim()
    const itemChanged =
      moved ||
      amount !== item.quantity ||
      effectiveUnit !== item.unit ||
      trimmedNote !== (item.note ?? '') ||
      trimmedUrl !== (item.url ?? '')
    try {
      if (renamed) {
        const namePatch: ProductPatch = {}
        namePatch[`name_${language}`] = trimmedName
        await updateProduct.mutateAsync(namePatch)
      }
      if (itemChanged) {
        await update.mutateAsync({
          id: item.id,
          quantity: amount,
          unit: effectiveUnit,
          note: trimmedNote,
          url: trimmedUrl,
          ...(moved ? { list_id: targetListId } : {}),
        })
      }
      onDone(moved ? lists.find((l) => l.id === targetListId) : undefined, trimmedName)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.genericError'))
    }
  }

  const saving = update.isPending || updateProduct.isPending
  const id = (field: string) => `item-${item.id}-${field}`
  return (
    <form
      onSubmit={onSave}
      className="space-y-3 px-4 pt-1 pb-4"
      aria-label={t('item.edit', { name: item.name })}
      data-draft=""
    >
      <div>
        <label htmlFor={id('name')} className="text-sm text-muted">
          {t('item.name')}
        </label>
        <input
          id={id('name')}
          className="input w-full"
          maxLength={200}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="flex gap-2">
        <div className="min-w-0 flex-1">
          <label htmlFor={id('quantity')} className="text-sm text-muted">
            {t('item.quantity')}
          </label>
          <input
            id={id('quantity')}
            className="input w-full"
            inputMode="decimal"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        </div>
        <div className="w-28">
          <label htmlFor={id('unit')} className="text-sm text-muted">
            {t('item.unit')}
          </label>
          <select id={id('unit')} className="input w-full" value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {unitLabel(u, language)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor={id('note')} className="text-sm text-muted">
          {t('item.note')}
        </label>
        <input
          id={id('note')}
          className="input w-full"
          maxLength={200}
          placeholder={t('item.notePlaceholder')}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      <div>
        <label htmlFor={id('url')} className="text-sm text-muted">
          {t('item.link')}
        </label>
        <input
          id={id('url')}
          className="input w-full"
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
          placeholder="https://…"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
      </div>
      {lists.length > 1 && targetListId !== undefined ? (
        <div>
          <label htmlFor={id('list')} className="text-sm text-muted">
            {t('item.list')}
          </label>
          <select
            id={id('list')}
            className="input w-full"
            value={targetListId}
            onChange={(e) => setTargetListId(Number(e.target.value))}
          >
            {lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {/* The product page is where the photo and the names live; standing at the shelf, it is one tap away (R13b). */}
      <Link
        to="/products/$productId"
        params={{ productId: String(item.product_id) }}
        className="link inline-flex min-h-11 items-center gap-2 text-sm"
      >
        <CameraIcon size={18} />
        {t('item.productPage')}
      </Link>
      {error ? (
        <p role="alert" className="text-sm text-warn-text">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary flex-1" disabled={saving}>
          {t('item.save')}
        </button>
        <button type="button" className="btn btn-secondary flex-1" onClick={() => onDone()}>
          {t('item.cancel')}
        </button>
      </div>
    </form>
  )
}
