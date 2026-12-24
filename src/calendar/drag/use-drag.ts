// Ziehen mit der Maus: Etikett am Zeiger, Rahmen am Ziel, Loslassen meldet das Ziel.
// Während des Ziehens wird direkt am Dokument gezeichnet, damit nichts ruckelt.
import { useEffect, useRef } from 'preact/hooks'
import type { Item } from '../../core/calendar/types'
import {
  type DropDefaults,
  type DropTarget,
  dropDuration,
  dropLabel,
  overlapping,
  snapMinutes,
} from '../../core/drag/drop-rule'
import { formatMinutes } from '../../core/format/format'
import { isScheduled } from '../../core/layout/day-grid'
import {
  atMinutes,
  dayDiff,
  MINUTE_MS,
  MINUTES_PER_DAY,
  parseIsoDate,
  startOfDay,
} from '../../core/time/days'
import { itemKey } from '../../core/view-cache/view-cache'
import { t } from '../app-context'
import { HOUR_PX, itemTitle, minutesToPx } from '../plan/items'

export interface DragHandlers {
  findItem(key: string): Item | undefined
  /** Die Einträge eines Tages, um Überschneidungen am Ziel zu zeigen */
  itemsOn(dayMs: number): Item[]
  defaults: DropDefaults
  /** Klick ohne Ziehen */
  onOpen(item: Item): void
  onDrop(item: Item, target: DropTarget, grabDays: number): void
}

/** Ab so vielen Pixeln gilt eine Bewegung als Ziehen */
const START_PX = 5
/** Was nicht aus dem Raster kommt, hängt mit seiner Oberkante so weit über dem Zeiger */
const LOOSE_TOP_PX = 8
const NOT_DRAGGABLE =
  'button, input, select, textarea, a, [contenteditable], [data-act], [data-resize]'

interface Running {
  item: Item
  element: HTMLElement
  x: number
  y: number
  offsetY: number
  fromGrid: boolean
  grabDays: number
  moved: boolean
  /** Schreibgeschütztes lässt sich nicht ziehen; ein Wackeln ist dann auch kein Klick */
  strayed: boolean
  ghost: HTMLElement | null
  target: DropTarget | null
}

function zoneAt(x: number, y: number): HTMLElement | null {
  const hit = document
    .elementsFromPoint(x, y)
    .find((candidate) => candidate instanceof HTMLElement && candidate.dataset.drop)
  return (hit as HTMLElement | undefined) ?? null
}

export function useDrag(handlers: DragHandlers): void {
  const latest = useRef(handlers)
  latest.current = handlers

  useEffect(() => {
    let running: Running | null = null
    let marks: Element[] = []
    let preview: HTMLElement | null = null

    const clearMarks = () => {
      preview?.remove()
      preview = null
      for (const element of marks) element.classList.remove('dropok', 'cf')
      marks = []
    }
    const stop = () => {
      running?.ghost?.remove()
      running?.element.classList.remove('dragged')
      running = null
      document.body.classList.remove('dragging')
      clearMarks()
    }

    function timeTarget(zone: HTMLElement, state: Running, y: number): DropTarget {
      const { item } = state
      const duration = dropDuration(item)
      const top = zone.getBoundingClientRect().top
      const grabbed = state.fromGrid ? state.offsetY : LOOSE_TOP_PX
      const minute = Math.max(
        0,
        Math.min(MINUTES_PER_DAY - duration, snapMinutes(((y - grabbed - top) / HOUR_PX) * 60)),
      )
      const dayMs = parseIsoDate(zone.dataset.date ?? '')
      const startMs = atMinutes(dayMs, minute)
      const hits = overlapping(
        latest.current.itemsOn(dayMs),
        item,
        startMs,
        startMs + duration * MINUTE_MS,
      )
      const hitKeys = new Set(hits.map(itemKey))
      for (const block of zone.querySelectorAll<HTMLElement>('.blk')) {
        if (!hitKeys.has(block.dataset.key ?? '')) continue
        block.classList.add('cf')
        marks.push(block)
      }
      preview = document.createElement('div')
      preview.className = `pv${hits.length > 0 && item.type === 'event' ? ' bad' : ''}`
      preview.style.top = `${minutesToPx(minute)}px`
      preview.style.height = `${minutesToPx(duration) - 1}px`
      preview.textContent =
        `${formatMinutes(minute)}–${formatMinutes(minute + duration)}` +
        (hits.length > 0 ? t('dragOverlaps', hits.map(itemTitle).join(', ')) : '')
      zone.append(preview)
      return { kind: 'time', dayMs, minute }
    }

    function targetAt(state: Running, x: number, y: number): DropTarget | null {
      const zone = zoneAt(x, y)
      const kind = zone?.dataset.drop
      if (!zone || !kind) return null
      if (kind === 'time') return timeTarget(zone, state, y)
      if (kind === 'backlog' && state.item.type !== 'task') return null
      zone.classList.add('dropok')
      marks.push(zone)
      if (kind === 'backlog' || kind === 'mini') return { kind }
      const dayMs = parseIsoDate(zone.dataset.date ?? '')
      return kind === 'allday' || kind === 'day' || kind === 'daycol' || kind === 'miniday'
        ? { kind, dayMs }
        : null
    }

    const onPointerDown = (event: PointerEvent) => {
      stop()
      if (event.button !== 0 || !(event.target instanceof Element)) return
      if (event.target.closest(NOT_DRAGGABLE)) return
      const element = event.target.closest<HTMLElement>('[data-key]')
      const item = element && latest.current.findItem(element.dataset.key ?? '')
      if (!element || !item) return
      const zoneDate = zoneAt(event.clientX, event.clientY)?.dataset.date
      const grabDays =
        item.isAllDay && isScheduled(item) && zoneDate
          ? Math.max(0, dayDiff(parseIsoDate(zoneDate), startOfDay(item.startMs)))
          : 0
      running = {
        item,
        element,
        x: event.clientX,
        y: event.clientY,
        offsetY: event.clientY - element.getBoundingClientRect().top,
        fromGrid: element.closest('.tgc') !== null,
        grabDays,
        moved: false,
        strayed: false,
        ghost: null,
        target: null,
      }
    }

    const onPointerMove = (event: PointerEvent) => {
      const state = running
      if (!state) return
      if (!state.moved) {
        if (Math.hypot(event.clientX - state.x, event.clientY - state.y) < START_PX) return
        if (state.item.isReadOnly) {
          state.strayed = true
          return
        }
        state.moved = true
        document.body.classList.add('dragging')
        state.ghost = document.createElement('div')
        state.ghost.className = 'ghost'
        document.body.append(state.ghost)
        state.element.classList.add('dragged')
      }
      clearMarks()
      state.target = targetAt(state, event.clientX, event.clientY)
      if (!state.ghost) return
      state.ghost.style.left = `${event.clientX + 18}px`
      state.ghost.style.top = `${event.clientY + 22}px`
      state.ghost.textContent =
        itemTitle(state.item) + dropLabel(state.item, state.target, latest.current.defaults)
    }

    const onPointerUp = () => {
      const state = running
      if (!state) return
      stop()
      if (!state.moved) {
        if (!state.strayed) latest.current.onOpen(state.item)
        return
      }
      if (state.target) latest.current.onDrop(state.item, state.target, state.grabDays)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && running?.moved) stop()
    }

    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('pointermove', onPointerMove)
    document.addEventListener('pointerup', onPointerUp)
    document.addEventListener('pointercancel', stop)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      stop()
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('pointerup', onPointerUp)
      document.removeEventListener('pointercancel', stop)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [])
}
