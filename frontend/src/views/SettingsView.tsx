import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from '@tanstack/react-router'
import { ApiError } from '../api/client'
import type { ItemLanguage } from '../api/types'
import {
  useCurrentUser,
  useHousehold,
  useListMutations,
  useLists,
  useLogout,
  useUpdateHousehold,
  useUpdateMe,
} from '../api/hooks'
import type { ShoppingList } from '../api/types'

const LANGUAGE_CHOICES: { code: ItemLanguage; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'de', label: 'Deutsch' },
  { code: 'ru', label: 'Русский' },
]
const IDLE_CHOICES = [1, 2, 3] as const

/** Segmented control (docs/ui.md): one option selected, aria-pressed on each. */
function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
  disabled,
}: {
  label: string
  options: { value: T; label: string }[]
  value: T | undefined
  onChange: (value: T) => void
  disabled?: boolean
}) {
  return (
    <div role="group" aria-label={label} className="segmented">
      {options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          className="segment"
          aria-pressed={value === option.value}
          disabled={disabled}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** One list in Settings: rename on blur or Enter, archive when empty (R17). */
function ListRow({ list, isLast }: { list: ShoppingList; isLast: boolean }) {
  const { t } = useTranslation()
  const { update } = useListMutations()
  const [name, setName] = useState(list.name)
  const [error, setError] = useState<string | null>(null)

  async function save(patch: { name?: string; archived?: boolean }) {
    setError(null)
    try {
      await update.mutateAsync({ id: list.id, ...patch })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.genericError'))
    }
  }

  function rename() {
    const trimmed = name.trim()
    if (!trimmed) setName(list.name)
    else if (trimmed !== list.name) void save({ name: trimmed })
  }

  function archive() {
    if (list.open_items > 0) setError(t('lists.emptyFirst', { count: list.open_items }))
    else void save({ archived: true })
  }

  return (
    <li className="px-4 py-3">
      <div className="flex items-center gap-2">
        <label htmlFor={`list-${list.id}`} className="sr-only">
          {t('lists.name')}
        </label>
        <input
          id={`list-${list.id}`}
          className="input min-w-0 flex-1"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={rename}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
        />
        {isLast ? null : (
          <button
            type="button"
            className="btn btn-secondary btn-inline"
            disabled={update.isPending}
            onClick={archive}
            aria-label={t('lists.archiveNamed', { name: list.name })}
          >
            {t('lists.archive')}
          </button>
        )}
      </div>
      <p className="mt-1 text-sm text-muted">{t('list.count', { count: list.open_items })}</p>
      {error ? (
        <p role="alert" className="mt-1 text-sm text-warn-text">
          {error}
        </p>
      ) : null}
    </li>
  )
}

/** Settings (docs/ui.md "Settings"): languages, household, lists, members, sign out. */
export function SettingsView() {
  const { t } = useTranslation()
  const { data: user } = useCurrentUser()
  const household = useHousehold()
  const updateMe = useUpdateMe()
  const updateHousehold = useUpdateHousehold()
  const logout = useLogout()
  const lists = useLists()

  if (!user) return null
  const itemName = (language: ItemLanguage) => LANGUAGE_CHOICES.find((c) => c.code === language)?.label ?? language

  return (
    <main className="page pt-10 pb-6">
      <h1 className="screen-title">{t('screens.settings')}</h1>

      <h2 className="field-label mt-6">{t('settings.yourLanguages')}</h2>
      <div className="card space-y-4 px-4 py-4">
        <div>
          <p className="text-sm text-muted">{t('settings.interface')}</p>
          <Segmented
            label={t('settings.interface')}
            options={LANGUAGE_CHOICES.map((c) => ({ value: c.code, label: c.label }))}
            value={user.ui_language}
            disabled={updateMe.isPending}
            onChange={(code) => updateMe.mutate({ ui_language: code })}
          />
        </div>
        <div>
          <p className="text-sm text-muted">{t('settings.itemNames')}</p>
          <Segmented
            label={t('settings.itemNames')}
            options={LANGUAGE_CHOICES.map((c) => ({ value: c.code, label: c.label }))}
            value={user.item_language}
            disabled={updateMe.isPending}
            onChange={(code) => updateMe.mutate({ item_language: code })}
          />
          <p className="mt-2 text-sm text-muted">
            {t('settings.itemHint', { language: itemName(user.item_language) })}
          </p>
        </div>
      </div>

      <h2 className="field-label mt-6">{t('settings.household')}</h2>
      <div className="card space-y-3 px-4 py-4">
        <div>
          <p className="text-sm text-muted">{t('settings.autoClose')}</p>
          <Segmented
            label={t('settings.autoClose')}
            options={IDLE_CHOICES.map((h) => ({ value: h, label: t('settings.hours', { count: h }) }))}
            value={household.data?.trip_idle_hours}
            disabled={updateHousehold.isPending || !household.data}
            onChange={(h) => updateHousehold.mutate(h)}
          />
        </div>
        <div>
          <p className="text-sm text-muted">{t('settings.members')}</p>
          <ul className="mt-1">
            {household.data?.members.map((m) => (
              <li key={m.id}>{m.is_you ? t('settings.you') : t('settings.partner')}</li>
            ))}
          </ul>
        </div>
      </div>

      {updateMe.error || updateHousehold.error ? (
        <p role="alert" className="mt-3 text-warn-text">
          {(updateMe.error ?? updateHousehold.error) instanceof ApiError
            ? (updateMe.error ?? updateHousehold.error)!.message
            : t('common.genericError')}
        </p>
      ) : null}

      <h2 className="field-label mt-6">{t('lists.title')}</h2>
      <ul className="card divide-y divide-line-soft">
        {lists.data?.map((l) => <ListRow key={l.id} list={l} isLast={lists.data.length === 1} />)}
      </ul>
      <p className="mt-2 text-sm text-muted">{t('lists.hint')}</p>

      <h2 className="field-label mt-6">{t('settings.catalog')}</h2>
      <div className="card">
        <Link to="/stores" className="link-row">
          {t('settings.storesAndOrder')}
        </Link>
        <Link to="/catalog" className="link-row">
          {t('settings.productCatalog')}
        </Link>
      </div>

      <button
        type="button"
        className="btn btn-secondary mt-8 w-full"
        disabled={logout.isPending}
        onClick={() => logout.mutate()}
      >
        {logout.isPending ? t('hello.loggingOut') : t('hello.logOut')}
      </button>
    </main>
  )
}
