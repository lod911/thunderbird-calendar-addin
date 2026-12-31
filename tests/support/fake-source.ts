// Attrappe von calendarData im Speicher: liest, schreibt und meldet Änderungen wie das Experiment.

import { presetOf, untilOf } from '../../src/core/calendar/repeat-rule'
import type {
  Calendar,
  CalendarChange,
  CalendarItems,
  Change,
  Item,
  ItemChanges,
  ItemDraft,
  ItemRef,
  MoveTarget,
  TaskFilter,
  WriteOptions,
} from '../../src/core/calendar/types'
import type { CalendarSource } from '../../src/core/store/calendar-store'
import { itemKey } from '../../src/core/view-cache/view-cache'
import { calendar, item } from './items'

export interface FakeCall {
  name: string
  args: unknown[]
}

export interface FakeSource extends CalendarSource {
  calendars: Calendar[]
  items: Item[]
  calls: FakeCall[]
  /** Die Uhr der Attrappe: Zu dieser Zeit gilt eine Aufgabe als abgehakt */
  now(): number
  /** Der nächste Schreibversuch scheitert mit dieser Meldung */
  failNextWrite(message: string): void
  /** Hält Lesen an, bis `release` aufgerufen wird */
  hold(): () => void
  /**
   * Hält Ändern, Umziehen, Löschen und Anlegen an, bis `release` aufgerufen wird: Thunderbird
   * antwortet erst später. Neue Einträge zeigt es schon vor der Antwort.
   * @param id Nur beim Eintrag mit dieser Kennung; ohne Angabe bei jedem
   */
  holdWrites(id?: string): () => void
  /** Thunderbird ändert etwas von sich aus (Abgleich, alter Kalender) */
  emit(change: Change): void
  emitCalendar(change: CalendarChange): void
  callsOf(name: string): unknown[][]
}

/** Wie das Experiment: Aus der Regel des Dialogs folgen Vorgabe, Ende und «ist eine Serie» */
function withRule(entry: Item): void {
  entry.repeat = presetOf(entry.repeatRule, entry.startMs ?? 0)
  entry.repeatUntilMs = untilOf(entry.repeatRule)
  entry.isSeries = entry.repeatRule !== null
}

export function fakeSource(items: Item[] = [], calendars: Calendar[] = [calendar()]): FakeSource {
  const changeListeners = new Set<(change: Change) => void>()
  const calendarListeners = new Set<(change: CalendarChange) => void>()
  let failure: string | null = null
  let gate: Promise<void> = Promise.resolve()
  let writeGate: { opened: Promise<void>; id: string | undefined } | undefined
  let sequence = 0
  /** Gelöschtes und Ersetztes in der Fassung von vorher, für `restoreItem` */
  const removed = new Map<string, Item>()

  const perCalendar = (ids: string[] | undefined, pick: (i: Item) => boolean): CalendarItems[] =>
    source.calendars
      .filter((c) => !c.isDisabled && (!ids || ids.includes(c.id)))
      .map((c) => ({
        calendarId: c.id,
        // Abbilder wie beim Experiment: Was die Attrappe später ändert, ändert sie nicht beim Leser
        items: source.items.filter((i) => i.calendarId === c.id && pick(i)).map((i) => ({ ...i })),
        durationMs: 1,
        error: null,
      }))
  const record = (name: string, args: unknown[]) => source.calls.push({ name, args })
  const write = () => {
    if (failure === null) return
    const message = failure
    failure = null
    throw new Error(message)
  }
  const isHeld = (id?: string) => writeGate && (!writeGate.id || writeGate.id === id)
  const find = (ref: ItemRef) => {
    const found = source.items.find((i) => itemKey(i) === itemKey(ref))
    if (!found) throw new Error('Der Eintrag wurde nicht gefunden.')
    return found
  }
  const put = (draft: ItemDraft): Item => {
    sequence += 1
    const added = item({ startMs: null, endMs: null, ...draft, id: `neu-${sequence}` })
    if ('repeatRule' in draft) withRule(added)
    source.items.push(added)
    source.emit({ what: 'added', item: added })
    return added
  }

  const source: FakeSource = {
    calendars,
    items,
    calls: [],
    now: Date.now,
    failNextWrite: (message) => {
      failure = message
    },
    hold: () => {
      const { promise, resolve } = Promise.withResolvers<void>()
      gate = promise
      return resolve
    },
    holdWrites: (id) => {
      const { promise, resolve } = Promise.withResolvers<void>()
      writeGate = { opened: promise, id }
      return () => {
        writeGate = undefined
        resolve()
      }
    },
    emit: (change) => {
      for (const listener of changeListeners) listener(change)
    },
    emitCalendar: (change) => {
      for (const listener of calendarListeners) listener(change)
    },
    callsOf: (name) => source.calls.filter((call) => call.name === name).map((call) => call.args),

    listCalendars: async () => {
      record('listCalendars', [])
      return source.calendars
    },
    getItems: async (fromMs, toMs, calendarIds) => {
      record('getItems', calendarIds ? [fromMs, toMs, calendarIds] : [fromMs, toMs])
      await gate
      // Thunderbird rechnet in ganzen Sekunden
      const [startMs, endMs] = [fromMs, toMs].map((ms) => Math.floor(ms / 1000) * 1000) as [
        number,
        number,
      ]
      return perCalendar(
        calendarIds,
        (i) =>
          i.startMs !== null &&
          i.startMs < endMs &&
          ((i.endMs ?? i.startMs) > startMs || i.startMs >= startMs),
      )
    },
    getDoneTasks: async (sinceMs: number) => {
      record('getDoneTasks', [sinceMs])
      await gate
      return perCalendar(
        undefined,
        (i) =>
          i.type === 'task' && i.isCompleted && i.completedMs !== null && i.completedMs >= sinceMs,
      )
    },
    getTasks: async (filter: TaskFilter) => {
      record('getTasks', [filter])
      await gate
      return perCalendar(
        undefined,
        (i) => i.type === 'task' && (filter === 'all' || !i.isCompleted),
      )
    },
    getTaskRows: async () => {
      record('getTaskRows', [])
      await gate
      // Wie das Experiment: je Serie eine Zeile, ihr nächstes offenes Vorkommen, sonst das letzte
      return perCalendar(undefined, (i) => i.type === 'task').map((read) => {
        const rows = new Map<string, Item>()
        for (const task of read.items) {
          const shown = rows.get(task.id)
          if (!shown || shown.isCompleted) rows.set(task.id, task)
        }
        return { ...read, items: [...rows.values()] }
      })
    },
    getLinked: async (linkId: string) => {
      record('getLinked', [linkId])
      await gate
      return perCalendar(undefined, (i) => i.type === 'event' && i.linkId === linkId)
    },
    addItem: async (draft: ItemDraft, options: WriteOptions = {}) => {
      record('addItem', [draft, options])
      write()
      const added = put(draft)
      if (isHeld()) await writeGate?.opened
      return added
    },
    addItems: async (drafts: ItemDraft[], options = {}) => {
      record('addItems', [drafts, options])
      write()
      const added = drafts.map(put)
      if (isHeld()) await writeGate?.opened
      return added
    },
    modifyItem: async (ref: ItemRef, changes: ItemChanges, options: WriteOptions = {}) => {
      record('modifyItem', [ref, changes, options])
      write()
      if (isHeld(ref.id)) await writeGate?.opened
      const found = find(ref)
      const first = source.items.find((i) => i.id === found.id) ?? found
      const seriesBefore = {
        startMs: first.startMs,
        endMs: first.endMs,
        isAllDay: first.isAllDay,
      }
      Object.assign(found, changes)
      if ('repeatRule' in changes) withRule(found)
      // Wie Thunderbird: Mit dem Abhaken steht der Zeitpunkt am Eintrag
      if ('isCompleted' in changes) found.completedMs = changes.isCompleted ? source.now() : null
      source.emit({ what: 'modified', item: found })
      // Wie das Experiment: Gilt die Änderung der ganzen Serie, kommt die Serie zurück
      if (options.scope === 'all' && found.recurrenceId !== null) {
        const { startMs, endMs } = first
        return { ...found, recurrenceId: null, startMs, endMs, seriesBefore }
      }
      return { ...found }
    },
    deleteItem: async (ref: ItemRef, options: WriteOptions = {}) => {
      record('deleteItem', [ref, options])
      write()
      if (isHeld(ref.id)) await writeGate?.opened
      const found = find(ref)
      source.items = source.items.filter((i) => i !== found)
      removed.set(itemKey({ ...found, recurrenceId: null }), found)
      source.emit({ what: 'deleted', item: found })
    },
    moveItem: async (ref: ItemRef, target: MoveTarget, changes: ItemChanges, options = {}) => {
      record('moveItem', [ref, target, changes, options])
      write()
      if (isHeld(ref.id)) await writeGate?.opened
      const found = find(ref)
      const isConverted = target.type !== undefined && target.type !== found.type
      if (isConverted) sequence += 1
      const moved = {
        ...found,
        ...changes,
        ...target,
        id: isConverted ? `neu-${sequence}` : found.id,
        recurrenceId: null,
      }
      source.items = [...source.items.filter((i) => i !== found), moved]
      removed.set(itemKey({ ...found, recurrenceId: null }), found)
      source.emit({ what: 'deleted', item: found })
      source.emit({ what: 'added', item: moved })
      return { ...moved }
    },
    restoreItem: async (ref: ItemRef, replacement?: ItemRef) => {
      record('restoreItem', replacement ? [ref, replacement] : [ref])
      write()
      const original = removed.get(itemKey({ ...ref, recurrenceId: null }))
      if (!original) throw new Error('Der Eintrag wurde nicht gefunden.')
      const stale = replacement && itemKey(replacement)
      source.items = [...source.items.filter((i) => itemKey(i) !== stale), original]
      source.emit({ what: 'added', item: original })
      return { ...original }
    },
    onChange: (listener) => {
      changeListeners.add(listener)
      return () => changeListeners.delete(listener)
    },
    onCalendarChange: (listener) => {
      calendarListeners.add(listener)
      return () => calendarListeners.delete(listener)
    },
  }
  return source
}
