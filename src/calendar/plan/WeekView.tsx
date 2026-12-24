// Ansicht «Woche»: Kopf mit den Tagen, Zeile «ganztägig», Stundenraster.
import { useLayoutEffect, useRef } from 'preact/hooks'
import type { Item } from '../../core/calendar/types'
import { formatMinutes, weekdayShort } from '../../core/format/format'
import { layoutBars } from '../../core/layout/bars'
import { layoutDay } from '../../core/layout/day-grid'
import { isoDate, isSameDay, minutesOfDay } from '../../core/time/days'
import { addDays } from '../../core/time/week'
import { t } from '../app-context'
import { HOUR_PX, ItemBar, ItemBlock, minutesToPx } from './items'

/** Beim Öffnen steht diese Stunde zuoberst */
const FIRST_SHOWN_HOUR = 7

interface Props {
  firstDayMs: number
  dayCount?: number
  items: Item[]
  nowMs: number
  selectedKey: string | null
}

export function Hours() {
  return (
    <div class="tgh" style={{ height: `${24 * HOUR_PX}px` }}>
      {Array.from({ length: 23 }, (_, index) => (
        <span key={index} style={{ top: `${(index + 1) * HOUR_PX}px` }}>
          {formatMinutes((index + 1) * 60)}
        </span>
      ))}
    </div>
  )
}

export function DayColumn({
  dayMs,
  items,
  nowMs,
  selectedKey,
}: Omit<Props, 'firstDayMs'> & { dayMs: number }) {
  const isToday = isSameDay(dayMs, nowMs)
  return (
    <div
      class={`tgc${isToday ? ' today' : ''}`}
      style={{ height: `${24 * HOUR_PX}px` }}
      data-drop="time"
      data-date={isoDate(dayMs)}
    >
      {layoutDay(items, dayMs).map((block) => (
        <ItemBlock
          key={block.item.id + (block.item.recurrenceId ?? '')}
          block={block}
          selectedKey={selectedKey}
        />
      ))}
      {isToday && <div class="now" style={{ top: `${minutesToPx(minutesOfDay(nowMs))}px` }} />}
    </div>
  )
}

export function WeekView({ firstDayMs, dayCount = 7, items, nowMs, selectedKey }: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = FIRST_SHOWN_HOUR * HOUR_PX
  }, [])
  const days = Array.from({ length: dayCount }, (_, index) => addDays(firstDayMs, index))
  return (
    <div class="wk" style={{ '--n': dayCount }}>
      <div class="wkh">
        <div />
        {days.map((day) => (
          <div
            key={day}
            class={`dh${isSameDay(day, nowMs) ? ' today' : ''}`}
            data-drop="day"
            data-date={isoDate(day)}
          >
            {weekdayShort(day)}
            <b>{new Date(day).getDate()}</b>
          </div>
        ))}
      </div>
      <div class="wka">
        <div class="lab">{t('allDay')}</div>
        <div class="ad">
          <div class="adc">
            {days.map((day) => (
              <div key={day} data-drop="allday" data-date={isoDate(day)} />
            ))}
          </div>
          <div class="lanes">
            {layoutBars(items, firstDayMs, dayCount).map((segment) => (
              <ItemBar
                key={segment.item.id + (segment.item.recurrenceId ?? '')}
                segment={segment}
                selectedKey={selectedKey}
              />
            ))}
          </div>
        </div>
      </div>
      <div class="tgs" ref={scroller} data-scroll="time">
        <div class="tg">
          <Hours />
          {days.map((day) => (
            <DayColumn
              key={day}
              dayMs={day}
              items={items}
              nowMs={nowMs}
              selectedKey={selectedKey}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
