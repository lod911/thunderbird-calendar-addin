// K4.4: der Bereich Heute (V41, V140): vier Gruppen, was überfällig ist, die Zeile zur Zeit.
import { describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import { t } from '../../../tests/support/texts'
import type { Item } from '../calendar/types'
import { isOverdue, todayCount, todayGroups, todayRowTime } from './today'

const at = (day: number, hour = 0, minute = 0) => new Date(2027, 0, day, hour, minute).getTime()
// Dienstag, 12. Januar 2027, 09:40
const nowMs = at(12, 9, 40)
const task = (id: string, fields: Partial<Item> = {}) =>
  item({ id, type: 'task', title: id, startMs: at(12, 14), endMs: at(12, 14, 30), ...fields })
const event = (id: string, fields: Partial<Item> = {}) =>
  item({ id, title: id, startMs: at(12, 10), endMs: at(12, 11), ...fields })
const done = (id: string, completedMs: number | null, fields: Partial<Item> = {}) =>
  task(id, { isCompleted: true, completedMs, ...fields })
const ids = (items: Item[]) => items.map((entry) => entry.id)
const groups = (parts: { items?: Item[]; openTasks?: Item[]; doneTasks?: Item[] }) =>
  todayGroups({ items: [], openTasks: [], doneTasks: [], ...parts }, nowMs)

describe('Gruppen im Bereich Heute (V140)', () => {
  it('«Überfällig»: offene Aufgaben, fällig vor heute, die älteste zuerst', () => {
    const openTasks = [
      task('gestern', { startMs: at(11, 16), endMs: at(11, 16, 30) }),
      task('letzte-woche', { startMs: at(5), endMs: at(6), isAllDay: true }),
      task('heute'),
      task('morgen', { startMs: at(13, 8), endMs: at(13, 8, 30) }),
      task('ungeplant', { startMs: null, endMs: null }),
    ]

    const result = groups({ openTasks })

    expect(ids(result.overdue)).toEqual(['letzte-woche', 'gestern'])
    expect(ids(result.tasks)).toEqual(['heute'])
  })

  it('«Aufgaben heute»: auch jene, deren Uhrzeit schon vorbei ist; ganztägige zuerst', () => {
    const openTasks = [
      task('nachmittag'),
      task('frueh', { startMs: at(12, 8), endMs: at(12, 8, 30) }),
      task('ganzer-tag', { startMs: at(12), endMs: at(13), isAllDay: true }),
    ]

    const result = groups({ openTasks })

    expect(ids(result.tasks)).toEqual(['ganzer-tag', 'frueh', 'nachmittag'])
    expect(result.overdue).toEqual([])
  })

  it('«Termine heute»: alle, die den Tag berühren; ganztägige und mehrtägige zuerst', () => {
    const items = [
      event('nachmittag', { startMs: at(12, 15), endMs: at(12, 16) }),
      event('vormittag'),
      event('messe', { startMs: at(11), endMs: at(14), isAllDay: true }),
      event('reise', { startMs: at(11, 18), endMs: at(12, 7) }),
      event('feiertag', { startMs: at(12), endMs: at(13), isAllDay: true }),
      event('gestern', { startMs: at(11, 10), endMs: at(11, 11) }),
      event('morgen', { startMs: at(13), endMs: at(14), isAllDay: true }),
      task('aufgabe'),
    ]

    const result = groups({ items })

    expect(ids(result.events)).toEqual(['messe', 'reise', 'feiertag', 'vormittag', 'nachmittag'])
    // Eine Aufgabe von heute steht bei den Aufgaben, nie bei den Terminen
    expect(ids(result.tasks)).toEqual(['aufgabe'])
  })

  it('«Heute erledigt»: heute abgehakt, gleich wann fällig; die zuletzt erledigte zuerst', () => {
    const doneTasks = [
      done('heute-frueh', at(12, 8, 5)),
      done('alt-heute-erledigt', at(12, 9, 30), { startMs: at(4, 10), endMs: at(4, 10, 30) }),
      done('gestern-erledigt', at(11, 17)),
      done('ungeplant-erledigt', at(12, 9), { startMs: null, endMs: null }),
    ]

    expect(ids(groups({ doneTasks }).done)).toEqual([
      'alt-heute-erledigt',
      'ungeplant-erledigt',
      'heute-frueh',
    ])
  })

  it('zählt eine heute fällige erledigte Aufgabe ohne Zeitpunkt des Abhakens zu «Heute erledigt»', () => {
    // Manche Server führen den Zeitpunkt nicht
    const items = [done('ohne-zeitpunkt', null), done('morgen-faellig', null, { startMs: at(13) })]

    expect(ids(groups({ items }).done)).toEqual(['ohne-zeitpunkt'])
  })

  it('führt jeden Eintrag nur einmal, auch wenn er aus zwei Quellen kommt', () => {
    const open = task('heute')
    const finished = done('fertig', at(12, 9))

    const result = groups({
      items: [open, finished],
      openTasks: [open],
      doneTasks: [finished],
    })

    expect(ids(result.tasks)).toEqual(['heute'])
    expect(ids(result.done)).toEqual(['fertig'])
    expect(todayCount(result)).toBe(2)
  })

  it('nimmt eine eben abgehakte Aufgabe aus «Aufgaben heute» und «Überfällig»', () => {
    const finished = done('fertig', at(12, 9, 39), { startMs: at(8, 10), endMs: at(8, 10, 30) })

    const result = groups({ items: [], openTasks: [], doneTasks: [finished] })

    expect(result.overdue).toEqual([])
    expect(ids(result.done)).toEqual(['fertig'])
  })
})

describe('überfällig (V41, V140)', () => {
  it('ist eine offene Aufgabe von einem früheren Tag', () => {
    expect(isOverdue(task('a', { startMs: at(11, 16), endMs: at(11, 16, 30) }), nowMs)).toBe(true)
  })

  it('ist auch eine heutige Aufgabe, deren Uhrzeit vorbei ist', () => {
    expect(isOverdue(task('a', { startMs: at(12, 9), endMs: at(12, 9, 30) }), nowMs)).toBe(true)
    expect(isOverdue(task('a', { startMs: at(12, 14), endMs: at(12, 14, 30) }), nowMs)).toBe(false)
  })

  it('ist nie eine heutige ganztägige Aufgabe, eine erledigte, eine ungeplante oder ein Termin', () => {
    expect(isOverdue(task('a', { startMs: at(12), endMs: at(13), isAllDay: true }), nowMs)).toBe(
      false,
    )
    expect(isOverdue(done('a', at(12, 9), { startMs: at(5, 9) }), nowMs)).toBe(false)
    expect(isOverdue(task('a', { startMs: null, endMs: null }), nowMs)).toBe(false)
    expect(isOverdue(event('a', { startMs: at(11, 9), endMs: at(11, 10) }), nowMs)).toBe(false)
  })
})

describe('Zeit in der Zeile', () => {
  it('zeigt bei Heutigem nur die Uhrzeit, beim Termin mit Ende', () => {
    expect(todayRowTime(task('a'), nowMs, t)).toBe('14:00')
    expect(todayRowTime(event('a'), nowMs, t)).toBe('10:00–11:00')
  })

  it('schreibt «ganztägig»', () => {
    expect(
      todayRowTime(event('a', { startMs: at(12), endMs: at(13), isAllDay: true }), nowMs, t),
    ).toBe('ganztägig')
  })

  it('nennt bei Überfälligem von früher den Tag', () => {
    expect(todayRowTime(task('a', { startMs: at(8, 10), endMs: at(8, 10, 30) }), nowMs, t)).toBe(
      'Fr. 8. Januar, 10:00',
    )
    expect(
      todayRowTime(task('a', { startMs: at(8), endMs: at(9), isAllDay: true }), nowMs, t),
    ).toBe('Fr. 8. Januar, ganztägig')
  })

  it('nennt bei einem Termin über mehrere Tage Beginn und Ende ganz', () => {
    expect(todayRowTime(event('a', { startMs: at(11, 18), endMs: at(12, 7) }), nowMs, t)).toBe(
      'Mo. 11. Januar, 18:00 – Di. 12. Januar, 07:00',
    )
    expect(
      todayRowTime(event('a', { startMs: at(11), endMs: at(14), isAllDay: true }), nowMs, t),
    ).toBe('Mo. 11. Januar – Mi. 13. Januar')
  })

  it('schreibt bei einer erledigten Aufgabe ohne Datum «ungeplant»', () => {
    expect(todayRowTime(done('a', at(12, 9), { startMs: null, endMs: null }), nowMs, t)).toBe(
      'ungeplant',
    )
  })
})
