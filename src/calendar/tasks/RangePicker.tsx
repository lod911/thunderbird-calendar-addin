// Overlay «Fällig im Zeitraum»: mehrere Monate nebeneinander. Der erste Klick setzt den Anfang,
// der zweite das Ende; dazwischen zeigt der Zeiger den Zeitraum als Vorschau.
import { useRef, useState } from 'preact/hooks'
import type { Item } from '../../core/calendar/types'
import { formatDayNumeric, formatMonthTitle, WEEKDAYS_SHORT } from '../../core/format/format'
import { miniMonthCells } from '../../core/layout/mini-month'
import { PICK_MONTHS } from '../../core/pick/pick'
import { type DayRange, dayMark, pickDay } from '../../core/tasks/range'
import { dueCount, rangeText } from '../../core/tasks/table'
import { addMonths, isoDate, isSameDay, parseIsoDate, startOfMonth } from '../../core/time/days'
import { t } from '../app-context'
import { useDialog } from '../feedback/use-dialog'
import { Icon } from '../icons'
import { wheelStep } from '../wheel'

const HEAD = [1, 2, 3, 4, 5, 6, 0].map((day) => WEEKDAYS_SHORT[day] ?? '')

interface Props {
  range: DayRange
  /** Alle Aufgaben: Jeder Tag zeigt, wie viele offene an ihm fällig sind */
  tasks: Item[]
  nowMs: number
  /** Jeder Klick gilt sofort: Die Tabelle dahinter filtert mit */
  onChange(range: DayRange): void
  onClose(): void
}

const dueTitle = (count: number): string =>
  count === 0 ? t('tasksDueNone') : count === 1 ? t('tasksDueOne') : t('tasksDueMany', count)

export function RangePicker({ range, tasks, nowMs, onChange, onClose }: Props) {
  const [monthMs, setMonthMs] = useState(() =>
    startOfMonth(range.from ? parseIsoDate(range.from) : range.to ? parseIsoDate(range.to) : nowMs),
  )
  /** Der erste Klick ist gesetzt: Der nächste setzt das Ende */
  const [isPicking, setPicking] = useState(false)
  const [hover, setHover] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const onKeyDown = useDialog(root, onClose)
  const wheelRest = useRef(0)
  const months = Array.from({ length: PICK_MONTHS }, (_, index) => addMonths(monthMs, index))

  const pick = (day: string) => {
    // Ein schon gewählter Zeitraum bleibt stehen, bis der erste Klick einen neuen beginnt
    if (!isPicking) {
      setPicking(true)
      onChange({ from: day, to: '' })
      return
    }
    const picked = pickDay(range, day)
    onChange(picked.range)
    if (picked.isDone) onClose()
  }
  const dayText = (day: string) => formatDayNumeric(parseIsoDate(day))
  const say =
    isPicking && range.to === ''
      ? t('tasksRangePickEnd', dayText(range.from))
      : range.from && range.to
        ? t('tasksRangeChosen', dayText(range.from), dayText(range.to))
        : rangeText(range, t) || t('tasksRangePickStart')

  return (
    <div
      class="scrim pks"
      role="presentation"
      onWheel={(event) => {
        event.stopPropagation()
        if (event.ctrlKey || (event.deltaY || event.deltaX) === 0) return
        event.preventDefault()
        const step = wheelStep(event, wheelRest)
        if (step !== 0) setMonthMs(addMonths(monthMs, step))
      }}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        class="pick trp"
        role="dialog"
        aria-modal="true"
        aria-label={t('tasksRange')}
        tabIndex={-1}
        ref={root}
        onKeyDown={onKeyDown}
      >
        <div class="pkh">
          <b>{t('tasksRange')}</b>
          <span class="sp" />
          <button
            type="button"
            class="btn sm nav-today"
            onClick={() => setMonthMs(startOfMonth(nowMs))}
          >
            {t('navToday')}
          </button>
          <button
            type="button"
            class="ib"
            data-nav="back"
            aria-label={t('navBack')}
            title={t('navBack')}
            onClick={() => setMonthMs(addMonths(monthMs, -1))}
          >
            <Icon name="left" />
          </button>
          <button
            type="button"
            class="ib"
            data-nav="forward"
            aria-label={t('navForward')}
            title={t('navForward')}
            onClick={() => setMonthMs(addMonths(monthMs, 1))}
          >
            <Icon name="right" />
          </button>
          <button
            type="button"
            class="ib"
            data-pick="close"
            aria-label={t('buttonClose')}
            title={t('buttonClose')}
            onClick={onClose}
          >
            <Icon name="x" />
          </button>
        </div>
        {/* Der Zeiger über einem Tag zeigt nur die Vorschau; gewählt wird mit den Knöpfen */}
        <div
          class="pkb"
          onPointerOver={(event) => {
            const cell = event.target instanceof Element ? event.target.closest('.hc') : null
            setHover(cell instanceof HTMLElement ? (cell.dataset.date ?? null) : null)
          }}
          onPointerLeave={() => setHover(null)}
        >
          <div class="hms">
            {months.map((month) => (
              <div key={month} class="hmo">
                <h4>{formatMonthTitle(month)}</h4>
                <div class="hg">
                  {HEAD.map((name) => (
                    <span key={name} class="hw">
                      {name}
                    </span>
                  ))}
                  {miniMonthCells(month, false).map((cell, index) => {
                    if (!cell) return <span key={`leer-${index}`} />
                    const day = isoDate(cell.dayMs)
                    const mark = dayMark(range, isPicking ? hover : null, day)
                    const count = dueCount(tasks, cell.dayMs)
                    return (
                      <button
                        key={cell.dayMs}
                        type="button"
                        class={`hc${mark ? ` ${mark}` : ''}${isSameDay(cell.dayMs, nowMs) ? ' t' : ''}`}
                        data-date={day}
                        aria-pressed={mark !== null}
                        title={dueTitle(count)}
                        onClick={() => pick(day)}
                      >
                        <b>{new Date(cell.dayMs).getDate()}</b>
                        <span>{count || ''}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
        <div class="pkf">
          <span class="say" role="status">
            {say}
          </span>
          <span class="sp" />
          <button
            type="button"
            class="btn sm"
            data-pick="reset"
            onClick={() => {
              setPicking(false)
              onChange({ from: '', to: '' })
            }}
          >
            {t('tasksRangeReset')}
          </button>
          <button type="button" class="btn sm" data-pick="done" onClick={onClose}>
            {t('buttonClose')}
          </button>
        </div>
      </div>
    </div>
  )
}
