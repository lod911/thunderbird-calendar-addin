// Ein Eintrag als Karte: in den Tagesspalten und in der Aufgabenliste.
import type { Item } from '../../core/calendar/types'
import { formatDateShort, formatDuration, formatTime } from '../../core/format/format'
import { isBar } from '../../core/layout/day-grid'
import { isOverdue } from '../../core/layout/day-list'
import { MINUTE_MS } from '../../core/time/days'
import { itemKey } from '../../core/view-cache/view-cache'
import { colorOf, t, useApp } from '../app-context'
import {
  Checkbox,
  FOCUSABLE,
  itemTitle,
  itemTooltip,
  Marks,
  timeRange,
  useItemClasses,
} from './items'

/** Was unter dem Titel steht: «ganztägig», «16:00–17:00», bei Aufgaben «11:00 · 15 Min» */
export function cardTime(item: Item): string {
  if (item.startMs === null || item.endMs === null) return ''
  if (item.isAllDay || isBar(item)) return item.isAllDay ? t('allDay') : timeRange(item)
  if (item.type === 'event') return timeRange(item)
  const minutes = Math.round((item.endMs - item.startMs) / MINUTE_MS)
  const start = formatTime(item.startMs)
  return minutes > 0 ? `${start} · ${formatDuration(minutes)}` : start
}

interface Props {
  item: Item
  selectedKey: string | null
  nowMs: number
  /** In der Aufgabenliste steht der Tag dabei, in den Tagesspalten steht er über der Spalte */
  showDate?: boolean
}

export function ItemCard({ item, selectedKey, nowMs, showDate = false }: Props) {
  const { store } = useApp()
  const classes = useItemClasses(item, selectedKey)
  const color = colorOf(store.calendars, item)
  const late = isOverdue(item, nowMs)
  const time = cardTime(item)
  return (
    <div
      class={`card ${classes}`}
      style={{ '--c': color }}
      data-item={item.id}
      data-key={itemKey(item)}
      title={itemTooltip(item)}
      {...FOCUSABLE}
    >
      <Checkbox item={item} />
      <div class="ct">
        <span class="bt">{itemTitle(item)}</span>
        <div class="meta">
          {item.type === 'event' && <span class="dot" />}
          {(time || late) && (
            <span class={`tm${late ? ' late' : ''}`}>
              {showDate && item.startMs !== null ? `${formatDateShort(item.startMs)}, ` : ''}
              {time}
            </span>
          )}
          {item.type === 'task' && (
            <span class="cal">
              <span class="dot" />
              {store.calendar(item.calendarId)?.name ?? ''}
            </span>
          )}
          <Marks item={item} waitingText />
        </div>
      </div>
    </div>
  )
}
