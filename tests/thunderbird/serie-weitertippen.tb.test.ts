// Ein Vorkommen ändern, für die ganze Serie speichern und weitertippen: Das nächste Speichern
// fragt wieder nach dem Umfang, und «nur dieser» trifft das Vorkommen, das im Feld steht.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CalendarItems, Item } from '../../src/core/calendar/types'
import { atMinutes, startOfDay } from '../../src/core/time/days'
import { addDays, startOfWeek } from '../../src/core/time/week'
import { ics } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId: string

const monday = startOfWeek(startOfDay(Date.now()))
/** Zeitpunkt in der gezeigten Woche; `day` 0 ist Montag */
const at = (day: number, hour: number) => atMinutes(addDays(monday, day), hour * 60)
const SAVE = '.panel [data-act="save"]'
const TITLE = '.panel [data-f="title"]'

/** Wie das Experiment: Die Kennung eines Vorkommens ist sein Beginn */
const idAt = (ms: number) =>
  new Date(ms).toISOString().replaceAll('-', '').replaceAll(':', '').replace('.000', '')

/** Titel und Beginn aller Vorkommen, nach Beginn geordnet */
async function occurrences(id: string): Promise<[string, number | null][]> {
  const read = await client.api<CalendarItems[]>(`getItems(${monday}, ${addDays(monday, 7)})`)
  return (read.find((result) => result.calendarId === calendarId)?.items ?? [])
    .filter((item: Item) => item.id === id)
    .toSorted((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0))
    .map(({ title, startMs }) => [title, startMs])
}

const open = async (id: string, startMs: number) => {
  const block = `.blk[data-item="${id}"][data-key*="${idAt(startMs)}"]`
  await client.waitForElements(block)
  await client.press(block)
  await client.waitForElements('.panel')
}
const closed = () =>
  client.waitFor('Feld geschlossen', async () => (await client.texts('.panel')).length === 0)

/** Antwortet «ganze Serie» und tippt im selben Zug weiter, bevor Thunderbird gespeichert hat */
const answerAllAndType = (title: string) =>
  client.page(`
    const doc = content.document;
    doc.querySelector('.dlg [data-answer="all"]').click();
    const field = doc.querySelector(${JSON.stringify(TITLE)});
    field.value = ${JSON.stringify(title)};
    field.dispatchEvent(new content.Event('input', { bubbles: true }));
  `)

// Alles erfunden.
beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  calendarId = await client.createCalendar('Arbeit', '#1f6feb')
  const series = (uid: string, hour: number) =>
    `BEGIN:VEVENT
     UID:${uid}
     SUMMARY:${uid}
     DTSTART:${idAt(at(0, hour))}
     DTEND:${idAt(at(0, hour + 1))}
     RRULE:FREQ=DAILY;COUNT=3
     END:VEVENT`
  await client.addIcs(calendarId, ics(series('Sitzung', 9), series('Probe', 14)))
  await client.openCalendarTab()
  await client.waitForElements('.blk', 6)
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Weitertippen nach «ganze Serie» im echten Thunderbird', () => {
  it('fragt nach einer neuen Zeit wieder, und «nur dieser» trifft das verschobene Vorkommen', async () => {
    await open('Sitzung', at(1, 9))
    await client.fill('.panel [data-f="startTime"]', '11:00')
    await client.click(SAVE)
    await client.waitForElements('.dlg [data-answer="all"]')

    await answerAllAndType('Sitzung Bau')
    await client.waitFor(
      'Serie verschoben',
      async () => (await occurrences('Sitzung'))[0]?.[1] === at(0, 11),
    )
    await client.waitForElements('.toast')
    expect(await client.values(TITLE)).toEqual(['Sitzung Bau'])
    await client.click(SAVE)
    await client.waitForElements('.dlg [data-answer="this"]')
    await client.click('.dlg [data-answer="this"]')

    await closed()
    expect(await occurrences('Sitzung')).toEqual([
      ['Sitzung', at(0, 11)],
      ['Sitzung Bau', at(1, 11)],
      ['Sitzung', at(2, 11)],
    ])
  })

  it('auch wenn die Zeit gleich blieb', async () => {
    await open('Probe', at(1, 14))
    await client.fill('.panel [data-f="location"]', 'Zimmer 3')
    await client.click(SAVE)
    await client.waitForElements('.dlg [data-answer="all"]')

    await answerAllAndType('Probe Chor')
    await client.waitFor('Serie gespeichert', async () =>
      (await client.storedIcs(calendarId, 'Probe'))?.includes('LOCATION:Zimmer 3'),
    )
    await client.waitForElements('.toast')
    await client.click(SAVE)
    await client.waitForElements('.dlg [data-answer="this"]')
    await client.click('.dlg [data-answer="this"]')

    await closed()
    expect(await occurrences('Probe')).toEqual([
      ['Probe', at(0, 14)],
      ['Probe Chor', at(1, 14)],
      ['Probe', at(2, 14)],
    ])
  })
})
