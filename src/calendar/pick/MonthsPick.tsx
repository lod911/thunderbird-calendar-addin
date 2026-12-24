// Ansicht «3 Monate» im Overlay «Wann?»: grosse Tage, nach der Zahl der Termine gefärbt.
import type { Item } from '../../core/calendar/types'
import { formatMonthTitle, WEEKDAYS_SHORT } from '../../core/format/format'
import { densityLevel, eventCount, miniMonthCells } from '../../core/layout/mini-month'
import { PICK_MONTHS } from '../../core/pick/pick'
import { addMonths, isoDate, isSameDay, startOfMonth } from '../../core/time/days'
import { t } from '../app-context'

const HEAD = [1, 2, 3, 4, 5, 6, 0].map((day) => WEEKDAYS_SHORT[day] ?? '')
const LEVEL_CLASS = ['', ' h1', ' h2'] as const

interface Props {
  /** Ein Tag des ersten gezeigten Monats */
  monthMs: number
  items: Item[]
  nowMs: number
  onDay(dayMs: number): void
}

export function MonthsPick({ monthMs, items, nowMs, onDay }: Props) {
  const first = startOfMonth(monthMs)
  return (
    <div class="hms">
      {Array.from({ length: PICK_MONTHS }, (_, index) => addMonths(first, index)).map((month) => (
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
              const events = eventCount(items, cell.dayMs)
              return (
                <button
                  key={cell.dayMs}
                  type="button"
                  class={`hc${LEVEL_CLASS[densityLevel(events)]}${
                    isSameDay(cell.dayMs, nowMs) ? ' t' : ''
                  }`}
                  data-drop="day"
                  data-date={isoDate(cell.dayMs)}
                  title={t(events === 1 ? 'countEvent' : 'countEvents', events)}
                  onClick={() => onDay(cell.dayMs)}
                >
                  <b>{new Date(cell.dayMs).getDate()}</b>
                  <span>{events || ''}</span>
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
