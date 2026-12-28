// Ansicht «Woche»: Kopf mit den Tagen, Zeile «ganztägig», Stundenraster.
import { useLayoutEffect, useRef } from 'preact/hooks'
import type { Item } from '../../core/calendar/types'
import { type FreeWindow, freeGaps } from '../../core/find-time/gaps'
import { formatMinutes } from '../../core/format/format'
import { layoutBars } from '../../core/layout/bars'
import { layoutDay } from '../../core/layout/day-grid'
import { isoDate, isSameDay, minutesOfDay, startOfDay } from '../../core/time/days'
import { addDays } from '../../core/time/week'
import { itemKey } from '../../core/view-cache/view-cache'
import { t } from '../app-context'
import { DayHead } from './DayHead'
import { HOUR_PX, ItemBar, ItemBlock, minutesToPx } from './items'

/** Beim Öffnen steht diese Stunde zuoberst */
const FIRST_SHOWN_HOUR = 7
/** Die Beschriftung der Stunde sitzt mittig auf ihrer Linie: So viel darüber bleibt sichtbar */
const HOUR_LABEL_ROOM_PX = 10

interface Props {
  firstDayMs: number
  dayCount?: number
  items: Item[]
  nowMs: number
  selectedKey: string | null
  /** Das ganze Datum statt der Zahl; das Overlay «Wann?» bleibt bei der Zahl */
  withMonth?: boolean
  /** Overlay «Wann?»: freie Zeit in diesem Fenster grün zeigen */
  free?: Free
}

/** `exceptKey`: Der Eintrag, der gerade gesetzt wird, belegt selbst keine Zeit */
export type Free = FreeWindow & { exceptKey?: string }

/** Freie Zeit gibt es von heute an und von Montag bis Freitag */
function FreeGaps({
  items,
  dayMs,
  nowMs,
  free,
}: Pick<Props, 'items' | 'nowMs'> & {
  dayMs: number
  free: Free
}) {
  const weekday = new Date(dayMs).getDay()
  if (dayMs < startOfDay(nowMs) || weekday === 0 || weekday === 6) return null
  const others = items.filter((item) => itemKey(item) !== free.exceptKey)
  return (
    <>
      {freeGaps(others, dayMs, free).map((gap) => (
        <div
          key={gap.startMinute}
          class="gap"
          style={{
            top: `${minutesToPx(gap.startMinute) + 1}px`,
            height: `${minutesToPx(gap.endMinute - gap.startMinute) - 2}px`,
            paddingTop: `${minutesToPx((gap.labelMinute ?? gap.startMinute) - gap.startMinute) + 2}px`,
          }}
        >
          {gap.labelMinute !== null &&
            t('pickFree', formatMinutes(gap.startMinute), formatMinutes(gap.endMinute))}
        </div>
      ))}
    </>
  )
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
  free,
}: Omit<Props, 'firstDayMs'> & { dayMs: number }) {
  const isToday = isSameDay(dayMs, nowMs)
  return (
    <div
      class={`tgc${isToday ? ' today' : ''}`}
      style={{ height: `${24 * HOUR_PX}px` }}
      data-drop="time"
      data-date={isoDate(dayMs)}
    >
      {free && <FreeGaps items={items} dayMs={dayMs} nowMs={nowMs} free={free} />}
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

export function WeekView({
  firstDayMs,
  dayCount = 7,
  items,
  nowMs,
  selectedKey,
  withMonth = false,
  free,
}: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (scroller.current) {
      scroller.current.scrollTop = FIRST_SHOWN_HOUR * HOUR_PX - HOUR_LABEL_ROOM_PX
    }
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
            <DayHead dayMs={day} withMonth={withMonth} />
          </div>
        ))}
      </div>
      <div class="wka">
        <div class="lab">{t('allDay')}</div>
        <div class="ad">
          <div class="adc">
            {days.map((day) => (
              <div
                key={day}
                class={isSameDay(day, nowMs) ? 'today' : undefined}
                data-drop="allday"
                data-date={isoDate(day)}
              />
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
              free={free}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
