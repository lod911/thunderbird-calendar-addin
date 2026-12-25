// Ein Eintrag als Block im Stundenraster und als Balken über den Tagen.
import { isWaiting, waitingShort } from '../../core/assign/assign'
import { isTentative } from '../../core/calendar/busy'
import type { Item } from '../../core/calendar/types'
import { describeWhen, formatTime } from '../../core/format/format'
import type { BarSegment } from '../../core/layout/bars'
import { isBar, type TimedBlock } from '../../core/layout/day-grid'
import { itemKey } from '../../core/view-cache/view-cache'
import { useActions, usePendingKey } from '../actions'
import { colorOf, t, useApp } from '../app-context'
import { Icon } from '../icons'

/** Höhe einer Stunde im Raster, wie `--hh` im Stylesheet */
export const HOUR_PX = 44
const MIN_BLOCK_PX = 20

/**
 * Ein Eintrag ist mit der Tastatur erreichbar und öffnet sich wie ein Knopf. Ein echtes
 * `<button>` geht nicht, weil er selbst Knöpfe enthält (Kästchen, Griff für die Dauer).
 */
export const FOCUSABLE = { role: 'button', tabIndex: 0 } as const

export const minutesToPx = (minutes: number) => (minutes / 60) * HOUR_PX

/** Die Zeitspanne eines Eintrags mit Uhrzeit: «08:30–09:30», ohne Dauer nur «08:30» */
export function timeRange(item: Item): string {
  if (item.startMs === null || item.endMs === null) return ''
  const start = formatTime(item.startMs)
  return item.endMs > item.startMs ? `${start}–${formatTime(item.endMs)}` : start
}

export function itemClasses(item: Item, selectedKey: string | null): string {
  return [
    item.type === 'task' ? 'tk' : '',
    item.isCompleted ? 'done' : '',
    item.isReadOnly ? 'ro' : '',
    isTentative(item) ? 'tent' : '',
    itemKey(item) === selectedKey ? 'sel' : '',
  ]
    .filter(Boolean)
    .join(' ')
}

/** Wie `itemClasses`, dazu gestrichelt, solange zu diesem Eintrag noch eine Frage offen ist */
export function useItemClasses(item: Item, selectedKey: string | null): string {
  const isPending = usePendingKey() === itemKey(item)
  return `${itemClasses(item, selectedKey)}${isPending ? ' pend' : ''}`
}

export const itemTitle = (item: Item) => item.title || t('itemUntitled')

/** Hinweis beim Überfahren: Titel, Zeit und ob der Eintrag geschützt ist */
export const itemTooltip = (item: Item) =>
  [
    itemTitle(item),
    describeWhen(item, t),
    isWaiting(item) ? waitingShort(item.waiting, t) : '',
    item.isReadOnly ? t('itemReadOnly') : '',
  ]
    .filter(Boolean)
    .join(' · ')

export function Checkbox({ item }: { item: Item }) {
  const actions = useActions()
  if (item.type !== 'task') return null
  return (
    <button
      type="button"
      class={`cb${item.isCompleted ? ' on' : ''}`}
      data-act="toggle"
      disabled={item.isReadOnly}
      aria-pressed={item.isCompleted}
      onClick={() => void actions.toggleDone(item)}
      aria-label={t(item.isCompleted ? 'taskMarkOpen' : 'taskMarkDone')}
      title={t('taskDone')}
    >
      <Icon name="check" />
    </button>
  )
}

interface WaitingProps {
  item: Item
  /** Ausgeschrieben statt nur als Sanduhr mit Hinweis */
  withText?: boolean
}

/** «wartet auf …» (V172): gedämpft, mit eigenem Symbol; nichts, wenn die Aufgabe nicht wartet */
export function WaitingMark({ item, withText = false }: WaitingProps) {
  if (!isWaiting(item)) return null
  const text = waitingShort(item.waiting, t)
  return withText ? (
    <span class="wait" data-mark="waiting" title={text}>
      <Icon name="wait" />
      <span class="wt">{text}</span>
    </span>
  ) : (
    <span class="lnk" data-mark="waiting" role="img" aria-label={text} title={text}>
      <Icon name="wait" />
    </span>
  )
}

export function Marks({ item, waitingText = false }: { item: Item; waitingText?: boolean }) {
  return (
    <>
      <WaitingMark item={item} withText={waitingText} />
      {item.isReadOnly && (
        <span class="lnk" title={t('itemReadOnly')}>
          <Icon name="lock" />
        </span>
      )}
      {item.isSeries && (
        <span class="lnk" title={t('itemRepeats')}>
          <Icon name="repeat" />
        </span>
      )}
    </>
  )
}

interface Shared {
  selectedKey: string | null
}

export function ItemBlock({ block, selectedKey }: Shared & { block: TimedBlock }) {
  const { store } = useApp()
  const { item, column, columnCount } = block
  const classes = useItemClasses(item, selectedKey)
  const height = Math.max(minutesToPx(block.endMinute - block.startMinute), MIN_BLOCK_PX)
  const size = height < 34 ? 'sh' : height < 62 ? 'md' : ''
  const edges = `${block.continuesBefore ? ' cb4' : ''}${block.continuesAfter ? ' ca' : ''}`
  return (
    <div
      class={`blk ${size} ${classes}${edges}`}
      style={{
        '--c': colorOf(store.calendars, item),
        top: `${minutesToPx(block.startMinute)}px`,
        height: `${height - 1}px`,
        left: `calc(${(column / columnCount) * 100}% + 2px)`,
        width: `calc(${100 / columnCount}% - 4px)`,
      }}
      data-item={item.id}
      data-key={itemKey(item)}
      data-start={block.startMinute}
      data-end={block.endMinute}
      title={itemTooltip(item)}
      {...FOCUSABLE}
    >
      <Checkbox item={item} />
      <div class="bx">
        <span class="bt">{itemTitle(item)}</span>
        <span class="tm">{timeRange(item)}</span>
      </div>
      <Marks item={item} />
      {!item.isReadOnly && !block.continuesAfter && (
        <span class="rz" data-resize="time" title={t('resizeDuration')} />
      )}
    </div>
  )
}

export function ItemBar({ segment, selectedKey }: Shared & { segment: BarSegment }) {
  const { store } = useApp()
  const { item } = segment
  const classes = useItemClasses(item, selectedKey)
  const edges = `${segment.continuesBefore ? ' cl' : ''}${segment.continuesAfter ? ' cr' : ''}`
  const canResize =
    item.isAllDay && item.type === 'event' && !item.isReadOnly && !segment.continuesAfter
  return (
    <div
      class={`bar ${classes}${edges}`}
      style={{
        '--c': colorOf(store.calendars, item),
        gridColumn: `${segment.firstColumn + 1} / span ${segment.lastColumn - segment.firstColumn + 1}`,
        gridRow: `${segment.lane + 1}`,
      }}
      data-item={item.id}
      data-key={itemKey(item)}
      title={itemTooltip(item)}
      {...FOCUSABLE}
    >
      <Checkbox item={item} />
      {!isBar(item) && item.startMs !== null && <span class="tm">{formatTime(item.startMs)}</span>}
      <span class="bt">{itemTitle(item)}</span>
      <Marks item={item} />
      {canResize && <span class="rz rzd" data-resize="days" title={t('resizeDays')} />}
    </div>
  )
}
