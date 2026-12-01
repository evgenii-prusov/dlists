import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../api/client'
import type { ItemLanguage, SectionInfo } from '../api/types'
import {
  useCurrentUser,
  useRuleMutations,
  useRules,
  useSections,
  useStoreMutations,
  useStoreSections,
  useStores,
} from '../api/hooks'

/** Store order (docs/ui.md "Store section order"; R14, R15): walking order per store, and keyword rules. */
export function StoreOrderView() {
  const { t } = useTranslation()
  const { data: user } = useCurrentUser()
  const stores = useStores()
  const sections = useSections()
  const rules = useRules()
  const [chosen, setChosen] = useState<number | undefined>(undefined)
  const storeId = chosen ?? stores.data?.find((s) => s.is_default)?.id
  const order = useStoreSections(storeId)
  const mutations = useStoreMutations()
  const ruleMutations = useRuleMutations()
  const [newStore, setNewStore] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pattern, setPattern] = useState('')
  const [ruleSection, setRuleSection] = useState<number | ''>('')

  useEffect(() => {
    if (ruleSection === '' && sections.data?.length) setRuleSection(sections.data[0].id)
  }, [sections.data, ruleSection])

  if (!user) return null
  const language = user.item_language as ItemLanguage
  const byId = new Map<number, SectionInfo>((sections.data ?? []).map((s) => [s.id, s]))
  const current = order.data ?? []
  const defaultStore = stores.data?.find((s) => s.is_default)

  function run(action: () => Promise<unknown>) {
    setError(null)
    action().catch((err: unknown) => setError(err instanceof ApiError ? err.message : t('common.genericError')))
  }

  function move(index: number, by: -1 | 1) {
    if (storeId === undefined) return
    const next = [...current]
    const target = index + by
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target], next[index]]
    run(() => mutations.setOrder.mutateAsync({ id: storeId, sectionIds: next }))
  }

  function onAddStore(event: FormEvent) {
    event.preventDefault()
    const name = newStore.trim()
    if (!name) return
    run(async () => {
      const created = await mutations.createStore.mutateAsync(name)
      setChosen(created.id)
      setNewStore('')
    })
  }

  function onAddRule(event: FormEvent) {
    event.preventDefault()
    if (!pattern.trim() || ruleSection === '') return
    run(async () => {
      await ruleMutations.create.mutateAsync({ pattern: pattern.trim(), section_id: ruleSection })
      setPattern('')
    })
  }

  return (
    <main className="page pt-10 pb-6">
      <h1 className="screen-title">{t('storeOrder.title')}</h1>
      <p className="mt-1 text-muted">{t('storeOrder.intro')}</p>

      <div role="group" aria-label={t('storeOrder.stores')} className="chips mt-5">
        {stores.data?.map((store) => (
          <button
            key={store.id}
            type="button"
            className="chip"
            aria-pressed={store.id === storeId}
            onClick={() => setChosen(store.id)}
          >
            {store.name}
            {store.is_default ? ` · ${t('storeOrder.default')}` : ''}
          </button>
        ))}
      </div>
      <form onSubmit={onAddStore} className="mt-3 flex gap-2">
        <label htmlFor="store-name" className="sr-only">
          {t('storeOrder.newStore')}
        </label>
        <input
          id="store-name"
          className="input min-w-0 flex-1"
          value={newStore}
          placeholder={t('storeOrder.newStorePlaceholder')}
          onChange={(e) => setNewStore(e.target.value)}
        />
        <button type="submit" className="btn btn-secondary btn-inline" disabled={!newStore.trim()}>
          {t('storeOrder.addStore')}
        </button>
      </form>
      {storeId !== undefined && defaultStore?.id !== storeId ? (
        <button
          type="button"
          className="btn btn-secondary mt-3 w-full"
          onClick={() => run(() => mutations.setDefault.mutateAsync(storeId))}
        >
          {t('storeOrder.makeDefault')}
        </button>
      ) : null}

      <h2 className="field-label mt-6">{t('storeOrder.order')}</h2>
      <ol className="card divide-y divide-line-soft" aria-label={t('storeOrder.order')}>
        {current.map((sectionId, index) => {
          const section = byId.get(sectionId)
          if (!section) return null
          const name = section[`names_${language}` as 'names_ru'] ?? section.name
          const isLast = index === current.length - 1 // «Другое» is kept last by the server, so this is its slot
          return (
            <li key={sectionId} className="flex items-center gap-3 px-4 py-2">
              <span className="w-6 text-muted">{index + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="[overflow-wrap:anywhere]">{name}</div>
                <div className="text-sm text-muted">{[section.names_ru, section.names_de, section.names_en].filter((n, i, all) => n && n !== name && all.indexOf(n) === i).join(' · ')}</div>
              </div>
              <button
                type="button"
                className="btn-icon"
                aria-label={t('storeOrder.moveUp', { name })}
                disabled={index === 0 || section.is_other}
                onClick={() => move(index, -1)}
              >
                ↑
              </button>
              <button
                type="button"
                className="btn-icon"
                aria-label={t('storeOrder.moveDown', { name })}
                disabled={isLast || section.is_other || byId.get(current[index + 1])?.is_other === true}
                onClick={() => move(index, 1)}
              >
                ↓
              </button>
            </li>
          )
        })}
      </ol>
      <p className="mt-2 text-sm text-muted">{t('storeOrder.otherLast')}</p>

      <h2 className="field-label mt-6">{t('storeOrder.rules')}</h2>
      {(rules.data ?? []).length === 0 ? <p className="text-sm text-muted">{t('storeOrder.noRules')}</p> : null}
      <ul className={(rules.data ?? []).length ? 'card divide-y divide-line-soft' : 'hidden'}>
        {(rules.data ?? []).map((rule) => (
          <li key={rule.id} className="flex items-center gap-3 px-4 py-2">
            <span className="flex-1 [overflow-wrap:anywhere]">
              <code>{rule.pattern}</code> → {byId.get(rule.section_id)?.name ?? '—'}
            </span>
            <button
              type="button"
              className="btn-icon"
              aria-label={t('storeOrder.deleteRule', { pattern: rule.pattern })}
              onClick={() => run(() => ruleMutations.remove.mutateAsync(rule.id))}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      <form onSubmit={onAddRule} className="card mt-3 flex flex-col gap-2 p-3">
        <label className="text-sm text-muted" htmlFor="rule-pattern">
          {t('storeOrder.pattern')}
        </label>
        <input
          id="rule-pattern"
          className="input"
          value={pattern}
          placeholder={t('storeOrder.patternPlaceholder')}
          onChange={(e) => setPattern(e.target.value)}
        />
        <label className="text-sm text-muted" htmlFor="rule-section">
          {t('storeOrder.section')}
        </label>
        <select
          id="rule-section"
          className="input"
          value={ruleSection}
          onChange={(e) => setRuleSection(Number(e.target.value))}
        >
          {(sections.data ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <button type="submit" className="btn btn-secondary" disabled={!pattern.trim() || ruleSection === ''}>
          {t('storeOrder.addRule')}
        </button>
      </form>

      {error ? (
        <p role="alert" className="mt-3 text-warn-text">
          {error}
        </p>
      ) : null}
    </main>
  )
}
