// Ansicht «Tagesspalten»: sieben Tage nebeneinander, jeder mit seinen Einträgen als Karten.
import type { Item } from '../../core/calendar/types'
import { monthName, weekdayLong } from '../../core/format/format'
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
}

export function DayColumnsView({ firstDayMs, items, nowMs, selectedKey }: Props) {
  const days = Array.from({ length: 7 }, (_, index) => addDays(firstDayMs, index))
  return (
    <div class="board" data-scroll="board">
      {days.map((day) => {
        const list = itemsOnDay(items, day)
        const { events, openTasks } = countDay(list)
        const counts = `${t(events === 1 ? 'countEvent' : 'countEvents', events)}, ${t('countOpen', openTasks)}`
        return (
          <div key={day} class={`dcol${isSameDay(day, nowMs) ? ' today' : ''}`}>
            <div class="dhd" data-drop="day" data-date={isoDate(day)}>
              <b>{weekdayLong(day)}</b>
              <span class="muted">
                {new Date(day).getDate()}. {monthName(day)} · {counts}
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
