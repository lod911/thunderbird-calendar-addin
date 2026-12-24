import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CalendarItems, Item } from '../../src/core/calendar/types'
import { atMinutes, startOfDay } from '../../src/core/time/days'
import { addDays, startOfWeek } from '../../src/core/time/week'
import { ics, icsEvent } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId: string

const today = startOfDay(Date.now())
const monday = startOfWeek(today)
const tomorrow = addDays(today, 1)
const panel = (name: string) => `.panel [data-f="${name}"]`

const itemsOf = (results: CalendarItems[]) =>
  results.find((result) => result.calendarId === calendarId)?.items ?? []
async function stored(id: string): Promise<Item | undefined> {
  const read = await client.api<CalendarItems[]>(`getItems(${monday}, ${addDays(monday, 14)})`)
  return itemsOf(read).find((item) => item.id === id)
}
const tasks = async () => itemsOf(await client.api<CalendarItems[]>(`getTasks("all")`))
const toast = async () => (await client.texts('.toast .msg'))[0]
const closed = () =>
  client.waitFor('Feld geschlossen', async () => (await client.texts('.panel')).length === 0)

// Alles erfunden.
beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  calendarId = await client.createCalendar('Arbeit', '#1f6feb')
  await client.addIcs(
    calendarId,
    ics(
      icsEvent({
        uid: 'sitzung',
        title: 'Sitzung',
        startMs: atMinutes(today, 9 * 60),
        endMs: atMinutes(today, 10 * 60),
      }),
      icsEvent({
        uid: 'kunde',
        title: 'Kundentermin',
        startMs: atMinutes(today, 13 * 60),
        endMs: atMinutes(today, 14 * 60),
      }),
    ),
  )
  await client.openCalendarTab()
  await client.waitForElements('.blk', 2)
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Seitliches Feld im echten Thunderbird', () => {
  it('legt eine neue Aufgabe im Standardkalender an', async () => {
    await client.click('.tb [data-act="new-task"]')
    await client.waitForElements('.panel')
    expect(await client.texts(`${panel('calendar')} option`)).toContain('Arbeit (lokal)')
    await client.fill(panel('title'), 'Offerte schreiben')

    await client.click('.panel [data-act="save"]')

    const task = await client.waitFor('Aufgabe gespeichert', async () =>
      (await tasks()).find((entry) => entry.title === 'Offerte schreiben'),
    )
    expect(task).toMatchObject({
      type: 'task',
      startMs: atMinutes(tomorrow, 8 * 60),
      endMs: atMinutes(tomorrow, 8 * 60 + 30),
    })
    expect(await toast()).toMatch(/^Aufgabe gespeichert in «Arbeit»: .+, 08:00$/)
    await closed()
  })

  it('zeigt einen Termin, warnt bei Überschneidung und speichert die neue Zeit', async () => {
    await client.press('.blk[data-item="sitzung"]')
    await client.waitForElements('.panel')
    expect(await client.values(panel('title'))).toEqual(['Sitzung'])
    expect(await client.values(panel('startTime'))).toEqual(['09:00'])

    await client.fill(panel('startTime'), '13:30')
    await client.fill(panel('reminder'), '15')
    await client.fill(panel('location'), 'Zimmer 3')

    expect(await client.waitForElements('.panel .dayp.warn')).toEqual([
      'Überschneidet sich mit Kundentermin (13:00–14:00)',
    ])
    await client.screenshot('feld-termin.png')
    await client.click('.panel [data-act="save"]')

    await client.waitFor(
      'Termin gespeichert',
      async () => (await stored('sitzung'))?.startMs === atMinutes(today, 13 * 60 + 30),
    )
    expect(await stored('sitzung')).toMatchObject({
      endMs: atMinutes(today, 14 * 60 + 30),
      location: 'Zimmer 3',
      reminders: [{ minutesBefore: 15 }],
    })
    await closed()
  })

  it('löscht den Termin aus dem Feld; «Rückgängig» bringt ihn samt Ort zurück', async () => {
    await client.press('.blk[data-item="sitzung"]')
    await client.waitForElements('.panel')

    await client.click('.panel [data-act="delete"]')
    await client.waitFor('gelöscht', async () => !(await stored('sitzung')))
    expect(await toast()).toBe('Gelöscht: Sitzung')
    await client.click('.toast [data-act="undo"]')

    const back = await client.waitFor('zurück', () => stored('sitzung'))
    expect(back).toMatchObject({ title: 'Sitzung', location: 'Zimmer 3' })
  })

  it('wandelt den Termin über den Umschalter in eine Aufgabe um', async () => {
    await client.waitForElements('.blk[data-item="sitzung"]')
    await client.press('.blk[data-item="sitzung"]')
    await client.waitForElements('.panel')

    await client.click('.panel .ph [data-type="task"]')
    await client.click('.panel [data-act="save"]')

    const task = await client.waitFor('umgewandelt', async () =>
      (await tasks()).find((entry) => entry.title === 'Sitzung'),
    )
    expect(task).toMatchObject({
      type: 'task',
      startMs: atMinutes(today, 13 * 60 + 30),
      endMs: atMinutes(today, 14 * 60 + 30),
      location: 'Zimmer 3',
    })
    expect(await toast()).toMatch(/^In Aufgabe umgewandelt: Sitzung · .+, 13:30$/)
  })

  it('zeigt das Feld für einen neuen Termin auch im dunkeln Farbschema', async () => {
    await client.setDark(true)
    await client.click('.tb [data-act="new-event"]')
    await client.waitForElements('.panel')
    await client.fill(panel('title'), 'Offsite')
    await client.fill(panel('repeat'), 'weekly')

    expect(await client.texts(panel('until'))).toEqual(['ohne Ende'])
    await client.screenshot('feld-dunkel.png')
    await client.click('.panel [data-act="cancel"]')
    await client.setDark(false)
    await closed()
  })
})
