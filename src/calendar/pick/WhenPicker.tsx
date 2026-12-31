// Overlay «Wann?»: Tag und Uhrzeit im Kalender wählen, mit Blick auf die eigenen Termine.
// Es dient dem seitlichen Feld (E4) und der Lücke nach dem Ziehen (E7, E18).
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Item } from '../../core/calendar/types'
import { dropDuration, overlapping } from '../../core/drag/drop-rule'
import { DRAG_START_PX, dragSlot } from '../../core/find-time/slots'
import { formatMinutes, formatTime } from '../../core/format/format'
import { monthWeeks } from '../../core/layout/bars'
import { isScheduled } from '../../core/layout/day-grid'
import {
  PICK_VIEWS,
  PICK_WINDOW,
  type PickMode,
  type PickTarget,
  type PickView,
  pickMinute,
  pickNavigate,
  pickPosition,
  pickRange,
  pickScroll,
  pickSubject,
  pickTitle,
} from '../../core/pick/pick'
import { atMinutes, MINUTE_MS, minutesOfDay, parseIsoDate } from '../../core/time/days'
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

/** Ein Zeitraum, der gerade gezogen wird; er bleibt in der Spalte, in der gedrückt wurde */
interface Drag {
  zone: HTMLElement
  dayMs: number
  startY: number
  anchorMinute: number
  hasMoved: boolean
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
  const [position, setPosition] = useState(() => pickPosition(initialDayMs))
  const { dayMs } = position
  const root = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const marks = useRef<Element[]>([])
  const preview = useRef<HTMLElement | null>(null)
  const onKeyDown = useDialog(root, onClose)
  const wheelRest = useRef(0)
  const drag = useRef<Drag | null>(null)
  const wasDragged = useRef(false)

  const { startMs, endMs } = pickRange(view, position)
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
    setPosition(pickPosition(day))
    setView('day')
  }

  /** Beginn des Rahmens, wenn der Zeiger auf Höhe `y` im Raster des Tages steht */
  const pointerMinute = (zone: HTMLElement, y: number) =>
    ((y - zone.getBoundingClientRect().top) / HOUR_PX) * 60
  const minuteAt = (zone: HTMLElement, y: number) => pickMinute(pointerMinute(zone, y), duration)

  /** Die Zeitspanne vom Drücken bis zum Zeiger, gerechnet wie in «Zeit finden» */
  const spanAt = ({ zone, dayMs: day, anchorMinute }: Drag, y: number) =>
    dragSlot(day, anchorMinute, pointerMinute(zone, y), PICK_WINDOW)

  /** Der Rahmen folgt der Maus: in der Dauer des Eintrags oder, beim Ziehen, als Zeitspanne */
  const onPointerMove = (event: PointerEvent) => {
    const dragging = drag.current
    if (dragging && Math.abs(event.clientY - dragging.startY) > DRAG_START_PX) {
      dragging.hasMoved = true
    }
    clearMarks()
    if (dragging?.hasMoved) {
      const { startMs, endMs } = spanAt(dragging, event.clientY)
      showFrame(dragging.zone, startMs, Math.round((endMs - startMs) / MINUTE_MS))
      return
    }
    const zone = zoneAt(event.clientX, event.clientY, body.current)
    if (!zone?.dataset.date) return
    if (zone.dataset.drop !== 'time' || mode === 'end') {
      zone.classList.add('dropok')
      marks.current.push(zone)
      return
    }
    const day = parseIsoDate(zone.dataset.date)
    showFrame(zone, atMinutes(day, minuteAt(zone, event.clientY)), duration)
  }

  const onPointerDown = (event: PointerEvent) => {
    wasDragged.current = false
    drag.current = null
    if (event.button !== 0 || mode === 'end') return
    if (event.target instanceof Element && event.target.closest('button')) return
    const zone = zoneAt(event.clientX, event.clientY, body.current)
    if (!zone?.dataset.date || zone.dataset.drop !== 'time') return
    event.preventDefault()
    drag.current = {
      zone,
      dayMs: parseIsoDate(zone.dataset.date),
      startY: event.clientY,
      anchorMinute: pointerMinute(zone, event.clientY),
      hasMoved: false,
    }
  }
  const onPointerUp = (event: PointerEvent) => {
    const dragging = drag.current
    drag.current = null
    if (!dragging?.hasMoved) return
    // Der Browser meldet danach noch einen Klick; er darf nicht auch noch wählen
    wasDragged.current = true
    clearMarks()
    onPick({ kind: 'span', ...spanAt(dragging, event.clientY) })
  }
  const onPointerCancel = () => {
    drag.current = null
    clearMarks()
  }
  // Wer beim Ziehen das Raster verlässt und dort loslässt, setzt den Zeitraum trotzdem
  const handlers = useRef({ onPointerMove, onPointerUp, onPointerCancel })
  handlers.current = { onPointerMove, onPointerUp, onPointerCancel }
  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (drag.current) handlers.current.onPointerMove(event)
    }
    const up = (event: PointerEvent) => handlers.current.onPointerUp(event)
    const cancel = () => handlers.current.onPointerCancel()
    globalThis.addEventListener('pointermove', move)
    globalThis.addEventListener('pointerup', up)
    globalThis.addEventListener('pointercancel', cancel)
    return () => {
      globalThis.removeEventListener('pointermove', move)
      globalThis.removeEventListener('pointerup', up)
      globalThis.removeEventListener('pointercancel', cancel)
    }
  }, [])

  const showFrame = (zone: HTMLElement, start: number, minutes: number) => {
    const hits =
      item.type === 'event' ? overlapping(items, item, start, start + minutes * MINUTE_MS) : []
    const hitKeys = new Set(hits.map(itemKey))
    for (const block of zone.querySelectorAll<HTMLElement>('.blk')) {
      if (!hitKeys.has(block.dataset.key ?? '')) continue
      block.classList.add('cf')
      marks.current.push(block)
    }
    const frame = previewFrame(
      minutesOfDay(start),
      minutes,
      hits.length > 0 ? t('dragOverlaps', hits.map(itemTitle).join(', ')) : '',
      hits.length > 0,
    )
    zone.append(frame)
    preview.current = frame
  }

  /** Ein Klick wählt und schliesst sofort; nach dem Ziehen führt ein Tag im Monat zur Uhrzeit */
  const onClick = (event: MouseEvent) => {
    if (wasDragged.current) return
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
   * Shift und Mausrad blättern im Overlay: in Tag und Woche um einen Tag, sonst um einen Monat.
   * Der Kalender dahinter bewegt sich nie, auch wenn das Overlay im seitlichen Feld steht.
   */
  const onWheel = (event: WheelEvent) => {
    event.stopPropagation()
    if (!event.shiftKey || event.ctrlKey || (event.deltaY || event.deltaX) === 0) return
    event.preventDefault()
    // Die Spalte, in der gerade ein Zeitraum gezogen wird, darf nicht verschwinden
    if (drag.current) return
    const step = wheelStep(event, wheelRest)
    if (step === 0) return
    clearMarks()
    setPosition((current) => pickScroll(view, current, step))
  }
  const navigate = (direction: number) =>
    setPosition((current) => pickNavigate(view, current, direction))
  const onMonthDay = (day: number) =>
    mode === 'move' ? showDay(day) : onPick({ kind: 'day', dayMs: day })

  const free = { fromMinute: settings.findTimeFrom, toMinute: settings.findTimeTo }
  const standard = item.type === 'task' ? settings.newTaskStart : settings.newEventStart
  const subject = pickSubject(item, mode === 'end' ? 'end' : 'start', t)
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
        class="pick when"
        role="dialog"
        aria-modal="true"
        aria-label={t('pickLabel')}
        tabIndex={-1}
        ref={root}
        onKeyDown={onKeyDown}
      >
        <div class="pkh">
          <span class="muted what" title={subject}>
            {subject}
          </span>
          <div class="pkr">
            <b>{t(mode === 'end' ? 'pickTitleEnd' : 'pickTitle')}</b>
            <button
              type="button"
              class="btn sm nav-today"
              onClick={() => setPosition(pickPosition(now()))}
            >
              {t('navToday')}
            </button>
            <button
              type="button"
              class="ib"
              aria-label={t('navBack')}
              title={t('navBack')}
              onClick={() => navigate(-1)}
            >
              <Icon name="left" />
            </button>
            <button
              type="button"
              class="ib"
              aria-label={t('navForward')}
              title={t('navForward')}
              onClick={() => navigate(1)}
            >
              <Icon name="right" />
            </button>
            <span class="ttl">{pickTitle(view, position)}</span>
            <span class="sp" />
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
        </div>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: Klick ins Raster wählt die Zeit; */}
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: mit der Tastatur über die Knöpfe unten */}
        <div
          class="pkb"
          ref={body}
          onPointerMove={onPointerMove}
          onPointerDown={onPointerDown}
          onPointerLeave={() => !drag.current && clearMarks()}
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
                setPosition(pickPosition(day))
                changeView('week')
              }}
            />
          )}
          {(view === 'day' || view === 'week') && (
            <WeekView
              firstDayMs={startMs}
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
