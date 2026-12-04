import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from '@tanstack/react-router'
import { ApiError } from '../api/client'
import type { ItemLanguage, ListItem } from '../api/types'
import { useAddItem, useCatalog, useCurrentUser, useList, useRemoveItem } from '../api/hooks'
import { searchCatalog, type Suggestion } from '../search'
import { formatQuantity, splitQuantity } from '../units'
import { ListPicker } from '../components/ListPicker'
import { useCurrentList } from '../currentList'
import { ItemEditor, ItemLink, LinkIcon, TrashIcon } from '../components/ItemExtras'
import { findLink } from '../links'

function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return url
  }
}

type Toast =
  | { kind: 'added' | 'already' | 'removed'; name: string }
  | { kind: 'moved'; name: string; list: string }
  | null

/** The shared lists (docs/ui.md "List"): list chips, add box, items, remove by hand. */
export function ListView() {
  const { t } = useTranslation()
  const { data: user } = useCurrentUser()
  const { list, lists } = useCurrentList()
  const listId = list?.id
  const { data, error, isPending } = useList(listId)
  const add = useAddItem()
  const remove = useRemoveItem()
  const catalog = useCatalog()
  const [text, setText] = useState('')
  // A link pasted or typed into the add box goes on the new item; the box then holds its name.
  const [link, setLink] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const canPaste = typeof navigator !== 'undefined' && typeof navigator.clipboard?.readText === 'function'
  const [toast, setToast] = useState<Toast>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [editing, setEditing] = useState<number | null>(null)

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 4000)
    return () => clearTimeout(timer)
  }, [toast])

  if (!user) return null
  const language = user.item_language as ItemLanguage
  const groups = data?.groups ?? []
  const count = groups.reduce((total, group) => total + group.items.length, 0)
  const onListIds = new Set(groups.flatMap((group) => group.items.map((item) => item.product_id)))
  // "Яблоки 6шт" searches for «Яблоки»; the 6 pcs go on the list line.
  const typed = splitQuantity(text)
  const search = searchCatalog(typed.name, catalog.data?.products ?? [], onListIds, language)

  async function addText(name: string) {
    if (!name) return
    setActionError(null)
    try {
      const { data: item, status } = await add.mutateAsync({
        text: name,
        list_id: listId,
        ...(link ? { url: link } : {}),
      })
      setToast({ kind: status === 200 ? 'already' : 'added', name: item.name })
      setText('')
      setLink(null)
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : t('common.genericError'))
    }
  }

  /** A link pasted into the box is kept aside; the box keeps only the name she types. */
  function onType(value: string) {
    // Links always arrive by paste (several characters at once); a single typed character is never checked.
    const found = value.length - text.length > 1 ? findLink(value) : null
    if (!found) {
      setText(value)
      return
    }
    setLink(found) // the box keeps what was typed before; she types the name
    input.current?.focus()
  }

  async function pasteLink() {
    setActionError(null)
    try {
      const pasted = await navigator.clipboard.readText()
      const found = findLink(pasted)
      if (found) {
        setLink(found) // the name is never filled in: she types it (before or after)
        input.current?.focus()
      } else setActionError(t('list.noLinkCopied'))
    } catch {
      setActionError(t('list.pasteBlocked'))
    }
  }

  function onAdd(event: FormEvent) {
    event.preventDefault()
    void addText(text.trim())
  }

  async function addSuggestion(suggestion: Suggestion) {
    setActionError(null)
    try {
      const { data: item, status } = await add.mutateAsync({
        list_id: listId,
        product_id: suggestion.product.id,
        ...(typed.quantity !== null ? { quantity: typed.quantity, unit: typed.unit ?? undefined } : {}),
      })
      setToast({ kind: status === 200 ? 'already' : 'added', name: item.name })
      setText('')
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : t('common.genericError'))
    }
  }

  async function onRemove(item: ListItem) {
    setActionError(null)
    try {
      await remove.mutateAsync(item.id)
      setToast({ kind: 'removed', name: item.name })
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : t('common.genericError'))
    }
  }

  return (
    <main className="page pt-10 pb-6">
      <h1 className="screen-title">{t('list.title')}</h1>
      <ListPicker
        onChange={() => {
          setText('')
          setLink(null)
          setEditing(null)
        }}
      />
      {count > 0 ? <p className="mt-3 text-muted">{t('list.count', { count })}</p> : null}

      <form
        onSubmit={onAdd}
        className="relative mt-4 flex items-center gap-2"
        data-draft={text || link ? '' : undefined}
      >
        <label htmlFor="add-item" className="sr-only">
          {t('list.addLabel')}
        </label>
        {/* The paste-a-link icon sits inside the box, like a search field's microphone (R19a). */}
        <div className="relative min-w-0 flex-1">
          <input
            id="add-item"
            ref={input}
            className={`input w-full ${canPaste && !link ? 'pr-12' : ''}`}
            placeholder={link ? t('list.linkNamePlaceholder') : t('list.addPlaceholder')}
            value={text}
            onChange={(e) => onType(e.target.value)}
            autoComplete="off"
          />
          {canPaste && !link ? (
            <button
              type="button"
              className="btn-icon is-accent absolute top-0.5 right-0.5"
              aria-label={t('list.pasteLink')}
              title={t('list.pasteLink')}
              onClick={() => void pasteLink()}
            >
              <LinkIcon />
            </button>
          ) : null}
        </div>
        <button type="submit" className="btn btn-primary btn-inline" disabled={add.isPending || !text.trim()}>
          {t('list.add')}
        </button>
        {text.trim() && !link ? (
          <div className="suggestions" role="listbox" aria-label={t('list.suggestions')}>
            {search.layoutQuery ? (
              <p className="suggestion-hint">{t('list.layoutHint', { text: search.layoutQuery })}</p>
            ) : null}
            {search.suggestions.map((s) => (
              <button
                key={s.product.id}
                type="button"
                role="option"
                aria-selected={false}
                className="suggestion-row"
                onClick={() => addSuggestion(s)}
                disabled={add.isPending}
              >
                <span className="min-w-0 flex-1 text-left [overflow-wrap:anywhere]">{s.label}</span>
                {s.onList ? (
                  <span className="tag tag-neutral">{t('list.onList')}</span>
                ) : s.product.purchases_90d > 0 ? (
                  <span className="tag tag-positive">{t('list.bought', { count: s.product.purchases_90d })}</span>
                ) : (
                  <span className="tag tag-positive">{t('list.inCatalog')}</span>
                )}
              </button>
            ))}
            <button
              type="button"
              className="suggestion-row suggestion-new"
              onClick={() => void addText(text.trim())}
              disabled={add.isPending}
            >
              {t('list.addAsNew', { name: text.trim() })}
            </button>
          </div>
        ) : null}
      </form>
      {link ? (
        <div className="mt-2 flex items-center gap-2 text-sm text-muted">
          <span className="tag tag-positive">{t('list.linkAttached')}</span>
          <span className="min-w-0 flex-1 truncate">{hostOf(link)}</span>
          <button type="button" className="btn-icon" aria-label={t('list.dropLink')} onClick={() => setLink(null)}>
            ×
          </button>
        </div>
      ) : null}

      {toast ? (
        <p role="status" className="toast mt-3">
          {toast.kind === 'added' && t('list.added', { name: toast.name })}
          {toast.kind === 'already' && t('list.alreadyOnList', { name: toast.name })}
          {toast.kind === 'moved' && t('list.moved', { name: toast.name, list: toast.list })}
          {toast.kind === 'removed' && t('list.removed', { name: toast.name })}
        </p>
      ) : null}
      {actionError ? (
        <p role="alert" className="mt-3 text-warn-text">
          {actionError}
        </p>
      ) : null}

      {isPending ? null : error ? (
        <p role="alert" className="mt-6 text-warn-text">
          {t('common.genericError')}
        </p>
      ) : count === 0 ? (
        <p className="mt-8 text-muted">
          {t('list.empty')}
        </p>
      ) : (
        groups.map((group) => (
          <section key={group.section_id} className="mt-6" aria-label={group.name}>
            <h2 className="field-label flex justify-between">
              <span>{group.name}</span>
              <span className="font-normal normal-case tracking-normal">{group.items.length}</span>
            </h2>
            <ul className="card divide-y divide-line-soft">
              {group.items.map((item) => (
                <li key={item.id}>
                  <div className="flex min-h-14 items-center gap-1 py-2 pr-2 pl-4">
                    <button
                      type="button"
                      className="min-w-0 flex-1 text-left"
                      aria-expanded={editing === item.id}
                      aria-label={t('item.edit', { name: item.name })}
                      onClick={() => setEditing(editing === item.id ? null : item.id)}
                    >
                      <span className="[overflow-wrap:anywhere]">{item.name}</span>
                      {item.name_is_fallback ? (
                        <span className="tag tag-warn ml-2">{item.name_language.toUpperCase()}</span>
                      ) : null}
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
                    </button>
                    <ItemLink item={item} />
                    <button
                      type="button"
                      className="btn-icon"
                      aria-label={t('list.remove', { name: item.name })}
                      disabled={remove.isPending}
                      onClick={() => onRemove(item)}
                    >
                      <TrashIcon />
                    </button>
                  </div>
                  {editing === item.id ? (
                    <ItemEditor
                      item={item}
                      language={language}
                      listId={data?.list_id ?? listId}
                      lists={lists}
                      onDone={(movedTo, savedName) => {
                        setEditing(null)
                        if (movedTo) setToast({ kind: 'moved', name: savedName ?? item.name, list: movedTo.name })
                      }}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      {count > 0 ? (
        <Link to="/shop" className="btn btn-primary mt-8 w-full">
          {t('list.goShopping')}
        </Link>
      ) : null}
    </main>
  )
}
