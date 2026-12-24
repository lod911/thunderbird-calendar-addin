// Bereich «Planen»: Kopfzeile mit Blättern und Ansicht, darunter die gewählte Ansicht.
import { useEffect, useState } from 'preact/hooks'
import { formatWeekTitle } from '../../core/format/format'
import type { Area } from '../../core/settings/settings'
import { addDays, startOfWeek } from '../../core/time/week'
import { t, useApp, useNow } from '../app-context'
import { Toolbar } from '../CalendarApp'
import { Icon } from '../icons'
import { WeekView } from './WeekView'

interface Props {
  area: Area
  onArea(area: Area): void
}

export function PlanArea({ area, onArea }: Props) {
  const { store, now } = useApp()
  const nowMs = useNow(now)
  /** Erster gezeigter Tag */
  const [cursor, setCursor] = useState(() => startOfWeek(now()))
  const [selectedKey] = useState<string | null>(null)
  const range = { startMs: cursor, endMs: addDays(cursor, 7) }

  useEffect(() => {
    store.show(range.startMs, range.endMs).catch((error: unknown) => {
      console.error('[Linus-Kalender] Lesen fehlgeschlagen', error)
    })
  }, [store, range.startMs, range.endMs])

  const failed = store
    .failedCalendars()
    .map((calendarId) => store.calendar(calendarId)?.name ?? calendarId)

  return (
    <>
      <Toolbar area={area} onArea={onArea}>
        <button type="button" class="btn nav-today" onClick={() => setCursor(startOfWeek(now()))}>
          {t('navToday')}
        </button>
        <button
          type="button"
          class="ib"
          aria-label={t('navBack')}
          title={t('navBack')}
          onClick={() => setCursor(startOfWeek(addDays(cursor, -7)))}
        >
          <Icon name="left" />
        </button>
        <button
          type="button"
          class="ib"
          aria-label={t('navForward')}
          title={t('navForward')}
          onClick={() => setCursor(startOfWeek(addDays(cursor, 7)))}
        >
          <Icon name="right" />
        </button>
        <span class="ttl">{formatWeekTitle(cursor)}</span>
      </Toolbar>
      {failed.length > 0 && (
        <div class="notice" role="status">
          <Icon name="warn" />
          {t('calendarsUnreadable', failed.join(', '))}
        </div>
      )}
      <div class="body">
        <WeekView
          firstDayMs={cursor}
          items={store.itemsIn(range.startMs, range.endMs)}
          nowMs={nowMs}
          selectedKey={selectedKey}
        />
      </div>
    </>
  )
}
