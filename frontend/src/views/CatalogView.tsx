import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import type { ItemLanguage } from '../api/types'
import { useCatalog, useCurrentUser } from '../api/hooks'
import type { CatalogProduct } from '../search'

const LANGS: ItemLanguage[] = ['ru', 'de', 'en']

/** A product is missing a name when any of the three languages has none (R12). */
function isMissingNames(product: CatalogProduct): boolean {
  return LANGS.some((lang) => !product[`name_${lang}` as 'name_ru'])
}

/** Catalog (R12, ui.md "Settings" → Catalog): every product, with a Missing names filter. */
export function CatalogView() {
  const { t } = useTranslation()
  const { data: user } = useCurrentUser()
  const catalog = useCatalog()
  const [onlyMissing, setOnlyMissing] = useState(false)

  if (!user) return null
  const language = user.item_language as ItemLanguage
  const products = catalog.data?.products ?? []
  const missing = products.filter(isMissingNames)
  const shown = onlyMissing ? missing : products

  return (
    <main className="page pt-10 pb-6">
      <Link to="/settings" className="link-back">
        {t('catalog.back')}
      </Link>
      <h1 className="screen-title mt-2">{t('catalog.title')}</h1>
      <p className="mt-1 text-muted">{t('catalog.count', { count: products.length })}</p>

      <div role="group" aria-label={t('catalog.filter')} className="segmented mt-4">
        <button type="button" className="segment" aria-pressed={!onlyMissing} onClick={() => setOnlyMissing(false)}>
          {t('catalog.all')}
        </button>
        <button type="button" className="segment" aria-pressed={onlyMissing} onClick={() => setOnlyMissing(true)}>
          {t('catalog.missingNames', { count: missing.length })}
        </button>
      </div>

      {shown.length === 0 ? <p className="mt-8 text-muted">{t('catalog.empty')}</p> : null}

      <ul className="card mt-4 divide-y divide-line-soft">
        {shown.map((product) => {
          const name = product[`name_${language}` as 'name_ru'] ?? product[`name_${product.first_language}` as 'name_ru'] ?? ''
          return (
            <li key={product.id}>
              <Link to="/products/$productId" params={{ productId: String(product.id) }} className="link-row">
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{name}</span>
                {isMissingNames(product) ? <span className="tag tag-warn">{t('catalog.missing')}</span> : null}
              </Link>
            </li>
          )
        })}
      </ul>
    </main>
  )
}
