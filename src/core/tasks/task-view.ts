// Die Ansicht des Tabs «Linus-Aufgaben»: was die Tabelle zeigt und wie. Sie wird gemerkt:
// Spalten, Breiten, Sortierung, Gruppierung, Filter und die Wahl in der Seitenleiste.

export const COLUMN_IDS = [
  'title',
  'due',
  'calendar',
  'status',
  'percent',
  'repeat',
  'waiting',
  'mail',
  'reminder',
  'done',
  'modified',
] as const
export type ColumnId = (typeof COLUMN_IDS)[number]

/** Spalten, die am Start ausgeblendet sind */
const HIDDEN_AT_START: readonly ColumnId[] = ['mail', 'reminder', 'done']

/** Die Ansichten der Seitenleiste: je eine Frage an die Liste */
export const SIDE_VIEWS = [
  'all',
  'open',
  'today',
  'week',
  'late',
  'nodate',
  'wait',
  'done',
] as const
export type SideView = (typeof SIDE_VIEWS)[number]

export const FLAGS = ['mail', 'repeat', 'reminder', 'started'] as const
export type Flag = (typeof FLAGS)[number]

export const MIN_COLUMN_WIDTH = 50

export interface SideChoice {
  view: SideView
  /** Abgewählte Kalender; ein neuer Kalender ist damit von selbst dabei */
  hiddenCalendarIds: string[]
  /** «Fällig im Zeitraum»: erster und letzter Tag als `2027-01-14`; leer: offen */
  from: string
  to: string
  flags: Flag[]
}

export interface SortStep {
  id: ColumnId
  desc: boolean
}

export interface ColumnState {
  id: ColumnId
  visible: boolean
  /** `null`: die Standardbreite der Spalte */
  width: number | null
}

export interface TaskView {
  /** `simple`: ohne Filterzeile und Gruppierung */
  mode: 'full' | 'simple'
  sort: SortStep[]
  group: ColumnId[]
  filter: Partial<Record<ColumnId, string>>
  search: string
  /** Pfade der zugeklappten Gruppen */
  collapsed: string[]
  side: SideChoice
  sideOpen: boolean
  columns: ColumnState[]
}

export const startSide = (): SideChoice => ({
  view: 'open',
  hiddenCalendarIds: [],
  from: '',
  to: '',
  flags: [],
})

export const startView = (): TaskView => ({
  mode: 'full',
  sort: [{ id: 'due', desc: false }],
  group: ['due'],
  filter: {},
  search: '',
  collapsed: [],
  side: startSide(),
  sideOpen: true,
  columns: COLUMN_IDS.map((id) => ({ id, visible: !HIDDEN_AT_START.includes(id), width: null })),
})

export const visibleColumns = (view: TaskView): ColumnId[] =>
  view.columns.filter((column) => column.visible).map((column) => column.id)

/** In der einfachen Ansicht ruhen Spaltenfilter und Gruppierung; die Seitenleiste wirkt weiter */
export const effective = (view: TaskView): TaskView =>
  view.mode === 'full' ? view : { ...view, group: [], filter: {}, collapsed: [] }

export const hasSideFilter = (side: SideChoice): boolean =>
  side.hiddenCalendarIds.length > 0 || side.from !== '' || side.to !== '' || side.flags.length > 0

export const hasFilter = (view: TaskView): boolean =>
  view.search.trim() !== '' || Object.keys(view.filter).length > 0 || hasSideFilter(view.side)

export const hasOrder = (view: TaskView): boolean => view.sort.length > 0 || view.group.length > 0

/**
 * Klick auf den Spaltenkopf. Ohne Umschalt: aufsteigend, absteigend, keine. Mit Umschalt kommt
 * die Spalte als weitere Stufe dazu, dreht und fällt wieder weg.
 */
export function toggleSort(view: TaskView, id: ColumnId, isAdded: boolean): TaskView {
  const current = view.sort.find((step) => step.id === id)
  if (isAdded) {
    if (!current) return { ...view, sort: [...view.sort, { id, desc: false }] }
    if (!current.desc) {
      return {
        ...view,
        sort: view.sort.map((step) => (step.id === id ? { id, desc: true } : step)),
      }
    }
    return { ...view, sort: view.sort.filter((step) => step.id !== id) }
  }
  if (current && view.sort.length === 1) {
    return { ...view, sort: current.desc ? [] : [{ id, desc: true }] }
  }
  return { ...view, sort: [{ id, desc: false }] }
}

export const sortBy = (view: TaskView, id: ColumnId, desc: boolean): TaskView => ({
  ...view,
  sort: [{ id, desc }],
})

export const toggleGroup = (view: TaskView, id: ColumnId): TaskView => ({
  ...view,
  group: view.group.includes(id) ? view.group.filter((entry) => entry !== id) : [...view.group, id],
  collapsed: [],
})

export const toggleCollapsed = (view: TaskView, path: string): TaskView => ({
  ...view,
  collapsed: view.collapsed.includes(path)
    ? view.collapsed.filter((entry) => entry !== path)
    : [...view.collapsed, path],
})

const withoutKey = (filter: TaskView['filter'], id: ColumnId): TaskView['filter'] =>
  Object.fromEntries(Object.entries(filter).filter(([key]) => key !== id))

export const setFilter = (view: TaskView, id: ColumnId, query: string): TaskView => ({
  ...view,
  filter: query.trim() === '' ? withoutKey(view.filter, id) : { ...view.filter, [id]: query },
})

/** Blendet ein oder aus; die letzte sichtbare Spalte bleibt */
export function toggleVisible(view: TaskView, id: ColumnId): TaskView {
  const columns = view.columns.map((column) =>
    column.id === id ? { ...column, visible: !column.visible } : column,
  )
  if (!columns.some((column) => column.visible)) return view
  if (columns.find((column) => column.id === id)?.visible) return { ...view, columns }
  // Eine ausgeblendete Spalte filtert, sortiert und gruppiert nicht weiter
  return {
    ...view,
    columns,
    filter: withoutKey(view.filter, id),
    sort: view.sort.filter((step) => step.id !== id),
    group: view.group.filter((entry) => entry !== id),
  }
}

export function moveColumn(view: TaskView, id: ColumnId, to: number): TaskView {
  const from = view.columns.findIndex((column) => column.id === id)
  const target = Math.max(0, Math.min(view.columns.length - 1, to))
  const moved = view.columns[from]
  if (!moved || from === target) return view
  const columns = view.columns.filter((column) => column.id !== id)
  columns.splice(target, 0, moved)
  return { ...view, columns }
}

export const setWidth = (view: TaskView, id: ColumnId, width: number | null): TaskView => ({
  ...view,
  columns: view.columns.map((column) =>
    column.id === id
      ? { ...column, width: width === null ? null : Math.max(MIN_COLUMN_WIDTH, Math.round(width)) }
      : column,
  ),
})

/** Suche, Spaltenfilter und die Filter der Seitenleiste; die gewählte Ansicht bleibt */
export const clearFilters = (view: TaskView): TaskView => ({
  ...view,
  filter: {},
  search: '',
  side: { ...startSide(), view: view.side.view },
})

export const resetOrder = (view: TaskView): TaskView => ({
  ...view,
  sort: [],
  group: [],
  collapsed: [],
})

export const resetView = (view: TaskView): TaskView => ({
  ...startView(),
  side: { ...startSide(), view: view.side.view },
  sideOpen: view.sideOpen,
})

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/
const isColumn = (value: unknown): value is ColumnId => COLUMN_IDS.includes(value as ColumnId)
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []
const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
const day = (value: unknown): string =>
  typeof value === 'string' && ISO_DAY.test(value) ? value : ''

function parseColumns(value: unknown): ColumnState[] | null {
  if (!Array.isArray(value)) return null
  const stored: ColumnState[] = []
  for (const entry of value) {
    const { id, visible, width } = record(entry)
    if (!isColumn(id) || typeof visible !== 'boolean') return null
    if (stored.some((column) => column.id === id)) return null
    stored.push({ id, visible, width: typeof width === 'number' ? width : null })
  }
  if (stored.length === 0) return null
  // Spalten, die eine neuere Version mitbringt, stehen hinten an
  const missing = startView().columns.filter(({ id }) => !stored.some((column) => column.id === id))
  return [...stored, ...missing]
}

/** Prüft den gemerkten Stand; Unbekanntes fällt auf den Start zurück */
export function parseTaskView(value: unknown): TaskView {
  const start = startView()
  const stored = record(value)
  const columns = parseColumns(stored.columns)
  if (!columns) return start
  const side = record(stored.side)
  const filter: TaskView['filter'] = {}
  for (const [id, query] of Object.entries(record(stored.filter))) {
    if (isColumn(id) && typeof query === 'string' && query.trim() !== '') filter[id] = query
  }
  const sort: SortStep[] = []
  for (const entry of Array.isArray(stored.sort) ? stored.sort : []) {
    const { id, desc } = record(entry)
    if (isColumn(id) && !sort.some((step) => step.id === id)) sort.push({ id, desc: Boolean(desc) })
  }
  return {
    mode: stored.mode === 'simple' ? 'simple' : 'full',
    sort,
    group: [...new Set(strings(stored.group).filter(isColumn))],
    filter,
    search: typeof stored.search === 'string' ? stored.search : '',
    collapsed: strings(stored.collapsed),
    side: {
      view: SIDE_VIEWS.includes(side.view as SideView) ? (side.view as SideView) : start.side.view,
      hiddenCalendarIds: strings(side.hiddenCalendarIds),
      from: day(side.from),
      to: day(side.to),
      flags: FLAGS.filter((flag) => strings(side.flags).includes(flag)),
    },
    sideOpen: stored.sideOpen !== false,
    columns,
  }
}
