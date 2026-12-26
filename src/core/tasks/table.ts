// Die Tabelle des Tabs «Linus-Aufgaben»: was in den Spalten steht, welche Aufgaben zur Ansicht
// passen, wie sie sortiert und gruppiert sind. Reine Logik; gezeichnet wird anderswo.
import { waitingNames } from '../assign/assign'
import { describeRule } from '../calendar/repeat-rule'
import type { Calendar, Item } from '../calendar/types'
import { formatDateNumeric, formatDayNumeric, formatTime, type Translate } from '../format/format'
import { isOverdue } from '../layout/day-list'
import { repeatLabel } from '../panel/options'
import { fold, RANK, rankText } from '../search/fuzzy'
import { matchRanges, type TextRange } from '../search/highlight'
import { dayDiff, parseIsoDate, startOfDay } from '../time/days'
import { addDays } from '../time/week'
import {
  type ColumnId,
  effective,
  type Flag,
  SIDE_VIEWS,
  type SideChoice,
  type SideView,
  type TaskView,
  visibleColumns,
} from './task-view'

export interface TableContext {
  nowMs: number
  calendars: Calendar[]
  t: Translate
}

/** Fällig ist eine Aufgabe an ihrem Ende; hat sie nur einen Beginn, dann dort */
export const dueOf = (task: Item): number | null => task.endMs ?? task.startMs

/**
 * Überfällig nach derselben Regel wie in «Planen» und «Heute», gemessen an der Fälligkeit: ab
 * dem Tag danach, mit Uhrzeit schon nach dieser.
 */
export const isLate = (task: Item, nowMs: number): boolean =>
  isOverdue({ ...task, startMs: dueOf(task) }, nowMs)

/** Stufen der Fälligkeit, in der Reihenfolge der Gruppen */
export const BUCKETS = [
  'overdue',
  'today',
  'tomorrow',
  'thisWeek',
  'nextWeek',
  'later',
  'none',
  'done',
] as const
export type Bucket = (typeof BUCKETS)[number]

export function bucketOf(task: Item, nowMs: number): Bucket {
  if (task.isCompleted) return 'done'
  const due = dueOf(task)
  if (due === null) return 'none'
  if (isLate(task, nowMs)) return 'overdue'
  const days = dayDiff(due, nowMs)
  if (days <= 0) return 'today'
  if (days === 1) return 'tomorrow'
  // Die Woche endet am Sonntag
  const untilSunday = 6 - ((new Date(nowMs).getDay() + 6) % 7)
  if (days <= untilSunday) return 'thisWeek'
  return days <= untilSunday + 7 ? 'nextWeek' : 'later'
}

export const STATUSES = ['open', 'started', 'done'] as const
export type Status = (typeof STATUSES)[number]

export const statusOf = (task: Item): Status =>
  task.isCompleted ? 'done' : task.percentComplete > 0 ? 'started' : 'open'

const capital = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`
export const bucketLabel = (bucket: Bucket, t: Translate): string =>
  t(`tasksBucket${capital(bucket)}`)
const statusLabel = (status: Status, t: Translate): string => t(`tasksStatus${capital(status)}`)

type ColumnType = 'text' | 'date' | 'number'

interface ColumnDef {
  type: ColumnType
  /** Standardbreite in Pixeln */
  width: number
  /** Wert zum Sortieren; `null` und leer stehen immer zuletzt */
  raw(task: Item, context: TableContext): string | number | null
  /** Anzeige; sie gilt auch für Suche, Filter und Gruppen ohne eigene Stufen */
  text(task: Item, context: TableContext): string
  /** Eigene Stufen der Gruppierung, in dieser Reihenfolge */
  group?: {
    keys: readonly string[]
    key(task: Item, context: TableContext): string
    label(key: string, t: Translate): string
  }
}

const dateText = (ms: number | null, withTime = false): string =>
  ms === null
    ? ''
    : withTime
      ? `${formatDateNumeric(ms)}, ${formatTime(ms)}`
      : formatDateNumeric(ms)

const calendarName = (task: Item, { calendars }: TableContext): string =>
  calendars.find((calendar) => calendar.id === task.calendarId)?.name ?? ''

function repeatText(task: Item, t: Translate): string {
  if (!task.isSeries) return ''
  if (!task.repeatRule) return repeatLabel('custom', t)
  return describeRule(task.repeatRule, task.startMs ?? dueOf(task) ?? 0, t)
}

const mailText = (task: Item, t: Translate): string =>
  task.mail ? task.mail.excerpt?.subject || t('tasksMailLinked') : ''

const sameText = (text: ColumnDef['text']): Pick<ColumnDef, 'raw' | 'text'> => ({ raw: text, text })

/** Die Standardbreiten haben neben der Seitenleiste bei 1440 Pixeln ohne Querrollen Platz */
const COLUMNS: Record<ColumnId, ColumnDef> = {
  title: { type: 'text', width: 234, ...sameText((task) => task.title) },
  due: {
    type: 'date',
    width: 159,
    raw: dueOf,
    text: (task) => dateText(dueOf(task), !task.isAllDay),
    group: {
      keys: BUCKETS,
      key: (task, { nowMs }) => bucketOf(task, nowMs),
      label: (key, t) => bucketLabel(key as Bucket, t),
    },
  },
  calendar: { type: 'text', width: 88, ...sameText(calendarName) },
  status: {
    type: 'text',
    width: 102,
    raw: (task) => STATUSES.indexOf(statusOf(task)),
    text: (task, { t }) => statusLabel(statusOf(task), t),
    group: {
      keys: STATUSES,
      key: statusOf,
      label: (key, t) => statusLabel(key as Status, t),
    },
  },
  percent: {
    type: 'number',
    width: 112,
    raw: (task) => task.percentComplete,
    text: (task, { t }) => t('tasksPercent', task.percentComplete),
  },
  repeat: { type: 'text', width: 172, ...sameText((task, { t }) => repeatText(task, t)) },
  waiting: {
    type: 'text',
    width: 128,
    ...sameText((task) => (task.waiting ? waitingNames(task.waiting) : '')),
  },
  mail: { type: 'text', width: 170, ...sameText((task, { t }) => mailText(task, t)) },
  reminder: {
    type: 'text',
    width: 115,
    ...sameText((task, { t }) => (task.reminders.length > 0 ? t('tasksYes') : '')),
  },
  done: {
    type: 'date',
    width: 140,
    raw: (task) => task.completedMs,
    text: (task) => dateText(task.completedMs),
  },
  modified: {
    type: 'date',
    width: 122,
    raw: (task) => task.lastModifiedMs,
    text: (task) => dateText(task.lastModifiedMs),
  },
}

export const columnType = (id: ColumnId): ColumnType => COLUMNS[id].type
export const defaultWidth = (id: ColumnId): number => COLUMNS[id].width
export const columnTitle = (id: ColumnId, t: Translate): string => t(`tasksCol${capital(id)}`)

/** Was in der Zelle steht */
export const cellText = (id: ColumnId, task: Item, context: TableContext): string =>
  COLUMNS[id].text(task, context)

const VIEW_TESTS: Record<SideView, (task: Item, nowMs: number) => boolean> = {
  all: () => true,
  open: (task) => !task.isCompleted,
  today: (task, nowMs) => {
    const due = dueOf(task)
    return !task.isCompleted && due !== null && dayDiff(due, nowMs) === 0
  },
  week: (task, nowMs) => {
    const due = dueOf(task)
    if (task.isCompleted || due === null) return false
    const days = dayDiff(due, nowMs)
    return days >= 0 && days < 7
  },
  late: isLate,
  nodate: (task) => !task.isCompleted && dueOf(task) === null,
  wait: (task) => !task.isCompleted && task.waiting !== null,
  done: (task) => task.isCompleted,
}

const FLAG_TESTS: Record<Flag, (task: Item) => boolean> = {
  mail: (task) => task.mail !== null,
  repeat: (task) => task.isSeries,
  reminder: (task) => task.reminders.length > 0,
  started: (task) => task.percentComplete > 0 && task.percentComplete < 100,
}

/** Kalender, Zeitraum und Merkmale der Seitenleiste; die Ansicht selbst prüft `VIEW_TESTS` */
function passesSide(task: Item, side: SideChoice): boolean {
  if (side.hiddenCalendarIds.includes(task.calendarId)) return false
  if (side.from !== '' || side.to !== '') {
    const due = dueOf(task)
    if (due === null) return false
    if (side.from !== '' && startOfDay(due) < parseIsoDate(side.from)) return false
    if (side.to !== '' && startOfDay(due) > parseIsoDate(side.to)) return false
  }
  return side.flags.every((flag) => FLAG_TESTS[flag](task))
}

const wordsOf = (query: string): string[] => query.trim().split(/\s+/).filter(Boolean)

/** Textspalten unscharf; Datum und Zahl nur zusammenhängend, so wie sie dastehen */
const matchesWord = (text: string, word: string, type: ColumnType): boolean =>
  type === 'text' ? rankText(text, word) > RANK.none : fold(text).includes(fold(word))

function passes(task: Item, view: TaskView, columns: ColumnId[], context: TableContext): boolean {
  if (!passesSide(task, view.side)) return false
  for (const [id, query] of Object.entries(view.filter) as [ColumnId, string][]) {
    const text = cellText(id, task, context)
    if (!wordsOf(query).every((word) => matchesWord(text, word, COLUMNS[id].type))) return false
  }
  const words = wordsOf(view.search)
  if (words.length === 0) return true
  const texts = columns.map((id) => [cellText(id, task, context), COLUMNS[id].type] as const)
  return words.every((word) => texts.some(([text, type]) => matchesWord(text, word, type)))
}

/** Die Stücke der Zelle, die zu Suche und Spaltenfilter passen */
export function cellMarks(
  id: ColumnId,
  task: Item,
  view: TaskView,
  context: TableContext,
): TextRange[] {
  const shown = effective(view)
  const words = [...wordsOf(shown.search), ...wordsOf(shown.filter[id] ?? '')]
  if (words.length === 0) return []
  const text = cellText(id, task, context)
  const { type } = COLUMNS[id]
  if (type === 'text') {
    const found = words.filter((word) => rankText(text, word) > RANK.none)
    return found.length > 0 ? matchRanges(text, found.join(' ')) : []
  }
  // Datum und Zahl bestehen aus Zeichen, die beim Falten ihre Stelle behalten
  const hay = fold(text)
  const ranges: TextRange[] = []
  for (const word of words.map(fold)) {
    for (let at = hay.indexOf(word); at !== -1; at = hay.indexOf(word, at + word.length)) {
      ranges.push([at, at + word.length])
    }
  }
  ranges.sort((a, b) => a[0] - b[0])
  const merged: TextRange[] = []
  for (const [from, to] of ranges) {
    const last = merged.at(-1)
    if (last && from <= last[1]) last[1] = Math.max(last[1], to)
    else merged.push([from, to])
  }
  return merged
}

const TEXT = new Intl.Collator('de-CH', { numeric: true, sensitivity: 'base' })
const isEmpty = (value: unknown): boolean => value === null || value === undefined || value === ''

function sorted(tasks: Item[], view: TaskView, context: TableContext): Item[] {
  // Gruppenspalten ohne eigene Stufen zuerst aufsteigend, damit ihre Gruppen geordnet erscheinen
  const own = new Set(view.sort.map((step) => step.id))
  const order = [
    ...view.group
      .filter((id) => !own.has(id) && !COLUMNS[id].group)
      .map((id) => ({ id, desc: false })),
    ...view.sort,
  ]
  return [...tasks].sort((a, b) => {
    for (const { id, desc } of order) {
      const column = COLUMNS[id]
      const [x, y] = [column.raw(a, context), column.raw(b, context)]
      if (isEmpty(x) || isEmpty(y)) {
        if (isEmpty(x) !== isEmpty(y)) return Number(isEmpty(x)) - Number(isEmpty(y))
        continue
      }
      const result =
        typeof x === 'string' || typeof y === 'string'
          ? TEXT.compare(String(x), String(y))
          : Number(x) - Number(y)
      if (result !== 0) return desc ? -result : result
    }
    return TEXT.compare(a.title, b.title) || TEXT.compare(a.id, b.id)
  })
}

export interface GroupRow {
  kind: 'group'
  /** Eindeutig über alle Ebenen: `calendar:Arbeit>status:open` */
  path: string
  level: number
  columnId: ColumnId
  /** Name der Spalte, nach der gruppiert ist */
  title: string
  label: string
  count: number
  isClosed: boolean
  /** Die Gruppe «Überfällig» */
  isLate: boolean
}

export interface TaskRow {
  kind: 'task'
  task: Item
}

export type TableRow = GroupRow | TaskRow

function grouped(
  tasks: Item[],
  view: TaskView,
  context: TableContext,
  paths: string[],
  level = 0,
  parent = '',
): TableRow[] {
  const id = view.group[level]
  if (id === undefined) return tasks.map((task) => ({ kind: 'task', task }))
  const column = COLUMNS[id]
  const parts = new Map<string, Item[]>()
  for (const task of tasks) {
    const key = column.group ? column.group.key(task, context) : column.text(task, context)
    const list = parts.get(key)
    if (list) list.push(task)
    else parts.set(key, [task])
  }
  let keys = [...parts.keys()]
  if (column.group) {
    const { keys: ranks } = column.group
    keys.sort((a, b) => ranks.indexOf(a) - ranks.indexOf(b))
    if (view.sort.find((step) => step.id === id)?.desc) keys.reverse()
  } else {
    // Ohne Wert zuletzt, auch wenn die Zeilen anders sortiert sind
    keys = [...keys.filter((key) => key !== ''), ...keys.filter((key) => key === '')]
  }
  return keys.flatMap((key) => {
    const list = parts.get(key) ?? []
    const path = `${parent}${parent ? '>' : ''}${id}:${key}`
    paths.push(path)
    const isClosed = view.collapsed.includes(path)
    const group: GroupRow = {
      kind: 'group',
      path,
      level,
      columnId: id,
      title: columnTitle(id, context.t),
      label: column.group ? column.group.label(key, context.t) : key || context.t('tasksGroupNone'),
      count: list.length,
      isClosed,
      isLate: id === 'due' && key === 'overdue',
    }
    // Auch unter einer zugeklappten Gruppe liegen Pfade, die «Alle zuklappen» kennen muss
    const below = grouped(list, view, context, paths, level + 1, path)
    return isClosed ? [group] : [group, ...below]
  })
}

export interface Table {
  rows: TableRow[]
  /** Die Aufgaben der Tabelle in ihrer Reihenfolge, auch die unter zugeklappten Gruppen */
  tasks: Item[]
  /** So viele Aufgaben zeigt die Tabelle */
  count: number
  /** So viele hätte die gewählte Ansicht ohne Suche und Filter */
  scopeCount: number
  lateCount: number
  /** Je Ansicht der Seitenleiste, gezählt mit Suche und allen übrigen Filtern */
  viewCounts: Record<SideView, number>
  /** Die Pfade aller Gruppen, für «Alle zuklappen» */
  groupPaths: string[]
}

export function buildTable(all: Item[], stored: TaskView, context: TableContext): Table {
  const view = effective(stored)
  const columns = visibleColumns(view)
  const { nowMs } = context
  const rest = all.filter((task) => passes(task, view, columns, context))
  const inView = VIEW_TESTS[view.side.view]
  const tasks = sorted(
    rest.filter((task) => inView(task, nowMs)),
    view,
    context,
  )
  const groupPaths: string[] = []
  const viewCounts = Object.fromEntries(
    SIDE_VIEWS.map((id) => [id, rest.filter((task) => VIEW_TESTS[id](task, nowMs)).length]),
  ) as Record<SideView, number>
  return {
    rows: grouped(tasks, view, context, groupPaths),
    tasks,
    count: tasks.length,
    scopeCount: all.filter((task) => inView(task, nowMs)).length,
    lateCount: tasks.filter((task) => isLate(task, nowMs)).length,
    viewCounts,
    groupPaths,
  }
}

export const flagLabel = (flag: Flag, t: Translate, isShort = false): string =>
  t(`tasksFlag${capital(flag)}${isShort ? 'Short' : ''}`)

export const sideViewLabel = (view: SideView, t: Translate): string =>
  t(`tasksView${capital(view)}`)

/** «ab 14.01.2027 bis 20.01.2027», «bis 12.01.2027»; leer ohne Zeitraum */
export function rangeText({ from, to }: Pick<SideChoice, 'from' | 'to'>, t: Translate): string {
  return [
    from && t('tasksRangeFromOnly', formatDayNumeric(parseIsoDate(from))),
    to && t('tasksRangeToOnly', formatDayNumeric(parseIsoDate(to))),
  ]
    .filter(Boolean)
    .join(' ')
}

/** Was gerade filtert, in Worten für die Filterleiste */
export function filterParts(stored: TaskView, { calendars, t }: TableContext): string[] {
  const view = effective(stored)
  const { side } = view
  const parts: string[] = []
  if (view.search.trim() !== '') parts.push(t('tasksFilterSearch', view.search.trim()))
  for (const [id, query] of Object.entries(view.filter) as [ColumnId, string][]) {
    parts.push(t('tasksFilterColumn', columnTitle(id, t), query))
  }
  if (side.hiddenCalendarIds.length > 0) {
    const names = taskCalendars(calendars)
      .filter((calendar) => !side.hiddenCalendarIds.includes(calendar.id))
      .map((calendar) => calendar.name)
    parts.push(t('tasksFilterCalendars', names.join(', ') || t('tasksFilterNoCalendar')))
  }
  if (side.from !== '' || side.to !== '') parts.push(t('tasksFilterDue', rangeText(side, t)))
  if (side.flags.length > 0) {
    parts.push(t('tasksFilterFlags', side.flags.map((flag) => flagLabel(flag, t, true)).join(', ')))
  }
  return parts
}

/** Die Kalender, die Aufgaben führen können und eingeschaltet sind */
export const taskCalendars = (calendars: Calendar[]): Calendar[] =>
  calendars.filter((calendar) => calendar.supportsTasks && !calendar.isDisabled)

/** So viele offene Aufgaben sind an diesem Tag fällig: für das Overlay des Zeitraums */
export const dueCount = (tasks: Item[], dayMs: number): number => {
  const [start, end] = [startOfDay(dayMs), addDays(startOfDay(dayMs), 1)]
  return tasks.filter((task) => {
    const due = dueOf(task)
    return !task.isCompleted && due !== null && due >= start && due < end
  }).length
}
