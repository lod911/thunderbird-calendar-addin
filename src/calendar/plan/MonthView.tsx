// Ansicht «Monat»: je Woche eine Zeile mit so vielen Balken übereinander, wie in ihrer Höhe Platz
// haben.

import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Item } from '../../core/calendar/types'
import { WEEKDAYS_LONG } from '../../core/format/format'
import { fittingLanes, layoutBars } from '../../core/layout/bars'
import { isoDate, isSameDay } from '../../core/time/days'
import { addDays } from '../../core/time/week'
import { itemKey } from '../../core/view-cache/view-cache'
import { t } from '../app-context'
import { DayNumber } from './DayHead'
import { ItemBar } from './items'

/** Montag zuerst */
const HEAD = [1, 2, 3, 4, 5, 6, 0].map((day) => WEEKDAYS_LONG[day] ?? '')

/** Ganze Tage wählen (Bereich «Zeit finden»): Die Zelle und die Zahl darin nehmen den Klick */
export interface DayPick {
  classOf(dayMs: number): string
  label(dayMs: number): string
  isPicked(dayMs: number): boolean
  isDisabled(dayMs: number): boolean
  onPick(dayMs: number): void
}

interface Props {
  /** Die Montage der gezeigten Wochen */
  weeks: number[]
  /** Ein Tag des Monats, der im Titel steht; die Tage anderer Monate sind gedämpft */
  monthMs: number
  items: Item[]
  nowMs: number
  selectedKey: string | null
  /** Das ganze Datum statt der Zahl; das Overlay «Wann?» bleibt bei der Zahl */
  withMonth?: boolean
  onShowWeek(dayMs: number): void
  pick?: DayPick
}

export function MonthView({
  weeks,
  monthMs,
  items,
  nowMs,
  selectedKey,
  withMonth = false,
  onShowWeek,
  pick,
}: Props) {
  const month = new Date(monthMs).getMonth()
  const rows = useRef<HTMLDivElement>(null)
  const [rowPx, setRowPx] = useState(Number.POSITIVE_INFINITY)
  const weekCount = weeks.length
  useLayoutEffect(() => {
    const element = rows.current
    if (!element) return
    // Die wirkliche Höhe einer Woche: Alle Wochen teilen sich die Fläche zu gleichen Teilen
    const measure = () => setRowPx(element.clientHeight / weekCount)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [weekCount])
  return (
    <div class="mo">
      <div class="moh">
        {HEAD.map((name) => (
          <span key={name}>{name}</span>
        ))}
      </div>
      <div class="mows" data-scroll="month" ref={rows}>
        {weeks.map((week) => {
          const segments = layoutBars(items, week, 7, { withTimed: true })
          const needed = Math.max(0, ...segments.map((segment) => segment.lane + 1))
          const shown = fittingLanes(rowPx, needed)
          const hidden = Array.from({ length: 7 }, () => 0)
          for (const { lane, firstColumn, lastColumn } of segments) {
            if (lane < shown) continue
            for (let column = firstColumn; column <= lastColumn; column += 1) {
              hidden[column] = (hidden[column] ?? 0) + 1
            }
          }
          return (
            <div key={week} class="mow">
              <div class="cells">
                {hidden.map((count, index) => {
                  const day = addDays(week, index)
                  const other = new Date(day).getMonth() !== month ? ' o' : ''
                  return (
                    // biome-ignore lint/a11y/noStaticElementInteractions: mit der Tastatur über die Zahl
                    // biome-ignore lint/a11y/useKeyWithClickEvents: mit der Tastatur über die Zahl
                    <div
                      key={day}
                      class={`mc${other}${isSameDay(day, nowMs) ? ' t' : ''} ${pick?.classOf(day) ?? ''}`}
                      data-drop="day"
                      data-date={isoDate(day)}
                      onClick={
                        pick &&
                        ((event) => {
                          const isButton =
                            event.target instanceof Element && event.target.closest('button')
                          if (!isButton && !pick.isDisabled(day)) pick.onPick(day)
                        })
                      }
                    >
                      {pick ? (
                        <button
                          type="button"
                          class="n"
                          aria-label={pick.label(day)}
                          aria-pressed={pick.isPicked(day)}
                          disabled={pick.isDisabled(day)}
                          onClick={() => pick.onPick(day)}
                        >
                          <DayNumber dayMs={day} withMonth={withMonth} />
                        </button>
                      ) : (
                        <span class="n">
                          <DayNumber dayMs={day} withMonth={withMonth} />
                        </span>
                      )}
                      {count > 0 && (
                        <button
                          type="button"
                          class="more"
                          title={t('monthShowWeek')}
                          onClick={() => onShowWeek(day)}
                        >
                          {t('monthMore', count)}
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
              <div class="lanes">
                {segments
                  .filter((segment) => segment.lane < shown)
                  .map((segment) => (
                    <ItemBar
                      key={itemKey(segment.item)}
                      segment={segment}
                      selectedKey={selectedKey}
                    />
                  ))}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
