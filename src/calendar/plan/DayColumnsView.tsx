// Ansicht «Tagesspalten»: sieben Tage nebeneinander, jeder mit seinen Einträgen als Karten.
import { useLayoutEffect, useRef } from 'preact/hooks'
import type { Item } from '../../core/calendar/types'
import { formatDayFull, monthName, weekdayLong } from '../../core/format/format'
import { countDay, itemsOnDay } from '../../core/layout/day-list'
import { isoDate, isSameDay } from '../../core/time/days'
import { addDays } from '../../core/time/week'
import { itemKey } from '../../core/view-cache/view-cache'
import { t } from '../app-context'
import { ItemCard } from './ItemCard'

interface Props {
  firstDayMs: number
  items: Item[]
  nowMs: number
  selectedKey: string | null
  /** Das ganze Datum neben dem Wochentag */
  withMonth: boolean
  /** Zählt, wie oft «Heute» gedrückt wurde */
  todayAsked: number
}

export function DayColumnsView({
  firstDayMs,
  items,
  nowMs,
  selectedKey,
  withMonth,
  todayAsked,
}: Props) {
  const board = useRef<HTMLDivElement>(null)
  // In einem schmalen Fenster passen nicht alle Tage; beim Öffnen und nach «Heute» steht die
  // Spalte von heute im Bild. Beim Blättern bleibt die Ansicht, wo sie ist.
  useLayoutEffect(() => {
    const today = board.current?.querySelector('.dcol.today')?.getBoundingClientRect()
    if (!board.current || !today) return
    const shown = board.current.getBoundingClientRect()
    if (today.right > shown.right) board.current.scrollLeft += today.right - shown.right
    else if (today.left < shown.left) board.current.scrollLeft -= shown.left - today.left
  }, [todayAsked])
  const days = Array.from({ length: 7 }, (_, index) => addDays(firstDayMs, index))
  return (
    <div class="board" data-scroll="board" ref={board}>
      {days.map((day) => {
        const list = itemsOnDay(items, day)
        const { events, openTasks } = countDay(list)
        const counts = `${t(events === 1 ? 'countEvent' : 'countEvents', events)}, ${t('countOpen', openTasks)}`
        return (
          <div key={day} class={`dcol${isSameDay(day, nowMs) ? ' today' : ''}`}>
            <div class="dhd" data-drop="day" data-date={isoDate(day)}>
              {withMonth ? (
                <b>
                  {weekdayLong(day)}, <span class="nw">{formatDayFull(day)}</span>
                </b>
              ) : (
                <b>{weekdayLong(day)}</b>
              )}
              <span class="muted">
                {!withMonth && `${new Date(day).getDate()}. ${monthName(day)} · `}
                {counts}
              </span>
            </div>
            <div class="dl" data-drop="daycol" data-date={isoDate(day)}>
              {list.map((item) => (
                <ItemCard key={itemKey(item)} item={item} selectedKey={selectedKey} nowMs={nowMs} />
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}
