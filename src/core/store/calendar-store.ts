// Speicher des Kalender-Tabs: Kalender, Einträge des sichtbaren Zeitraums samt Vorrat und die
// offenen Aufgaben. Änderungen des Users erscheinen sofort und werden im Hintergrund
// gespeichert; scheitert das Speichern, springt der Eintrag zurück.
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
  NotifyOption,
  TaskFilter,
  WriteOptions,
} from '../calendar/types'
import { dayDiff } from '../time/days'
import { addDays } from '../time/week'
import { type CacheSnapshot, type ItemReader, itemKey, ViewCache } from '../view-cache/view-cache'

/** Was der Speicher von calendarData braucht; in Tests eine Attrappe */
export interface CalendarSource {
  listCalendars(): Promise<Calendar[]>
  getItems: ItemReader
  getTasks(filter: TaskFilter): Promise<CalendarItems[]>
  /** Die seit `sinceMs` abgehakten Aufgaben, gleich wann sie fällig waren */
  getDoneTasks(sinceMs: number): Promise<CalendarItems[]>
  addItem(draft: ItemDraft, options?: WriteOptions): Promise<Item>
  modifyItem(ref: ItemRef, changes: ItemChanges, options?: WriteOptions): Promise<Item>
  deleteItem(ref: ItemRef, options?: WriteOptions): Promise<void>
  moveItem(
    ref: ItemRef,
    target: MoveTarget,
    changes: ItemChanges,
    options?: NotifyOption,
  ): Promise<Item>
  restoreItem(ref: ItemRef, replacement?: ItemRef): Promise<Item>
  onChange(listener: (change: Change) => void): () => void
  onCalendarChange(listener: (change: CalendarChange) => void): () => void
}

/** Stand für den nächsten Start: damit der Tab sofort etwas zeigt */
export interface StartSnapshot {
  calendars: Calendar[]
  tasks: Item[]
  cache: CacheSnapshot
}

export interface StoreOptions {
  /** So lange sammelt der Speicher Meldungen von Thunderbird, bevor er neu liest */
  reloadDelayMs?: number
  now?: () => number
  save?: (snapshot: StartSnapshot) => Promise<void>
}

const toRef = ({ calendarId, id, recurrenceId }: ItemRef): ItemRef => ({
  calendarId,
  id,
  recurrenceId,
})

export class CalendarStore {
  calendars: Calendar[] = []
  /** Zählt bei jeder Änderung hoch; die Oberfläche zeichnet dann neu */
  version = 0

  private readonly cache: ViewCache
  private readonly tasks = new Map<string, Item>()
  /** Abgehakte Aufgaben für den Bereich Heute; geführt erst ab `watchDone` */
  private readonly done = new Map<string, Item>()
  private doneSince: number | null = null
  private readonly listeners = new Set<() => void>()
  private readonly dirty = new Set<string>()
  private readonly unsubscribe: (() => void)[] = []
  private visible: { startMs: number; endMs: number } | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private calendarsChanged = false
  /** Das laufende Lesen des sichtbaren Zeitraums; der Vorrat wartet darauf */
  private showing: Promise<void> = Promise.resolve()
  private readonly reloadDelayMs: number
  private readonly now: () => number
  private readonly save: StoreOptions['save']

  constructor(
    private readonly source: CalendarSource,
    { reloadDelayMs = 50, now = Date.now, save }: StoreOptions = {},
  ) {
    this.cache = new ViewCache((start, end, ids) => source.getItems(start, end, ids))
    this.reloadDelayMs = reloadDelayMs
    this.now = now
    this.save = save
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(): void {
    this.version += 1
    for (const listener of this.listeners) listener()
  }

  /** Übernimmt den Stand vom letzten Mal; `start` liest danach trotzdem alles neu */
  restore(snapshot: unknown): void {
    const stored = snapshot as Partial<StartSnapshot> | null | undefined
    if (!stored || !Array.isArray(stored.calendars) || !Array.isArray(stored.tasks)) return
    this.calendars = stored.calendars
    for (const task of stored.tasks) this.tasks.set(itemKey(task), task)
    this.cache.restore(stored.cache)
    this.emit()
  }

  async start(): Promise<void> {
    this.unsubscribe.push(
      this.source.onChange((change) => this.itemChanged(change)),
      this.source.onCalendarChange((change) => this.calendarChanged(change)),
    )
    await Promise.all([this.readCalendars(), this.readTasks()])
    this.emit()
  }

  stop(): void {
    for (const stop of this.unsubscribe.splice(0)) stop()
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    this.listeners.clear()
  }

  private async readCalendars(): Promise<void> {
    this.calendars = await this.source.listCalendars()
  }

  private async readTasks(): Promise<void> {
    const results = await this.source.getTasks('open')
    this.tasks.clear()
    for (const { items } of results) for (const task of items) this.tasks.set(itemKey(task), task)
  }

  /** Macht den Zeitraum sichtbar und füllt danach den Vorrat davor und danach */
  async show(startMs: number, endMs: number): Promise<void> {
    this.visible = { startMs, endMs }
    if (!this.cache.isLoaded(startMs, endMs)) {
      const reading = this.cache.ensure(startMs, endMs, true)
      this.showing = reading.catch(() => {})
      await reading
    }
    this.emit()
    this.saveStart()
    const days = dayDiff(endMs, startMs)
    this.cache
      .ensure(addDays(startMs, -days), addDays(endMs, days))
      .then(() => this.emit())
      .catch(() => {})
  }

  /** Liest einen Zeitraum in den Vorrat, ohne ihn sichtbar zu machen (Monatsleiste) */
  async preload(startMs: number, endMs: number): Promise<void> {
    // Der sichtbare Zeitraum geht vor, auch wenn er im selben Zug erst nach dem Vorrat verlangt
    // wird: Thunderbird soll zuerst liefern, was der User gerade ansieht.
    await Promise.resolve()
    await this.showing
    if (this.cache.isLoaded(startMs, endMs)) return
    await this.cache.ensure(startMs, endMs)
    this.emit()
  }

  isLoaded(startMs: number, endMs: number): boolean {
    return this.cache.isLoaded(startMs, endMs)
  }

  itemsIn(startMs: number, endMs: number): Item[] {
    return this.cache.itemsIn(startMs, endMs)
  }

  /** Der heutige Stand eines Eintrags: aus dem Vorrat oder aus den offenen Aufgaben */
  find(ref: ItemRef): Item | undefined {
    return this.cache.find(ref) ?? this.tasks.get(itemKey(ref))
  }

  /** Alle offenen Aufgaben, auch die ungeplanten und die überfälligen */
  openTasks(): Item[] {
    return [...this.tasks.values()]
  }

  /** Für den Bereich Heute: liest die seit `sinceMs` abgehakten Aufgaben und führt sie nach */
  async watchDone(sinceMs: number): Promise<void> {
    this.doneSince = sinceMs
    await this.readDone()
    this.emit()
  }

  /** Die abgehakten Aufgaben seit `watchDone`; leer, solange niemand danach gefragt hat */
  doneTasks(): Item[] {
    return [...this.done.values()]
  }

  private async readDone(): Promise<void> {
    if (this.doneSince === null) return
    const results = await this.source.getDoneTasks(this.doneSince)
    this.done.clear()
    for (const { items } of results) for (const task of items) this.done.set(itemKey(task), task)
  }

  /** Offene Aufgaben und, sobald danach gefragt wurde, die abgehakten */
  private track(item: Item, isGone = false): void {
    const key = itemKey(item)
    const isTask = item.type === 'task' && !isGone
    if (isTask && !item.isCompleted) this.tasks.set(key, item)
    else this.tasks.delete(key)
    if (isTask && item.isCompleted && this.doneSince !== null) this.done.set(key, item)
    else this.done.delete(key)
  }

  failedCalendars(): string[] {
    return [...this.cache.errors().keys()]
  }

  calendar(calendarId: string): Calendar | undefined {
    return this.calendars.find((candidate) => candidate.id === calendarId)
  }

  private saveStart(): void {
    const { visible, save } = this
    const now = this.now()
    if (!save || !visible || now < visible.startMs || now >= visible.endMs) return
    save({
      calendars: this.calendars,
      tasks: this.openTasks(),
      cache: this.cache.snapshot(visible.startMs, visible.endMs),
    }).catch(() => {})
  }

  private apply(item: Item): void {
    this.cache.put(item)
    this.track(item)
  }

  private forget(item: Item): void {
    this.cache.remove(item)
    this.track(item, true)
  }

  /** Ändert sofort in der Anzeige und speichert dann; bei einem Fehler gilt wieder der alte Stand */
  async modify(item: Item, changes: ItemChanges, options: WriteOptions = {}): Promise<Item> {
    // Mit dem Abhaken steht der Zeitpunkt am Eintrag, wie Thunderbird ihn gleich setzen wird
    const done =
      'isCompleted' in changes ? { completedMs: changes.isCompleted ? this.now() : null } : {}
    this.apply({ ...item, ...changes, ...done })
    this.emit()
    try {
      const saved = await this.source.modifyItem(toRef(item), changes, options)
      // Bei «alle Vorkommen» kommt die ganze Serie zurück; die Vorkommen liest die Meldung neu
      if (itemKey(saved) === itemKey(item)) {
        this.apply(saved)
        this.emit()
      }
      return saved
    } catch (error) {
      this.apply(item)
      this.emit()
      throw error
    }
  }

  async add(draft: ItemDraft, options: WriteOptions = {}): Promise<Item> {
    const saved = await this.source.addItem(draft, options)
    this.apply(saved)
    this.emit()
    return saved
  }

  async remove(item: Item, options: WriteOptions = {}): Promise<void> {
    this.forget(item)
    this.emit()
    try {
      await this.source.deleteItem(toRef(item), options)
    } catch (error) {
      this.apply(item)
      this.emit()
      throw error
    }
  }

  /** Die Vorkommen einer Serie liest die Meldung von Thunderbird neu; ein einzelner Eintrag steht sofort da */
  private applySaved(saved: Item): void {
    if (!saved.isSeries) this.apply(saved)
    this.emit()
  }

  /** In einen anderen Kalender, in die andere Art oder beides; `changes` gehen im selben Zug mit */
  async move(
    item: Item,
    target: MoveTarget,
    changes: ItemChanges,
    options: NotifyOption = {},
  ): Promise<Item> {
    const saved = await this.source.moveItem(toRef(item), target, changes, options)
    this.forget(item)
    this.applySaved(saved)
    return saved
  }

  /**
   * Holt die Fassung von vor dem Löschen, Umziehen oder Umwandeln zurück («Rückgängig»).
   * @param replacement Was an die Stelle des Eintrags getreten ist; es verschwindet
   */
  async bringBack(item: Item, replacement?: Item): Promise<Item> {
    const saved = await this.source.restoreItem(toRef(item), replacement && toRef(replacement))
    if (replacement) this.forget(replacement)
    this.applySaved(saved)
    return saved
  }

  private itemChanged({ what, item }: Change): void {
    this.track(item, what === 'deleted')
    this.scheduleReload(item.calendarId)
  }

  private calendarChanged({ what, calendarId }: CalendarChange): void {
    this.calendarsChanged = true
    if (what === 'removed') {
      this.cache.dropCalendar(calendarId)
      this.dirty.delete(calendarId)
      for (const list of [this.tasks, this.done])
        for (const [key, task] of list) if (task.calendarId === calendarId) list.delete(key)
      this.scheduleReload()
    } else this.scheduleReload(calendarId)
  }

  private scheduleReload(calendarId?: string): void {
    if (calendarId) this.dirty.add(calendarId)
    this.timer ??= setTimeout(() => {
      this.timer = null
      this.reload().catch(() => {})
    }, this.reloadDelayMs)
  }

  private async reload(): Promise<void> {
    const calendarIds = [...this.dirty]
    this.dirty.clear()
    if (this.calendarsChanged) {
      this.calendarsChanged = false
      await Promise.all([this.readCalendars(), this.readTasks(), this.readDone()])
    }
    this.emit()
    const { visible } = this
    if (!visible) return
    await Promise.all(
      calendarIds.map((calendarId) =>
        this.cache.reloadCalendar(calendarId, visible.startMs, visible.endMs, () => {
          this.emit()
          this.saveStart()
        }),
      ),
    )
    this.emit()
  }
}
