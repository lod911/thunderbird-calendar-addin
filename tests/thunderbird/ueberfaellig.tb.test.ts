// K9.3: Überfälliges steht im Bereich Heute und in der Aufgabenliste rechts gleich – auch das
// verpasste Vorkommen einer Serie und eine Aufgabe, die nur ein Fälligkeitsdatum hat.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { atMinutes, startOfDay } from '../../src/core/time/days'
import { addDays } from '../../src/core/time/week'
import { ics, icsTask } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient

const today = startOfDay(Date.now())
const stamp = (ms: number) => {
  const date = new Date(ms)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
}

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  const calendarId = await client.createCalendar('Arbeit', '#1f6feb')
  await client.addIcs(
    calendarId,
    ics(
      icsTask({
        uid: 'serie',
        title: 'Tagesabschluss',
        startMs: atMinutes(addDays(today, -2), 17 * 60),
        endMs: atMinutes(addDays(today, -2), 17 * 60 + 30),
        extra: ['RRULE:FREQ=DAILY;COUNT=10'],
      }),
      // Wie andere Programme sie anlegen: ohne Beginn, nur mit Fälligkeit
      [
        'BEGIN:VTODO',
        'UID:nur-faellig',
        'DTSTAMP:20260101T000000Z',
        'SUMMARY:Steuererklärung',
        `DUE;VALUE=DATE:${stamp(addDays(today, -1))}`,
        'END:VTODO',
      ].join('\r\n'),
    ),
  )
  await client.openCalendarTab()
  await client.waitForElements('.tb')
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Überfälliges im echten Thunderbird', () => {
  it('steht in der Aufgabenliste rechts und im Bereich Heute gleich', async () => {
    await client.waitForElements('.tasks [data-section="overdue"] .card')
    const inList = await client.texts('.tasks [data-section="overdue"] .card .bt')
    await client.screenshot('ueberfaellig-liste.png')

    await client.click('.tb .seg [data-area="today"]')
    await client.waitForElements('.hrow')
    const headings = await client.texts('.hl h3')
    const inToday = await client.page<string[]>(
      `const group = content.document.querySelector('.hl h3.late')?.closest('section, .grp, div');
       return [...(group?.querySelectorAll('.hrow .ttl') ?? [])].map((e) => e.textContent)`,
    )
    await client.screenshot('ueberfaellig-heute.png')

    expect(inList).toEqual(['Tagesabschluss', 'Steuererklärung'])
    expect(headings[0]).toBe('Überfällig · 2')
    expect(inToday).toEqual(inList)
  })
})
