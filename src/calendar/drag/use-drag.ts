// Ziehen mit der Maus: Etikett am Zeiger, Rahmen am Ziel, Loslassen meldet das Ziel.
// Während des Ziehens wird direkt am Dokument gezeichnet, damit nichts ruckelt.
import { useEffect, useRef } from 'preact/hooks'
import type { Item, ItemChanges } from '../../core/calendar/types'
import {
  type DropDefaults,
  type DropTarget,
  dropDuration,
  dropLabel,
  overlapping,
  snapMinutes,
} from '../../core/drag/drop-rule'
import { resizeDays, resizeTime } from '../../core/drag/resize-rule'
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
import { HOUR_PX, itemTitle, minutesToPx, timeRange } from '../plan/items'

export interface DragHandlers {
  findItem(key: string): Item | undefined
  /** Die Einträge eines Tages, um Überschneidungen am Ziel zu zeigen */
  itemsOn(dayMs: number): Item[]
  defaults: DropDefaults
  /** Klick ohne Ziehen */
  onOpen(item: Item): void
  onDrop(item: Item, target: DropTarget, grabDays: number): void
  /** Die Dauer wurde am Rand gezogen */
  onResize(item: Item, changes: ItemChanges): void
}

interface Resizing {
  item: Item
  element: HTMLElement
  kind: 'time' | 'days'
  /** Abstand des Zeigers von der Unterkante des Blocks */
  grabY: number
  moved: boolean
  changes: ItemChanges | null
  /** Was vor dem Ziehen am Element stand: Preact kennt nur diesen Stand */
  before: { height: string; gridColumn: string; time: string | null }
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
    let resizing: Resizing | null = null

    /** Der Text der Zeit im Block; geändert wird der Knoten selbst, denn ihn kennt Preact */
    const timeText = (element: HTMLElement) => element.querySelector('.tm')?.firstChild ?? null

    const stop = () => {
      running?.ghost?.remove()
      running?.element.classList.remove('dragged')
      running = null
      if (resizing) {
        const { element, before } = resizing
        element.style.height = before.height
        element.style.gridColumn = before.gridColumn
        const text = timeText(element)
        if (text && before.time !== null) text.nodeValue = before.time
        resizing = null
      }
      document.body.classList.remove('dragging')
      clearMarks()
    }

    function resizeTo(state: Resizing, x: number, y: number): void {
      const { item, element } = state
      if (!isScheduled(item)) return
      clearMarks()
      if (state.kind === 'days') {
        const date = zoneAt(x, y)?.dataset.date
        const rowStart = element.closest('.ad, .mow')?.querySelector<HTMLElement>('[data-date]')
        if (!date || !rowStart?.dataset.date) return
        state.changes = resizeDays(item, parseIsoDate(date))
        const endMs = state.changes?.endMs ?? item.endMs
        const first = Number.parseInt(element.style.gridColumnStart, 10) || 1
        const last = Math.min(7, dayDiff(endMs, parseIsoDate(rowStart.dataset.date)))
        element.style.gridColumn = `${first} / span ${Math.max(1, last - first + 1)}`
        return
      }
      const column = element.closest<HTMLElement>('.tgc')
      if (!column?.dataset.date) return
      const dayMs = parseIsoDate(column.dataset.date)
      const pointer = ((y + state.grabY - column.getBoundingClientRect().top) / HOUR_PX) * 60
      state.changes = resizeTime(item, pointer, dayMs)
      const endMs = state.changes?.endMs ?? item.endMs
      const startMinute = Number(element.dataset.start ?? 0)
      element.style.height = `${minutesToPx((endMs - dayMs) / MINUTE_MS - startMinute) - 1}px`
      const text = timeText(element)
      if (text) text.nodeValue = timeRange({ ...item, endMs })
      const hits = overlapping(
        latest.current.itemsOn(dayMs),
        item,
        Math.max(item.startMs, dayMs),
        endMs,
      )
      const hitKeys = new Set(hits.map(itemKey))
      for (const block of column.querySelectorAll<HTMLElement>('.blk')) {
        if (!hitKeys.has(block.dataset.key ?? '')) continue
        block.classList.add('cf')
        marks.push(block)
      }
    }

    function startResize(handle: HTMLElement, event: PointerEvent): void {
      const element = handle.closest<HTMLElement>('[data-key]')
      const item = element && latest.current.findItem(element.dataset.key ?? '')
      if (!element || !item || item.isReadOnly) return
      event.preventDefault()
      resizing = {
        item,
        element,
        kind: handle.dataset.resize === 'days' ? 'days' : 'time',
        grabY: element.getBoundingClientRect().bottom - event.clientY,
        moved: false,
        changes: null,
        before: {
          height: element.style.height,
          gridColumn: element.style.gridColumn,
          time: timeText(element)?.nodeValue ?? null,
        },
      }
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
      const handle = event.target.closest<HTMLElement>('[data-resize]')
      if (handle) return startResize(handle, event)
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
      if (resizing) {
        resizing.moved = true
        document.body.classList.add('dragging')
        resizeTo(resizing, event.clientX, event.clientY)
        return
      }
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
      if (resizing) {
        const { item, moved, changes } = resizing
        stop()
        if (moved && changes) latest.current.onResize(item, changes)
        return
      }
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
      if (event.key === 'Escape' && (running?.moved || resizing)) stop()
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
