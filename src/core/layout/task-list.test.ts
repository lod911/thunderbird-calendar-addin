import { describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import { itemsInViews, taskListSections } from './task-list'

const at = (d: number, h = 0, min = 0) => new Date(2027, 0, d, h, min).getTime()
const ids = (list: { id: string }[]) => list.map((i) => i.id)
const task = (id: string, fields: Parameters<typeof item>[0] = {}) =>
  item({ id, type: 'task', title: id, ...fields })
const NOW = at(12, 10)

describe('Was die Ansichten zeigen (K8.4)', () => {
  const event = item({ id: 'termin', startMs: at(13, 9), endMs: at(13, 10) })
  const open = task('offen', { startMs: at(13, 8), endMs: at(13, 8, 30) })
  const done = task('erledigt', { startMs: at(13, 8), endMs: at(13, 8, 30), isCompleted: true })
  const all = [event, open, done]

  it('blendet erledigte Aufgaben aus, Termine und offene Aufgaben bleiben', () => {
    expect(ids(itemsInViews(all, { tasksInViews: true, completedShown: false }))).toEqual([
      'termin',
      'offen',
    ])
  })

  it('zeigt erledigte Aufgaben, wenn es so eingestellt ist', () => {
    expect(ids(itemsInViews(all, { tasksInViews: true, completedShown: true }))).toEqual([
      'termin',
      'offen',
      'erledigt',
    ])
  })

  it('blendet alle Aufgaben aus, wenn die Ansichten nur Termine zeigen sollen', () => {
    expect(ids(itemsInViews(all, { tasksInViews: false, completedShown: true }))).toEqual([
      'termin',
    ])
  })
})

describe('Aufgabenliste neben den Ansichten (K8.4)', () => {
  const range = { startMs: at(11), endMs: at(18) }
  const sections = (
    openTasks: ReturnType<typeof task>[],
    shown: ReturnType<typeof task>[] = [],
    completedShown = false,
  ) => taskListSections({ openTasks, shown, range, nowMs: NOW, completedShown })

  it('teilt in überfällig, im gezeigten Zeitraum und ungeplant', () => {
    const late = task('zu spät', { startMs: at(8, 9), endMs: at(8, 9) })
    const soon = task('bald', { startMs: at(14, 9), endMs: at(14, 9) })
    const someday = task('irgendwann', { startMs: null, endMs: null })
    const result = sections([late, soon, someday], [soon])

    expect(ids(result.overdue)).toEqual(['zu spät'])
    expect(ids(result.planned)).toEqual(['bald'])
    expect(ids(result.unscheduled)).toEqual(['irgendwann'])
  })

  it('nennt eine überfällige Aufgabe der gezeigten Woche nur einmal, unter «überfällig»', () => {
    const late = task('gestern', { startMs: at(11, 9), endMs: at(11, 9) })
    const result = sections([late], [late])

    expect(ids(result.overdue)).toEqual(['gestern'])
    expect(ids(result.planned)).toEqual([])
  })

  it('zählt eine heutige Aufgabe, deren Uhrzeit vorbei ist, zu «überfällig» wie der Bereich Heute', () => {
    const passed = task('heute früh', { startMs: at(12, 8), endMs: at(12, 8) })
    const ahead = task('heute später', { startMs: at(12, 14), endMs: at(12, 14) })
    const allDay = task('heute ganztägig', { startMs: at(12), endMs: at(13), isAllDay: true })
    const result = sections([passed, ahead, allDay], [passed, ahead, allDay])

    expect(ids(result.overdue)).toEqual(['heute früh'])
    expect(ids(result.planned)).toEqual(['heute ganztägig', 'heute später'])
  })

  it('ordnet Überfälliges und Geplantes nach Zeit, dann nach Titel; Ungeplantes nach Titel', () => {
    const b = task('B', { startMs: at(14, 9), endMs: at(14, 9) })
    const a = task('A', { startMs: at(14, 9), endMs: at(14, 9) })
    const early = task('Z früh', { startMs: at(13, 7), endMs: at(13, 7) })
    const result = sections(
      [b, a, early, task('y', { startMs: null }), task('x', { startMs: null })],
      [b, a, early],
    )

    expect(ids(result.planned)).toEqual(['Z früh', 'A', 'B'])
    expect(ids(result.unscheduled)).toEqual(['x', 'y'])
  })

  it('lässt Termine und Aufgaben ausserhalb des Zeitraums weg', () => {
    const event = item({ id: 'termin', startMs: at(13, 9), endMs: at(13, 10) })
    const later = task('später', { startMs: at(20, 9), endMs: at(20, 9) })
    const result = sections([later], [event as ReturnType<typeof task>, later])

    expect(ids(result.planned)).toEqual([])
  })

  it('zeigt Erledigtes des Zeitraums nur, wenn es so eingestellt ist, und dann zuletzt', () => {
    const done = task('fertig', { startMs: at(12, 9), endMs: at(12, 9), isCompleted: true })
    const open = task('offen', { startMs: at(15, 9), endMs: at(15, 9) })

    expect(ids(sections([open], [done, open]).planned)).toEqual(['offen'])
    expect(ids(sections([open], [done, open], true).planned)).toEqual(['offen', 'fertig'])
  })
})
