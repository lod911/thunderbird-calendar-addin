// Zwischenspeicher der Anzeige: hält die Einträge je Woche und je Kalender vor, damit Blättern
// nicht auf Thunderbird wartet. Er ist nie die Quelle der Wahrheit; nach jeder Meldung von
// Thunderbird wird der betroffene Kalender neu gelesen.
import type { CalendarItems, Item, ItemRef } from '../calendar/types'
import { addDays, startOfWeek } from '../time/week'

export type ItemReader = (
  startMs: number,
  endMs: number,
  calendarIds?: string[],
) => Promise<CalendarItems[]>

type Week = Map<string, Item[]>

/** Mehr Wochen bleiben nicht im Speicher; die entferntesten fallen zuerst weg */
const MAX_WEEKS = 120

export const itemKey = ({ calendarId, id, recurrenceId }: ItemRef): string =>
  `${calendarId}\n${id}\n${recurrenceId ?? ''}`

const overlaps = (item: Item, startMs: number, endMs: number): boolean =>
  item.startMs !== null &&
  item.startMs < endMs &&
  ((item.endMs ?? item.startMs) > startMs || item.startMs >= startMs)

/** Ein laufendes Lesen: die erste und die letzte Woche, die es holt */
interface Running {
  first: number
  last: number
  done: Promise<void>
}

export class ViewCache {
  private readonly weeks = new Map<number, Week>()
  /** Wochen, die seit dem Start wirklich aus Thunderbird gelesen wurden */
  private readonly fresh = new Set<number>()
  private readonly pending = new Map<number, Running>()
  /** Je Woche und Kalender: Nummer der Anfrage, deren Antwort dort liegt */
  private readonly stamps = new Map<string, number>()
  private readonly failed = new Map<string, string>()
  private ticket = 0

  constructor(private readonly read: ItemReader) {}

  private *weekStarts(startMs: number, endMs: number): Generator<number> {
    for (let week = startOfWeek(startMs); week < endMs; week = addDays(week, 7)) yield week
  }

  isLoaded(startMs: number, endMs: number): boolean {
    for (const week of this.weekStarts(startMs, endMs)) if (!this.fresh.has(week)) return false
    return true
  }

  /**
   * Sorgt dafür, dass der Zeitraum gelesen ist; liest nur die Wochen, die fehlen.
   * @param alone Für den sichtbaren Zeitraum: Er wartet nie auf ein laufendes grösseres Lesen
   *   (Monatsleiste, Vorrat), sondern liest seine Wochen für sich.
   */
  async ensure(startMs: number, endMs: number, alone = false): Promise<void> {
    const waits: Promise<void>[] = []
    let span: number[] = []
    const flush = () => {
      const weeks = span
      span = []
      const [first, last] = [weeks[0], weeks.at(-1)]
      if (first === undefined || last === undefined) return
      const running: Running = { first, last, done: Promise.resolve() }
      for (const week of weeks) this.pending.set(week, running)
      running.done = this.load(weeks, first, addDays(last, 7), running)
      waits.push(running.done)
    }
    const firstWeek = startOfWeek(startMs)
    for (const week of this.weekStarts(startMs, endMs)) {
      const running = this.pending.get(week)
      const isJoined = running && (!alone || (running.first >= firstWeek && running.last < endMs))
      if (this.fresh.has(week) || isJoined) {
        flush()
        if (isJoined) waits.push(running.done)
      } else span.push(week)
    }
    flush()
    await Promise.all(waits)
    this.trim(startMs, endMs)
  }

  private async load(
    weeks: number[],
    startMs: number,
    endMs: number,
    running: Running,
  ): Promise<void> {
    const ticket = ++this.ticket
    try {
      const results = await this.read(startMs, endMs)
      const known = new Set(results.map((result) => result.calendarId))
      for (const week of weeks) {
        const stored = this.weeks.get(week)
        // Kalender, die es nicht mehr gibt, stammen aus dem Stand vom letzten Mal
        for (const calendarId of stored?.keys() ?? []) {
          if (!known.has(calendarId)) stored?.delete(calendarId)
        }
        this.fresh.add(week)
      }
      this.store(results, weeks, ticket)
    } finally {
      // Ein Lesen des sichtbaren Zeitraums kann die Woche inzwischen übernommen haben
      for (const week of weeks) if (this.pending.get(week) === running) this.pending.delete(week)
    }
  }

  private store(results: CalendarItems[], weeks: number[], ticket: number): void {
    for (const { calendarId, items, error } of results) {
      if (error) this.failed.set(calendarId, error)
      else this.failed.delete(calendarId)
      for (const week of weeks) {
        const stampKey = `${week}\n${calendarId}`
        if ((this.stamps.get(stampKey) ?? 0) > ticket) continue
        this.stamps.set(stampKey, ticket)
        // Bei einem Fehler bleibt stehen, was zuletzt gelesen wurde
        if (error && this.weeks.get(week)?.has(calendarId)) continue
        const weekEnd = addDays(week, 7)
        this.bucket(week).set(
          calendarId,
          items.filter((item) => overlaps(item, week, weekEnd)),
        )
      }
    }
  }

  private bucket(week: number): Week {
    let stored = this.weeks.get(week)
    if (!stored) {
      stored = new Map()
      this.weeks.set(week, stored)
    }
    return stored
  }

  /** Einträge, die den Zeitraum berühren, jeder nur einmal */
  itemsIn(startMs: number, endMs: number): Item[] {
    const found = new Map<string, Item>()
    for (const week of this.weekStarts(startMs, endMs)) {
      for (const items of this.weeks.get(week)?.values() ?? []) {
        for (const item of items) {
          if (overlaps(item, startMs, endMs)) found.set(itemKey(item), item)
        }
      }
    }
    return [...found.values()]
  }

  /** Der Eintrag mit dieser Kennung, wo immer er im Vorrat liegt */
  find(ref: ItemRef): Item | undefined {
    const key = itemKey(ref)
    for (const stored of this.weeks.values()) {
      const found = stored.get(ref.calendarId)?.find((item) => itemKey(item) === key)
      if (found) return found
    }
    return undefined
  }

  /** Kalender, die sich zuletzt nicht lesen liessen, mit Thunderbirds Meldung */
  errors(): Map<string, string> {
    return new Map(this.failed)
  }

  /** Setzt einen angelegten oder geänderten Eintrag sofort ein, ohne Thunderbird zu fragen */
  put(item: Item): void {
    this.remove(item)
    for (const [week, stored] of this.weeks) {
      if (!overlaps(item, week, addDays(week, 7))) continue
      stored.set(item.calendarId, [...(stored.get(item.calendarId) ?? []), item])
    }
  }

  remove(ref: ItemRef): void {
    const key = itemKey(ref)
    for (const stored of this.weeks.values()) {
      const items = stored.get(ref.calendarId)
      if (items?.some((item) => itemKey(item) === key)) {
        stored.set(
          ref.calendarId,
          items.filter((item) => itemKey(item) !== key),
        )
      }
    }
  }

  /**
   * Liest einen Kalender neu: zuerst den Zeitraum, der gerade zu sehen ist, danach die übrigen
   * Wochen im Speicher.
   */
  async reloadCalendar(
    calendarId: string,
    startMs: number,
    endMs: number,
    onVisible?: () => void,
  ): Promise<void> {
    const ticket = ++this.ticket
    const first = [...this.weekStarts(startMs, endMs)]
    await this.reloadWeeks(calendarId, first, ticket)
    onVisible?.()
    const rest = [...this.weeks.keys()]
      .filter((week) => !first.includes(week))
      .sort((a, b) => a - b)
    await this.reloadWeeks(calendarId, rest, ticket)
  }

  private async reloadWeeks(calendarId: string, weeks: number[], ticket: number): Promise<void> {
    let span: number[] = []
    const spans: number[][] = []
    for (const week of weeks) {
      const last = span.at(-1)
      if (last !== undefined && addDays(last, 7) !== week) {
        spans.push(span)
        span = []
      }
      span.push(week)
    }
    if (span.length > 0) spans.push(span)
    for (const part of spans) {
      const [from, to] = [part[0], part.at(-1)]
      if (from === undefined || to === undefined) continue
      const results = await this.read(from, addDays(to, 7), [calendarId])
      this.store(
        results.filter((result) => result.calendarId === calendarId),
        part,
        ticket,
      )
    }
  }

  dropCalendar(calendarId: string): void {
    for (const stored of this.weeks.values()) stored.delete(calendarId)
    this.failed.delete(calendarId)
  }

  private trim(startMs: number, endMs: number): void {
    if (this.weeks.size <= MAX_WEEKS) return
    const center = (startMs + endMs) / 2
    const farthestFirst = [...this.weeks.keys()].sort(
      (a, b) => Math.abs(b - center) - Math.abs(a - center),
    )
    for (const week of farthestFirst.slice(0, this.weeks.size - MAX_WEEKS)) {
      this.weeks.delete(week)
      this.fresh.delete(week)
    }
  }

  /** Stand eines Zeitraums zum Ablegen in `storage.local` */
  snapshot(startMs: number, endMs: number): CacheSnapshot {
    const weeks: CacheSnapshot['weeks'] = []
    for (const week of this.weekStarts(startMs, endMs)) {
      const stored = this.weeks.get(week)
      if (stored) weeks.push([week, [...stored]])
    }
    return { weeks }
  }

  /** Übernimmt einen abgelegten Stand zum Anzeigen; gelesen wird danach trotzdem */
  restore(snapshot: unknown): void {
    const weeks = (snapshot as CacheSnapshot | null)?.weeks
    if (!Array.isArray(weeks)) return
    for (const entry of weeks) {
      if (!Array.isArray(entry) || typeof entry[0] !== 'number' || !Array.isArray(entry[1]))
        continue
      const [week, calendars] = entry
      if (this.fresh.has(week)) continue
      const valid = calendars.filter(
        (pair): pair is [string, Item[]] =>
          Array.isArray(pair) && typeof pair[0] === 'string' && Array.isArray(pair[1]),
      )
      this.weeks.set(week, new Map(valid))
    }
  }
}

export interface CacheSnapshot {
  weeks: [number, [string, Item[]][]][]
}
