import { describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import { draftOf } from '../panel/draft'
import { bookDrafts, concernsGroup, groupSteps, isBookedAs, splitBooked } from './linked'

const at = (day: number, hour = 0) => new Date(2027, 0, day, hour).getTime()
const entry = { calendarId: 'work', type: 'event', title: 'Projektstart' } as const
const span = { startMs: at(13, 9), endMs: at(13, 10) }

describe('Aus Vorschlägen werden Termine (K15.6)', () => {
  it('jeder Vorschlag ergibt einen provisorischen Termin derselben Gruppe', () => {
    expect(bookDrafts({ ...entry, location: 'Bern' }, [span], 'g')).toEqual([
      {
        ...entry,
        location: 'Bern',
        ...span,
        isAllDay: false,
        linkId: 'g',
        isProvisional: true,
      },
    ])
  })

  it('«nur Startzeit» behält die Dauer, ein Vorschlag nur mit Datum wird ganztägig', () => {
    const [timed, day] = bookDrafts(
      entry,
      [
        { ...span, shape: 'start' },
        { startMs: at(14, 8), endMs: at(14, 17), shape: 'date' },
      ],
      'g',
    )
    expect(timed).toMatchObject({ ...span, isAllDay: false })
    expect(day).toMatchObject({ startMs: at(14), endMs: at(15), isAllDay: true })
  })
})

describe('Gebucht heisst: genau zu dieser Zeit steht ein Termin (K16.1)', () => {
  it('gleich ob provisorisch, definitiv, verknüpft oder anders entstanden', () => {
    expect(isBookedAs(span, item(span))).toBe(true)
    expect(isBookedAs(span, item({ ...span, isProvisional: true, linkId: 'g' }))).toBe(true)
  })

  it('nicht, wenn sich die Zeiten nur teilweise decken', () => {
    expect(isBookedAs(span, item({ ...span, endMs: at(13, 11) }))).toBe(false)
    expect(isBookedAs(span, item({ ...span, startMs: at(13, 8) }))).toBe(false)
  })

  it('nicht bei Aufgaben und bei Terminen, die keine Zeit besetzen', () => {
    expect(isBookedAs(span, item({ ...span, type: 'task' }))).toBe(false)
    expect(isBookedAs(span, item({ ...span, isFree: true }))).toBe(false)
    expect(isBookedAs(span, item({ ...span, isCancelled: true }))).toBe(false)
  })

  it('ein Vorschlag nur mit Datum ist mit einem ganztägigen Termin an diesem Tag gebucht', () => {
    const day = { startMs: at(14, 8), endMs: at(14, 17), shape: 'date' } as const
    const allDay = item({ startMs: at(14), endMs: at(15), isAllDay: true })
    expect(isBookedAs(day, allDay)).toBe(true)
    expect(isBookedAs(day, { ...allDay, endMs: at(16) })).toBe(false)
    expect(isBookedAs(day, item({ startMs: at(14, 8), endMs: at(14, 17) }))).toBe(false)
  })

  it('trennt die schon gebuchten Vorschläge von den offenen, jeden an seinem Tag', () => {
    const later = { startMs: at(14, 9), endMs: at(14, 10) }
    const itemsOn = (dayMs: number) => (dayMs === at(13) ? [item(span)] : [])

    expect(splitBooked([span, later], itemsOn)).toEqual({ open: [later], booked: [span] })
  })
})

describe('Angaben auf die Gruppe übertragen (K15.8)', () => {
  it('fragt nur, wenn sich mehr als Datum, Zeit und Wiederholung ändert', () => {
    const none = { calendarId: null, type: null }
    expect(concernsGroup({ changes: { startMs: 1, endMs: 2 }, ...none })).toBe(false)
    expect(concernsGroup({ changes: { repeatRule: null }, ...none })).toBe(false)
    expect(concernsGroup({ changes: { title: 'Neu' }, ...none })).toBe(true)
    expect(concernsGroup({ changes: {}, calendarId: 'home', type: null })).toBe(true)
    // Wird aus dem Termin eine Aufgabe, gehört er nicht mehr zur Gruppe
    expect(concernsGroup({ changes: { title: 'Neu' }, calendarId: null, type: 'task' })).toBe(false)
  })

  const own = item({ id: 'a', title: 'Start', linkId: 'g', ...span })
  const other = item({
    id: 'b',
    title: 'Abweichend',
    location: 'Zug',
    linkId: 'g',
    startMs: at(20, 14),
    endMs: at(20, 16),
    reminders: [{ minutesBefore: 5 }],
  })
  const edited = { ...draftOf(own), title: 'Neu', startMs: at(13, 11), endMs: at(13, 12) }

  it('überträgt alle Angaben, auch die nicht geänderten; Datum und Zeit bleiben je Termin', () => {
    expect(groupSteps(edited, [other, own])).toEqual([
      {
        item: own,
        calendarId: null,
        changes: { title: 'Neu', startMs: at(13, 11), endMs: at(13, 12) },
      },
      { item: other, calendarId: null, changes: { title: 'Neu', location: '', reminders: [] } },
    ])
  })

  it('zieht alle in den gewählten Kalender um und lässt aus, was schon stimmt', () => {
    const same = item({ id: 'c', title: 'Neu', linkId: 'g', calendarId: 'home' })
    const steps = groupSteps({ ...edited, calendarId: 'home' }, [own, other, same])
    expect(steps.map((step) => [step.item.id, step.calendarId])).toEqual([
      ['a', 'home'],
      ['b', 'home'],
    ])
  })
})
