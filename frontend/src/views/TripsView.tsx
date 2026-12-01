import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { HistoryTrip, ItemLanguage } from '../api/types'
import { useCurrentUser, useTripsHistory } from '../api/hooks'
import { formatQuantity } from '../units'

/** Trips (docs/ui.md "Trips"; R28): stats, then each finished trip. One card open at a time. */
export function TripsView() {
  const { t, i18n } = useTranslation()
  const { data: user } = useCurrentUser()
  const history = useTripsHistory()
  const [openId, setOpenId] = useState<number | null>(null)

  if (!user) return null
  const language = user.item_language as ItemLanguage
  const trips = history.data?.trips ?? []
  const stats = history.data?.stats

  const day = (iso: string) => new Date(iso)
  const time = (iso: string) => day(iso).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' })
  const monthLabel = (iso: string) => day(iso).toLocaleDateString(i18n.language, { month: 'long', year: 'numeric' })

  let lastMonth = ''
  return (
    <main className="page pt-10 pb-6">
      <h1 className="screen-title">{t('screens.trips')}</h1>

      <div className="mt-5 grid grid-cols-3 gap-2">
        <Stat value={stats?.this_week ?? 0} label={t('trips.statWeek')} />
        <Stat value={stats?.this_month ?? 0} label={t('trips.statMonth')} />
        <Stat value={stats?.avg_minutes ?? 0} label={t('trips.statAverage')} />
      </div>

      {trips.length === 0 ? (
        <p className="mt-8 text-muted">{t('trips.empty')}</p>
      ) : null}

      {trips.map((trip: HistoryTrip) => {
        const label = monthLabel(trip.started_at)
        const showMonth = label !== lastMonth
        lastMonth = label
        const open = openId === trip.id
        return (
          <div key={trip.id}>
            {showMonth ? <h2 className="field-label mt-6">{label}</h2> : null}
            <section className="card mt-2 overflow-hidden">
              <button
                type="button"
                className="trip-head"
                aria-expanded={open}
                onClick={() => setOpenId(open ? null : trip.id)}
              >
                <span className="date-block" aria-hidden="true">
                  <span className="text-xs text-muted">
                    {day(trip.started_at).toLocaleDateString(i18n.language, { weekday: 'short' })}
                  </span>
                  <span className="text-lg font-bold">{day(trip.started_at).getDate()}</span>
                </span>
                <span className="min-w-0 flex-1 text-left">
                  <span className="block font-semibold">
                    {t('trips.tripTitle', { store: trip.store_name, count: trip.items.length })}
                  </span>
                  <span className="block text-sm text-muted">
                    {t(`trips.shoppers.${trip.shoppers}`)} · {time(trip.started_at)} · {t('trips.minutes', { count: trip.minutes })}
                  </span>
                </span>
              </button>
              {open ? (
                <div className="border-t border-line-soft px-4 py-2">
                  <ul className="divide-y divide-line-soft">
                    {trip.items.map((item, index) => (
                      <li key={index} className="flex items-center justify-between py-2">
                        <span className="[overflow-wrap:anywhere]">{item.name}</span>
                        <span className="tabular-nums text-muted">
                          {item.quantity !== null ? formatQuantity(item.quantity, item.unit, language) : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="pt-2 text-sm text-muted">
                    {trip.closed_by === 'auto' ? t('trips.closedAutomatically') : t('trips.finishedByHand')}
                  </p>
                </div>
              ) : null}
            </section>
          </div>
        )
      })}
    </main>
  )
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <div className="card px-2 py-3 text-center">
      <div className="stat-number">{value}</div>
      <div className="text-xs text-muted">{label}</div>
    </div>
  )
}
