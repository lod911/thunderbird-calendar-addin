import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { CalendarItems, Item } from '../../src/core/calendar/types'
import { atMinutes, isoDate } from '../../src/core/time/days'
import { addDays, startOfWeek } from '../../src/core/time/week'
import { ics, icsEvent } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId: string

const HOUR_PX = 44
const monday = startOfWeek(Date.now())
const day = (offset: number, hour = 0, minute = 0) =>
  atMinutes(addDays(monday, offset), hour * 60 + minute)
/** Punkt in einer Tagesspalte des Rasters, an dem ein gegriffener Block um `minute` beginnt */
const inColumn = (minute: number) => ({ x: 30, y: (minute / 60) * HOUR_PX + 6 })
const column = (offset: number) => `.tgc[data-date="${isoDate(day(offset))}"]`
const block = (id: string) => `.blk[data-item="${id}"]`

// Alles erfunden. Das Testkonto des Profils ist ben.muster@example.com. Der Organisator steht
// wie bei vielen Servern selbst unter den Teilnehmern; als Eingeladener zählt er nicht (V113).
const INVITED = [
  'ORGANIZER;CN=Ben Muster:mailto:ben.muster@example.com',
  'ATTENDEE;CN=Ben Muster;PARTSTAT=ACCEPTED:mailto:ben.muster@example.com',
  'ATTENDEE;CN=Anna Beispiel;PARTSTAT=ACCEPTED:mailto:anna@example.com',
  'ATTENDEE;CN=Cara Probe;PARTSTAT=NEEDS-ACTION:mailto:cara@example.com',
]

async function stored(id: string): Promise<Item | undefined> {
  const read = await client.api<CalendarItems[]>(
    `getItems(${day(0)}, ${day(7)}, ${JSON.stringify([calendarId])})`,
  )
  return read[0]?.items.find((item) => item.id === id)
}

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  calendarId = await client.createCalendar('Arbeit', '#1f6feb')
  await client.addIcs(
    calendarId,
    ics(
      icsEvent({ uid: 'sitzung', title: 'Sitzung', startMs: day(1, 9), endMs: day(1, 10) }),
      icsEvent({ uid: 'kunde', title: 'Kundentermin', startMs: day(3, 13), endMs: day(3, 14) }),
      icsEvent({
        uid: 'runde',
        title: 'Runde mit Gästen',
        startMs: day(2, 9),
        endMs: day(2, 10),
        extra: INVITED,
      }),
    ),
  )
  await client.openCalendarWeek()
  await client.catchInvitations()
  await client.waitForElements('.blk', 3)
})
afterAll(async () => {
  await thunderbird?.stop()
})
beforeEach(async () => {
  await client.sentInvitations()
})

describe('Ziehen im echten Thunderbird', () => {
  it('zeigt beim Ziehen Etikett und Rahmen, auch die Überschneidung', async () => {
    await client.drag(block('sitzung'), column(3), inColumn(13 * 60 + 30), false)

    expect(await client.texts('.ghost')).toEqual(['Sitzung · überschneidet: Kundentermin'])
    expect(await client.texts('.pv.bad')).toEqual(['13:30–14:30 · überschneidet: Kundentermin'])
    await client.screenshot('ziehen.png')

    await client.page(
      'content.document.dispatchEvent(new content.KeyboardEvent("keydown", { key: "Escape" }))',
    )
    expect(await client.texts('.ghost')).toEqual([])
  })

  it('speichert den Termin dort, wo losgelassen wird, in Thunderbirds Kalender', async () => {
    await client.drag(block('sitzung'), column(4), inColumn(10 * 60 + 15))

    await client.waitFor(
      'gespeichert',
      async () => (await stored('sitzung'))?.startMs === day(4, 10, 15),
    )
    expect((await stored('sitzung'))?.endMs).toBe(day(4, 11, 15))
    expect((await client.texts('.toast .msg'))[0]).toMatch(/^Verschoben auf Fr\. .+, 10:15–11:15$/)
    await client.screenshot('ziehen-meldung.png')
  })

  it('macht das Verschieben mit «Rückgängig» wieder ungeschehen', async () => {
    await client.click('.toast [data-act="undo"]')

    await client.waitFor('zurück', async () => (await stored('sitzung'))?.startMs === day(1, 9))
    expect(await client.sentInvitations()).toEqual([])
  })

  it('fragt bei einem Termin mit Eingeladenen und verschickt ohne Ja nichts', async () => {
    await client.drag(block('runde'), column(2), inColumn(11 * 60))

    await client.waitForElements('.dlg')
    expect(await client.texts('.dlg h2')).toEqual(['Eingeladene benachrichtigen?'])
    expect(await client.texts('.dlg p')).toEqual([
      'Du hast zu «Runde mit Gästen» 2 Personen eingeladen. ' +
        'Sollen sie eine Mail mit der Änderung erhalten?',
    ])
    expect((await stored('runde'))?.startMs).toBe(day(2, 9))
    await client.screenshot('ziehen-frage.png')

    await client.click('.dlg [data-answer="silent"]')

    await client.waitFor('gespeichert', async () => (await stored('runde'))?.startMs === day(2, 11))
    expect(await client.sentInvitations()).toEqual([])
  })

  it('verschickt mit «Benachrichtigen» die Änderung an die Eingeladenen', async () => {
    await client.drag(block('runde'), column(2), inColumn(14 * 60))
    await client.waitForElements('.dlg')

    await client.click('.dlg [data-answer="notify"]')

    await client.waitFor('gespeichert', async () => (await stored('runde'))?.startMs === day(2, 14))
    const sent = await client.waitFor('Mitteilung', async () => {
      const caught = await client.sentInvitations()
      return caught.length > 0 ? caught : null
    })
    expect(sent.map(({ method, to }) => [method, to])).toEqual([
      ['REQUEST', ['mailto:anna@example.com', 'mailto:cara@example.com']],
    ])
    expect((await client.texts('.toast .msg'))[0]).toMatch(/ · Eingeladene benachrichtigt$/)
    // Auch die ältere Meldung zum selben Termin bietet kein «Rückgängig» mehr an
    expect(await client.texts('.toast [data-act="undo"]')).toEqual([])
  })

  it('verlängert einen Termin am unteren Rand', async () => {
    // Der Griff wird einen Pixel über der Unterkante des Blocks gefasst
    await client.drag(`${block('kunde')} .rz`, column(3), { x: 30, y: 15 * HOUR_PX - 1 })

    await client.waitFor('gespeichert', async () => (await stored('kunde'))?.endMs === day(3, 15))
    expect((await stored('kunde'))?.startMs).toBe(day(3, 13))
    expect((await client.texts('.toast .msg'))[0]).toMatch(/^Dauer geändert: Do\. .+, 13:00–15:00$/)
  })
})
