// Bereich «Planen»: Kopfzeile mit Blättern und Ansicht, darunter die gewählte Ansicht.
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks'
import type { Item } from '../../core/calendar/types'
import { applyDrop, type DropDefaults, describeChange } from '../../core/drag/drop-rule'
import { describeResize } from '../../core/drag/resize-rule'
import { formatMonthTitle, formatWeekTitle } from '../../core/format/format'
import { monthWeeks } from '../../core/layout/bars'
import { type Area, VIEWS, type View } from '../../core/settings/settings'
import { addMonths, startOfMonth } from '../../core/time/days'
import { addDays, startOfWeek } from '../../core/time/week'
import { itemKey } from '../../core/view-cache/view-cache'
import { useActions } from '../actions'
import { t, useApp, useNow } from '../app-context'
import { Toolbar } from '../CalendarApp'
import { useDrag } from '../drag/use-drag'
import { Icon, type IconName } from '../icons'
import { Sidebar } from '../side/Sidebar'
import { DayColumnsView } from './DayColumnsView'
import { MonthView } from './MonthView'
import { WeekView } from './WeekView'

interface Props {
  area: Area
  onArea(area: Area): void
}

const VIEW_LABELS: Record<View, { label: string; icon: IconName }> = {
  dayColumns: { label: 'viewDayColumns', icon: 'cols' },
  week: { label: 'viewWeek', icon: 'week' },
  month: { label: 'viewMonth', icon: 'month' },
}

/** Erster gezeigter Tag einer Ansicht, wenn sie auf `dayMs` ausgerichtet wird */
const alignTo = (view: View, dayMs: number) =>
  view === 'month' ? startOfMonth(dayMs) : startOfWeek(dayMs)

export function PlanArea({ area, onArea }: Props) {
  const { store, settings, now } = useApp()
  const nowMs = useNow(now)
  const [view, setView] = useState<View>(settings.startView)
  /** Woche und Tagesspalten: erster gezeigter Tag. Monat: der Erste des Monats. */
  const [cursor, setCursor] = useState(() => alignTo(settings.startView, now()))
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const actions = useActions()

  const weeks = view === 'month' ? monthWeeks(cursor) : []
  const startMs = view === 'month' ? (weeks[0] ?? cursor) : cursor
  const endMs = view === 'month' ? addDays(weeks.at(-1) ?? cursor, 7) : addDays(cursor, 7)

  useEffect(() => {
    store.show(startMs, endMs).catch((error: unknown) => {
      console.error('[Linus-Kalender] Lesen fehlgeschlagen', error)
    })
  }, [store, startMs, endMs])

  const filter = useCallback((list: Item[]) => list, [])

  const step = (direction: number) =>
    setCursor(
      view === 'month' ? addMonths(cursor, direction) : startOfWeek(addDays(cursor, 7 * direction)),
    )
  const changeView = (next: View) => {
    if (next === view) return
    // Vom Monat zurück in die Woche von heute, wenn heute im Monat liegt; sonst in seine erste
    const today = now()
    const containsToday = today >= startMs && today < endMs
    const anchor = view === 'month' ? (containsToday ? today : cursor) : addDays(cursor, 3)
    setCursor(alignTo(next, anchor))
    setView(next)
  }
  const showWeek = (dayMs: number) => {
    setCursor(startOfWeek(dayMs))
    setView('week')
  }

  /** Die Monatsleiste blättert um einen Monat; in der Woche landet man in dessen erster ganzer */
  const monthStep = (direction: number) => {
    const target = addMonths(cursor, direction)
    if (view === 'month') return setCursor(target)
    const week = startOfWeek(target)
    setCursor(week < target ? addDays(week, 7) : week)
  }

  const failed = store
    .failedCalendars()
    .map((calendarId) => store.calendar(calendarId)?.name ?? calendarId)
  const { pending } = actions
  const pendingKey = pending && itemKey(pending)
  // Solange noch gefragt wird, steht der Eintrag schon am neuen Ort
  const items = filter(store.itemsIn(startMs, endMs))
    .filter((item) => itemKey(item) !== pendingKey)
    .concat(pending ? [pending] : [])

  const defaults = useMemo<DropDefaults>(
    () => ({ eventStart: settings.newEventStart, taskStart: settings.newTaskStart }),
    [settings.newEventStart, settings.newTaskStart],
  )
  useDrag({
    defaults,
    findItem: (key) =>
      items.find((item) => itemKey(item) === key) ??
      store.openTasks().find((task) => itemKey(task) === key),
    itemsOn: (dayMs) => filter(store.itemsIn(dayMs, addDays(dayMs, 1))),
    onOpen: (item) => setSelectedKey(itemKey(item)),
    onDrop: (item, target, grabDays) => {
      const result = applyDrop(item, target, defaults, grabDays)
      if (!result || 'pick' in result) return
      setSelectedKey(itemKey(item))
      void actions.change(item, result.changes, describeChange(item, result.changes))
    },
    onResize: (item, changes) => {
      void actions.change(item, changes, describeResize(item, changes))
    },
  })

  return (
    <>
      <Toolbar area={area} onArea={onArea}>
        <button type="button" class="btn nav-today" onClick={() => setCursor(alignTo(view, now()))}>
          {t('navToday')}
        </button>
        <button
          type="button"
          class="ib"
          aria-label={t('navBack')}
          title={t('navBack')}
          onClick={() => step(-1)}
        >
          <Icon name="left" />
        </button>
        <button
          type="button"
          class="ib"
          aria-label={t('navForward')}
          title={t('navForward')}
          onClick={() => step(1)}
        >
          <Icon name="right" />
        </button>
        <span class="ttl">
          {view === 'month' ? formatMonthTitle(cursor) : formatWeekTitle(cursor)}
        </span>
        {/* biome-ignore lint/a11y/useSemanticElements: Knopfgruppe, kein Formular */}
        <div class="seg" role="group" aria-label={t('viewGroupLabel')}>
          {VIEWS.map((candidate) => (
            <button
              key={candidate}
              type="button"
              data-view={candidate}
              aria-pressed={candidate === view}
              onClick={() => changeView(candidate)}
            >
              <Icon name={VIEW_LABELS[candidate].icon} />
              {t(VIEW_LABELS[candidate].label)}
            </button>
          ))}
        </div>
      </Toolbar>
      {failed.length > 0 && (
        <div class="notice" role="status">
          <Icon name="warn" />
          {t('calendarsUnreadable', failed.join(', '))}
        </div>
      )}
      <div class="body">
        <Sidebar
          monthMs={cursor}
          week={view === 'month' ? null : { startMs, endMs }}
          nowMs={nowMs}
          selectedKey={selectedKey}
          withBacklog
          filter={filter}
          onGoto={(dayMs) => setCursor(alignTo(view, dayMs))}
          onMonthStep={monthStep}
        />
        {view === 'week' && (
          <WeekView firstDayMs={cursor} items={items} nowMs={nowMs} selectedKey={selectedKey} />
        )}
        {view === 'dayColumns' && (
          <DayColumnsView
            firstDayMs={cursor}
            items={items}
            nowMs={nowMs}
            selectedKey={selectedKey}
          />
        )}
        {view === 'month' && (
          <MonthView
            weeks={weeks}
            monthMs={cursor}
            items={items}
            nowMs={nowMs}
            selectedKey={selectedKey}
            onShowWeek={showWeek}
          />
        )}
      </div>
    </>
  )
}
