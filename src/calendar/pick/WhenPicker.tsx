// Overlay «Wann?»: Tag und Uhrzeit im Kalender wählen, mit Blick auf die eigenen Termine.
// Es dient dem seitlichen Feld (E4) und der Lücke nach dem Ziehen (E7, E18).
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Item } from '../../core/calendar/types'
import { dropDuration, overlapping } from '../../core/drag/drop-rule'
import { formatMinutes, formatTime } from '../../core/format/format'
import { monthWeeks } from '../../core/layout/bars'
import { isScheduled } from '../../core/layout/day-grid'
import {
  PICK_VIEWS,
  type PickMode,
  type PickTarget,
  type PickView,
  pickMinute,
  pickNavigate,
  pickRange,
  pickSubject,
  pickTitle,
} from '../../core/pick/pick'
import { atMinutes, MINUTE_MS, parseIsoDate, startOfDay } from '../../core/time/days'
import { startOfWeek } from '../../core/time/week'
import { itemKey } from '../../core/view-cache/view-cache'
import { t, useApp, useNow } from '../app-context'
import { previewFrame, zoneAt } from '../drag/zones'
import { useDialog } from '../feedback/use-dialog'
import { Icon } from '../icons'
import { HOUR_PX, itemTitle } from '../plan/items'
import { MonthView } from '../plan/MonthView'
import { WeekView } from '../plan/WeekView'
import { wheelStep } from '../wheel'
import { MonthsPick } from './MonthsPick'

const VIEW_LABELS: Record<PickView, string> = {
  day: 'pickViewDay',
  week: 'viewWeek',
  month: 'viewMonth',
  months: 'pickViewMonths',
}

interface Props {
  /** Der Eintrag oder Entwurf, für den gewählt wird */
  item: Item
  mode: PickMode
  initialView: PickView
  initialDayMs: number
  /** Der Eintrag kam über die Monatsleiste: Tag und Uhrzeit sind zwei Schritte */
  filter(items: Item[]): Item[]
  onPick(target: PickTarget): void
  onClose(): void
  /** Das seitliche Feld merkt sich die zuletzt gewählte Ansicht */
  onViewChange?(view: PickView): void
}

export function WhenPicker({
  item,
  mode,
  initialView,
  initialDayMs,
  filter,
  onPick,
  onClose,
  onViewChange,
}: Props) {
  const { store, settings, now } = useApp()
  const nowMs = useNow(now)
  const [view, setView] = useState(initialView)
  const [dayMs, setDayMs] = useState(() => startOfDay(initialDayMs))
  const root = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const marks = useRef<Element[]>([])
  const preview = useRef<HTMLElement | null>(null)
  const onKeyDown = useDialog(root, onClose)
  const wheelRest = useRef(0)

  const { startMs, endMs } = pickRange(view, dayMs)
  useEffect(() => {
    store.preload(startMs, endMs).catch((error: unknown) => {
      console.error('[Linus-Kalender] Lesen für «Wann?» fehlgeschlagen', error)
    })
  }, [store, startMs, endMs])
  const items = filter(store.itemsIn(startMs, endMs))
  const duration = dropDuration(item)
  const isMonthly = view === 'month' || view === 'months'

  const clearMarks = () => {
    preview.current?.remove()
    preview.current = null
    for (const element of marks.current) element.classList.remove('dropok', 'cf')
    marks.current = []
  }
  useEffect(() => clearMarks, [])

  const changeView = (next: PickView) => {
    clearMarks()
    setView(next)
    onViewChange?.(next)
  }
  const showDay = (day: number) => {
    clearMarks()
    setDayMs(day)
    setView('day')
  }

  /** Beginn des Rahmens, wenn der Zeiger auf Höhe `y` im Raster des Tages steht */
  const minuteAt = (zone: HTMLElement, y: number) =>
    pickMinute(((y - zone.getBoundingClientRect().top) / HOUR_PX) * 60, duration)

  /** Der Rahmen in der Dauer des Eintrags folgt der Maus; andere Ziele werden hervorgehoben */
  const onPointerMove = (event: PointerEvent) => {
    clearMarks()
    const zone = zoneAt(event.clientX, event.clientY, body.current)
    if (!zone?.dataset.date) return
    if (zone.dataset.drop !== 'time' || mode === 'end') {
      zone.classList.add('dropok')
      marks.current.push(zone)
      return
    }
    const day = parseIsoDate(zone.dataset.date)
    const minute = minuteAt(zone, event.clientY)
    const start = atMinutes(day, minute)
    const hits =
      item.type === 'event' ? overlapping(items, item, start, start + duration * MINUTE_MS) : []
    const hitKeys = new Set(hits.map(itemKey))
    for (const block of zone.querySelectorAll<HTMLElement>('.blk')) {
      if (!hitKeys.has(block.dataset.key ?? '')) continue
      block.classList.add('cf')
      marks.current.push(block)
    }
    const frame = previewFrame(
      minute,
      duration,
      hits.length > 0 ? t('dragOverlaps', hits.map(itemTitle).join(', ')) : '',
      hits.length > 0,
    )
    zone.append(frame)
    preview.current = frame
  }

  /** Ein Klick wählt und schliesst sofort; nach dem Ziehen führt ein Tag im Monat zur Uhrzeit */
  const onClick = (event: MouseEvent) => {
    if (event.target instanceof Element && event.target.closest('button')) return
    const zone = zoneAt(event.clientX, event.clientY, body.current)
    if (!zone?.dataset.date) return
    const day = parseIsoDate(zone.dataset.date)
    if (mode === 'move' && isMonthly) return showDay(day)
    clearMarks()
    if (zone.dataset.drop === 'time' && mode !== 'end') {
      onPick({ kind: 'time', dayMs: day, minute: minuteAt(zone, event.clientY) })
    } else {
      onPick({ kind: zone.dataset.drop === 'allday' ? 'allday' : 'day', dayMs: day })
    }
  }
  /**
   * Shift und Mausrad blättern im Overlay: um einen Tag, eine Woche oder einen Monat, je nach
   * Ansicht. Der Kalender dahinter bewegt sich nie, auch wenn das Overlay im seitlichen Feld steht.
   */
  const onWheel = (event: WheelEvent) => {
    event.stopPropagation()
    if (!event.shiftKey || event.ctrlKey || (event.deltaY || event.deltaX) === 0) return
    event.preventDefault()
    const step = wheelStep(event, wheelRest)
    if (step === 0) return
    clearMarks()
    setDayMs(pickNavigate(view, dayMs, step))
  }
  const onMonthDay = (day: number) =>
    mode === 'move' ? showDay(day) : onPick({ kind: 'day', dayMs: day })

  const free = { fromMinute: settings.findTimeFrom, toMinute: settings.findTimeTo }
  const standard = item.type === 'task' ? settings.newTaskStart : settings.newEventStart
  const withShortcuts = mode === 'move' && view === 'day'

  return (
    <div
      class="scrim pks"
      role="presentation"
      onWheel={onWheel}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        class="pick"
        role="dialog"
        aria-modal="true"
        aria-label={t('pickLabel')}
        tabIndex={-1}
        ref={root}
        onKeyDown={onKeyDown}
      >
        <div class="pkh">
          <b>{t(mode === 'end' ? 'pickTitleEnd' : 'pickTitle')}</b>
          <span class="muted what">{pickSubject(item, mode === 'end' ? 'end' : 'start', t)}</span>
          <span class="sp" />
          <button
            type="button"
            class="btn sm nav-today"
            onClick={() => setDayMs(startOfDay(now()))}
          >
            {t('navToday')}
          </button>
          <button
            type="button"
            class="ib"
            aria-label={t('navBack')}
            title={t('navBack')}
            onClick={() => setDayMs(pickNavigate(view, dayMs, -1))}
          >
            <Icon name="left" />
          </button>
          <button
            type="button"
            class="ib"
            aria-label={t('navForward')}
            title={t('navForward')}
            onClick={() => setDayMs(pickNavigate(view, dayMs, 1))}
          >
            <Icon name="right" />
          </button>
          <span class="ttl">{pickTitle(view, dayMs)}</span>
          {/* biome-ignore lint/a11y/useSemanticElements: Knopfgruppe, kein Formular */}
          <div class="seg" role="group" aria-label={t('viewGroupLabel')}>
            {PICK_VIEWS.map((candidate) => (
              <button
                key={candidate}
                type="button"
                data-view={candidate}
                aria-pressed={candidate === view}
                onClick={() => changeView(candidate)}
              >
                {t(VIEW_LABELS[candidate])}
              </button>
            ))}
          </div>
          <button
            type="button"
            class="ib"
            aria-label={t('buttonClose')}
            title={t('buttonClose')}
            onClick={onClose}
          >
            <Icon name="x" />
          </button>
        </div>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: Klick ins Raster wählt die Zeit; */}
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: mit der Tastatur über die Knöpfe unten */}
        <div
          class="pkb"
          ref={body}
          onPointerMove={onPointerMove}
          onPointerLeave={clearMarks}
          onClick={onClick}
        >
          {view === 'months' && (
            <MonthsPick monthMs={dayMs} items={items} nowMs={nowMs} onDay={onMonthDay} />
          )}
          {view === 'month' && (
            <MonthView
              weeks={monthWeeks(dayMs)}
              monthMs={dayMs}
              items={items}
              nowMs={nowMs}
              selectedKey={null}
              onShowWeek={(day) => {
                setDayMs(day)
                changeView('week')
              }}
            />
          )}
          {(view === 'day' || view === 'week') && (
            <WeekView
              firstDayMs={view === 'day' ? dayMs : startOfWeek(dayMs)}
              dayCount={view === 'day' ? 1 : 7}
              items={items}
              nowMs={nowMs}
              selectedKey={null}
              free={
                mode === 'end'
                  ? undefined
                  : { ...free, minMinutes: duration, exceptKey: itemKey(item) }
              }
            />
          )}
        </div>
        <div class="pkf">
          <span class="sp" />
          {withShortcuts && isScheduled(item) && !item.isAllDay && (
            <button
              type="button"
              class="btn sm"
              data-pick="same"
              onClick={() => onPick({ kind: 'day', dayMs })}
            >
              <Icon name="clock" />
              {t('pickSameTime', formatTime(item.startMs))}
            </button>
          )}
          {withShortcuts && standard !== 'allDay' && (
            <button
              type="button"
              class="btn sm"
              data-pick="standard"
              onClick={() => onPick({ kind: 'standard', dayMs })}
            >
              <Icon name="clock" />
              {t('pickStandardTime', formatMinutes(standard))}
            </button>
          )}
          {withShortcuts && (
            <button
              type="button"
              class="btn sm"
              data-pick="allday"
              onClick={() => onPick({ kind: 'allday', dayMs })}
            >
              {t('pickAllDay')}
            </button>
          )}
          <button type="button" class="btn sm" data-pick="cancel" onClick={onClose}>
            {t('buttonCancel')}
          </button>
        </div>
      </div>
    </div>
  )
}
