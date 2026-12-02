import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../api/client'
import { useListMutations } from '../api/hooks'
import { chooseList, useCurrentList } from '../currentList'

/** List chips with "+ List" (docs/ui.md "List" and "Shopping"). */
export function ListPicker({ onChange }: { onChange?: () => void }) {
  const { t } = useTranslation()
  const { list, lists } = useCurrentList()
  const { create } = useListMutations()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function onAdd(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) {
      setAdding(false)
      return
    }
    setError(null)
    try {
      const created = await create.mutateAsync(name.trim())
      chooseList(created.id)
      onChange?.()
      setName('')
      setAdding(false)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.genericError'))
    }
  }

  if (lists.length === 0) return null
  return (
    <>
      <div role="group" aria-label={t('lists.picker')} className="chips mt-4">
        {lists.map((l) => (
          <button
            key={l.id}
            type="button"
            className="chip"
            aria-pressed={l.id === list?.id}
            onClick={() => {
              chooseList(l.id)
              onChange?.()
            }}
          >
            {l.name}
          </button>
        ))}
        {adding ? (
          <form onSubmit={onAdd} className="chip-form">
            <label htmlFor="new-list" className="sr-only">
              {t('lists.newList')}
            </label>
            <input
              id="new-list"
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('lists.newListPlaceholder')}
              autoFocus
            />
          </form>
        ) : (
          <button type="button" className="chip chip-add" onClick={() => setAdding(true)}>
            {t('lists.addList')}
          </button>
        )}
      </div>
      {error ? (
        <p role="alert" className="mt-2 text-warn-text">
          {error}
        </p>
      ) : null}
    </>
  )
}
