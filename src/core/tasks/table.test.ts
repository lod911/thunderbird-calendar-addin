import { describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { t } from '../../../tests/support/texts'
import { rule } from '../calendar/repeat-rule'
import type { Item } from '../calendar/types'
import {
  bucketOf,
  buildTable,
  cellMarks,
  cellText,
  dueOf,
  filterParts,
  isLate,
  statusOf,
  type TableContext,
  type TableRow,
} from './table'
import { setFilter, startView, type TaskView, toggleCollapsed, toggleGroup } from './task-view'

/** «Heute» ist Mittwoch, 13. Januar 2027, 09:40 */
const NOW = new Date(2027, 0, 13, 9, 40).getTime()
const day = (offset: number, hour = 0) => new Date(2027, 0, 13 + offset, hour).getTime()

const CALENDARS = [
  calendar({ id: 'work', name: 'Arbeit' }),
  calendar({ id: 'home', name: 'Haus', color: '#8250df' }),
]
const context: TableContext = { nowMs: NOW, calendars: CALENDARS, t }

function task(title: string, dueMs: number | null, fields: Partial<Item> = {}): Item {
  return item({
    type: 'task',
    title,
    startMs: dueMs,
    endMs: dueMs,
    isAllDay: true,
    ...fields,
  })
}
const done = (title: string, dueMs: number | null, fields: Partial<Item> = {}) =>
  task(title, dueMs, {
    isCompleted: true,
    completedMs: day(-1, 10),
    percentComplete: 100,
    ...fields,
  })

const TASKS = [
  task('Belege prüfen', day(0, 8), {
    isAllDay: false,
    percentComplete: 40,
    reminders: [{ minutesBefore: 15 }],
  }),
  task('Offerte Dach nachfassen', day(-2), {
    waiting: { to: ['Rita Beispiel <rita@example.com>'], sinceMs: day(-3), form: 'ics' },
    mail: {
      messageId: 'a@example.com',
      excerpt: { from: 'x', sentMs: 0, subject: 'Offerte Dach', text: '', attachments: [] },
    },
  }),
  task('Zahnarzt anrufen', day(0), { calendarId: 'home' }),
  task('Sitzungsprotokoll verschicken', day(1)),
  task('Stundenrapport', day(2), {
    isSeries: true,
    recurrenceId: '20270115',
    repeat: 'weekly',
    repeatRule: rule({ frequency: 'weekly' }),
  }),
  task('Geschenk besorgen', day(5), { calendarId: 'home' }),
  task('Steuererklärung', day(45)),
  task('Fotos sortieren', null, { calendarId: 'home' }),
  done('Budget abstimmen', day(-12)),
  done('Velo in den Service', day(-20), { calendarId: 'home' }),
]

const titles = (rows: TableRow[]) =>
  rows.flatMap((row) => (row.kind === 'task' ? [row.task.title] : []))
const groups = (rows: TableRow[]) =>
  rows.flatMap((row) => (row.kind === 'group' ? [`${row.label} ${row.count}`] : []))
const withSide = (side: Partial<TaskView['side']>, view = startView()): TaskView => ({
  ...view,
  side: { ...view.side, ...side },
})
const flat = (view: TaskView): TaskView => ({ ...view, group: [] })

describe('Aufgabe in der Tabelle', () => {
  it('ist am Tag ihres Endes fällig; ohne Ende an ihrem Beginn', () => {
    expect(dueOf(task('a', day(1), { startMs: day(0) }))).toBe(day(1))
    expect(dueOf(task('a', null, { startMs: day(3), endMs: null }))).toBe(day(3))
    expect(dueOf(task('a', null))).toBeNull()
  })

  it('ist überfällig ab dem Tag danach, mit Uhrzeit schon nach dieser', () => {
    expect(isLate(task('a', day(-1)), NOW)).toBe(true)
    expect(isLate(task('a', day(0)), NOW)).toBe(false)
    expect(isLate(task('a', day(0, 8), { isAllDay: false }), NOW)).toBe(true)
    expect(isLate(task('a', day(0, 11), { isAllDay: false }), NOW)).toBe(false)
    expect(isLate(done('a', day(-5)), NOW)).toBe(false)
    expect(isLate(task('a', null), NOW)).toBe(false)
  })

  it('gehört nach ihrer Fälligkeit in eine Stufe', () => {
    expect(bucketOf(task('a', day(-1)), NOW)).toBe('overdue')
    expect(bucketOf(task('a', day(0)), NOW)).toBe('today')
    expect(bucketOf(task('a', day(1)), NOW)).toBe('tomorrow')
    // Mittwoch: Freitag bis Sonntag sind «Diese Woche»
    expect(bucketOf(task('a', day(2)), NOW)).toBe('thisWeek')
    expect(bucketOf(task('a', day(4)), NOW)).toBe('thisWeek')
    expect(bucketOf(task('a', day(5)), NOW)).toBe('nextWeek')
    expect(bucketOf(task('a', day(11)), NOW)).toBe('nextWeek')
    expect(bucketOf(task('a', day(12)), NOW)).toBe('later')
    expect(bucketOf(task('a', null), NOW)).toBe('none')
    expect(bucketOf(done('a', day(3)), NOW)).toBe('done')
  })

  it('ist offen, angefangen oder erledigt', () => {
    expect(statusOf(task('a', null))).toBe('open')
    expect(statusOf(task('a', null, { percentComplete: 30 }))).toBe('started')
    expect(statusOf(done('a', null))).toBe('done')
  })

  it('schreibt jede Spalte als Text', () => {
    const [belege, offerte, , , rapport] = TASKS as [Item, Item, Item, Item, Item]

    expect(cellText('due', belege, context)).toBe('Mi. 13.01.2027, 08:00')
    expect(cellText('due', offerte, context)).toBe('Mo. 11.01.2027')
    expect(cellText('calendar', belege, context)).toBe('Arbeit')
    expect(cellText('status', belege, context)).toBe('Angefangen')
    expect(cellText('percent', belege, context)).toBe('40 %')
    expect(cellText('reminder', belege, context)).toBe('Ja')
    expect(cellText('reminder', offerte, context)).toBe('')
    expect(cellText('waiting', offerte, context)).toBe('Rita Beispiel')
    expect(cellText('mail', offerte, context)).toBe('Offerte Dach')
    expect(cellText('repeat', rapport, context)).toBe('Wöchentlich')
    expect(cellText('repeat', belege, context)).toBe('')
    expect(cellText('done', done('a', null), context)).toBe('Di. 12.01.2027')
    expect(cellText('modified', task('a', null, { lastModifiedMs: day(-4, 7) }), context)).toBe(
      'Sa. 09.01.2027',
    )
  })

  it('nennt eine Mail ohne Auszug und eine Regel, die der Dialog nicht kennt', () => {
    const linked = task('a', null, { mail: { messageId: 'a@example.com', excerpt: null } })
    const custom = task('a', day(0), { isSeries: true, repeat: 'custom' })

    expect(cellText('mail', linked, context)).toBe('Mail verknüpft')
    expect(cellText('repeat', custom, context)).toBe('Eigene Regel')
  })
})

describe('Tabelle der Aufgaben: Ansichten der Seitenleiste', () => {
  it('zeigt am Start die offenen Aufgaben, gruppiert nach Fälligkeit, Überfälliges zuerst', () => {
    const table = buildTable(TASKS, startView(), context)

    expect(groups(table.rows)).toEqual([
      'Überfällig 2',
      'Heute 1',
      'Morgen 1',
      'Diese Woche 1',
      'Nächste Woche 1',
      'Später 1',
      'Ohne Fälligkeit 1',
    ])
    expect(table.count).toBe(8)
    expect(table.scopeCount).toBe(8)
    expect(table.lateCount).toBe(2)
    expect(titles(table.rows).slice(0, 3)).toEqual([
      'Offerte Dach nachfassen',
      'Belege prüfen',
      'Zahnarzt anrufen',
    ])
  })

  it('zählt je Ansicht', () => {
    expect(buildTable(TASKS, startView(), context).viewCounts).toEqual({
      all: 10,
      open: 8,
      today: 2,
      week: 5,
      late: 2,
      nodate: 1,
      wait: 1,
      done: 2,
    })
  })

  it('jede Ansicht stellt ihre Frage an die Liste', () => {
    const shown = (view: TaskView['side']['view']) =>
      titles(buildTable(TASKS, flat(withSide({ view })), context).rows)

    // Ohne Uhrzeit steht vor «mit Uhrzeit» desselben Tages
    expect(shown('today')).toEqual(['Zahnarzt anrufen', 'Belege prüfen'])
    expect(shown('late')).toEqual(['Offerte Dach nachfassen', 'Belege prüfen'])
    expect(shown('nodate')).toEqual(['Fotos sortieren'])
    expect(shown('wait')).toEqual(['Offerte Dach nachfassen'])
    expect(shown('done')).toEqual(['Velo in den Service', 'Budget abstimmen'])
    expect(shown('week')).toEqual([
      'Zahnarzt anrufen',
      'Belege prüfen',
      'Sitzungsprotokoll verschicken',
      'Stundenrapport',
      'Geschenk besorgen',
    ])
    expect(shown('all')).toHaveLength(10)
  })
})

describe('Tabelle der Aufgaben: Filter der Seitenleiste', () => {
  it('lässt abgewählte Kalender weg und zählt die Ansichten mit', () => {
    const table = buildTable(TASKS, withSide({ hiddenCalendarIds: ['home'] }), context)

    expect(table.count).toBe(5)
    expect(table.scopeCount).toBe(8)
    expect(table.viewCounts.all).toBe(6)
    expect(table.viewCounts.nodate).toBe(0)
  })

  it('grenzt auf den Zeitraum der Fälligkeit ein, auch nur ab oder nur bis', () => {
    const shown = (side: Partial<TaskView['side']>) =>
      titles(buildTable(TASKS, flat(withSide({ view: 'all', ...side })), context).rows)

    expect(shown({ from: '2027-01-14', to: '2027-01-18' })).toEqual([
      'Sitzungsprotokoll verschicken',
      'Stundenrapport',
      'Geschenk besorgen',
    ])
    expect(shown({ to: '2027-01-11' })).toEqual([
      'Velo in den Service',
      'Budget abstimmen',
      'Offerte Dach nachfassen',
    ])
    expect(shown({ from: '2027-02-01' })).toEqual(['Steuererklärung'])
    // Der letzte Tag zählt ganz, auch mit Uhrzeit
    expect(shown({ from: '2027-01-13', to: '2027-01-13' })).toEqual([
      'Zahnarzt anrufen',
      'Belege prüfen',
    ])
  })

  it('verlangt jedes gewählte Merkmal', () => {
    const shown = (flags: TaskView['side']['flags']) =>
      titles(buildTable(TASKS, flat(withSide({ view: 'all', flags })), context).rows)

    expect(shown(['mail'])).toEqual(['Offerte Dach nachfassen'])
    expect(shown(['repeat'])).toEqual(['Stundenrapport'])
    expect(shown(['reminder'])).toEqual(['Belege prüfen'])
    expect(shown(['started'])).toEqual(['Belege prüfen'])
    expect(shown(['reminder', 'repeat'])).toEqual([])
  })

  it('sagt in Worten, was gerade filtert', () => {
    const view: TaskView = {
      ...setFilter(startView(), 'title', 'ofrt'),
      search: ' dach ',
      side: {
        view: 'open',
        hiddenCalendarIds: ['home'],
        from: '2027-01-14',
        to: '2027-01-20',
        flags: ['mail', 'started'],
      },
    }

    expect(filterParts(view, context)).toEqual([
      'Suche «dach»',
      'Aufgabe «ofrt»',
      'Kalender: Arbeit',
      'Fällig ab 14.01.2027 bis 20.01.2027',
      'Merkmale: aus einer Mail, angefangen',
    ])
    expect(filterParts(withSide({ hiddenCalendarIds: ['home', 'work'] }), context)).toEqual([
      'Kalender: keiner',
    ])
    expect(filterParts(withSide({ to: '2027-01-12' }), context)).toEqual(['Fällig bis 12.01.2027'])
    expect(filterParts(startView(), context)).toEqual([])
  })
})

describe('Tabelle der Aufgaben: Suche und Spaltenfilter', () => {
  it('findet unscharf in Textspalten, über alle sichtbaren Spalten', () => {
    const search = (text: string) =>
      titles(buildTable(TASKS, flat({ ...withSide({ view: 'all' }), search: text }), context).rows)

    expect(search('ofrt')).toEqual(['Offerte Dach nachfassen'])
    expect(search('rita')).toEqual(['Offerte Dach nachfassen'])
    expect(search('haus foto')).toEqual(['Fotos sortieren'])
    expect(search('13.01')).toEqual(['Zahnarzt anrufen', 'Belege prüfen'])
  })

  it('sucht nicht in ausgeblendeten Spalten', () => {
    // «Erinnerung» ist am Start ausgeblendet; nur dort steht «Ja»
    const view = { ...flat(withSide({ view: 'all' })), search: 'ja' }

    expect(titles(buildTable(TASKS, view, context).rows)).toEqual([])
  })

  it('filtert je Spalte; Datum und Zahl nur zusammenhängend', () => {
    const filtered = (id: 'title' | 'due' | 'percent', query: string) =>
      titles(buildTable(TASKS, flat(setFilter(withSide({ view: 'all' }), id, query)), context).rows)

    expect(filtered('title', 'ofrt')).toEqual(['Offerte Dach nachfassen'])
    expect(filtered('due', '15.01')).toEqual(['Stundenrapport'])
    expect(filtered('due', '1501')).toEqual([])
    expect(filtered('percent', '40')).toEqual(['Belege prüfen'])
  })

  it('in der einfachen Ansicht ruht der Spaltenfilter', () => {
    const view = { ...setFilter(startView(), 'title', 'ofrt'), mode: 'simple' as const }
    const table = buildTable(TASKS, view, context)

    expect(table.count).toBe(8)
    expect(groups(table.rows)).toEqual([])
  })

  it('markiert die Fundstellen von Suche und Spaltenfilter in der Zelle', () => {
    const view = { ...setFilter(startView(), 'title', 'dach'), search: 'ofrt' }
    const offerte = TASKS[1] as Item

    expect(cellMarks('title', offerte, view, context)).toEqual([
      [0, 2],
      [4, 6],
      [8, 12],
    ])
    expect(cellMarks('due', offerte, { ...startView(), search: '11.01' }, context)).toEqual([
      [4, 9],
    ])
    expect(cellMarks('due', offerte, { ...startView(), search: 'mo2027' }, context)).toEqual([])
    expect(cellMarks('title', offerte, startView(), context)).toEqual([])
  })
})

describe('Tabelle der Aufgaben: sortieren und gruppieren', () => {
  const all = withSide({ view: 'all' })

  it('sortiert nach Text ohne Rücksicht auf Gross und Klein, Leeres zuletzt', () => {
    const view: TaskView = { ...flat(all), sort: [{ id: 'waiting', desc: true }] }
    const byTitle: TaskView = { ...flat(startView()), sort: [{ id: 'title', desc: true }] }

    expect(titles(buildTable(TASKS, view, context).rows)[0]).toBe('Offerte Dach nachfassen')
    expect(titles(buildTable(TASKS, byTitle, context).rows).slice(0, 2)).toEqual([
      'Zahnarzt anrufen',
      'Stundenrapport',
    ])
  })

  it('sortiert in mehreren Stufen', () => {
    const view: TaskView = {
      ...flat(startView()),
      sort: [
        { id: 'calendar', desc: true },
        { id: 'due', desc: false },
      ],
    }

    expect(titles(buildTable(TASKS, view, context).rows).slice(0, 3)).toEqual([
      'Zahnarzt anrufen',
      'Geschenk besorgen',
      'Fotos sortieren',
    ])
  })

  it('gruppiert in zwei Ebenen und ordnet Gruppen ohne eigene Stufen nach ihrem Text', () => {
    const view = toggleGroup({ ...startView(), group: ['calendar'] }, 'status')
    const table = buildTable(TASKS, view, context)

    expect(groups(table.rows)).toEqual(['Arbeit 5', 'Offen 4', 'Angefangen 1', 'Haus 3', 'Offen 3'])
    const [first, second] = table.rows.filter((row) => row.kind === 'group')
    expect(first).toMatchObject({ level: 0, path: 'calendar:Arbeit', title: 'Kalender' })
    expect(second).toMatchObject({ level: 1, path: 'calendar:Arbeit>status:open', title: 'Status' })
  })

  it('dreht die Stufen der Fälligkeit, wenn absteigend sortiert ist', () => {
    const view: TaskView = { ...startView(), sort: [{ id: 'due', desc: true }] }

    expect(groups(buildTable(TASKS, view, context).rows)[0]).toBe('Ohne Fälligkeit 1')
  })

  it('zeigt unter einer zugeklappten Gruppe nichts und kennt alle Pfade', () => {
    const table = buildTable(TASKS, toggleCollapsed(startView(), 'due:overdue'), context)

    expect(table.rows[0]).toMatchObject({ kind: 'group', isClosed: true, count: 2, isLate: true })
    expect(table.rows[1]).toMatchObject({ kind: 'group', label: 'Heute' })
    expect(table.groupPaths).toEqual([
      'due:overdue',
      'due:today',
      'due:tomorrow',
      'due:thisWeek',
      'due:nextWeek',
      'due:later',
      'due:none',
    ])
  })

  it('nennt eine Gruppe ohne Wert «Ohne Angabe»', () => {
    const view: TaskView = { ...startView(), group: ['waiting'] }

    expect(groups(buildTable(TASKS, view, context).rows)).toEqual([
      'Rita Beispiel 1',
      'Ohne Angabe 7',
    ])
  })
})
