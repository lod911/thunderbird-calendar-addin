// Ein in Linus-Aufgaben angefangener Eintrag geht nicht vergessen, wenn die Knöpfe oben in
// Linus-Kalender einen neuen öffnen.
import { afterAll, beforeAll, expect, it } from 'vitest'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  await client.createCalendar('Arbeit', '#1f6feb')
})
afterAll(async () => {
  await thunderbird?.stop()
})

const TITLE = '.panel [data-f="title"]'
const DESCRIPTION = '.panel [data-f="description"]'
const KEPT = '.toast.kept .msg'

/** Die Knöpfe «Termin» und «Aufgabe» in der obersten Leiste lösen diese Befehle aus */
async function pressTopButton(name: 'event' | 'todo'): Promise<void> {
  await client.chrome(`Services.wm.getMostRecentWindow('mail:3pane').goDoCommand(arguments[0]);`, [
    `calendar_new_${name}_command`,
  ])
  await client.waitFor('Linus-Kalender vorn', () => client.isCalendarTabShown())
  await client.waitForElements(TITLE)
}
async function beginTask(title: string): Promise<void> {
  await client.openTasksTab()
  await client.waitForElements('.tb [data-act="new-task"]')
  await client.click('.tb [data-act="new-task"]')
  await client.waitForElements(TITLE)
  await client.fill(TITLE, title)
}
const noticeGone = () =>
  client.waitFor('keine Meldung', async () => (await client.texts(KEPT)).length === 0)

it('holt den angefangenen Eintrag aus Linus-Aufgaben zurück, mit allen Eingaben', async () => {
  await beginTask('Offerte prüfen')
  await client.waitForElements('.panel .desc .dtb')
  await client.type(DESCRIPTION, [...'Beilagen lesen'])
  await beginTask('Protokoll')

  await pressTopButton('event')

  // Der beiseitegelegte und der offene Eintrag; die neueste Meldung steht oben
  expect(await client.waitForElements(KEPT, 2)).toEqual([
    '«Offerte prüfen» ist noch nicht gespeichert.',
    '«Protokoll» ist noch nicht gespeichert.',
  ])
  expect(await client.values(TITLE)).toEqual([''])

  await client.click('.toast.kept [data-act="more"]')

  await client.waitFor('Linus-Aufgaben vorn', () => client.isTasksTabShown())
  await client.waitFor('Eintrag im Feld', async () => {
    const [title] = await client.values(TITLE)
    return title === 'Offerte prüfen'
  })
  await client.waitFor('Beschreibung', async () => {
    const [text] = await client.texts(DESCRIPTION)
    return text?.trim() === 'Beilagen lesen'
  })

  // Neu geladen ist der Eintrag weg: Die Meldung verschwindet
  await pressTopButton('todo')
  await client.waitForElements(KEPT)
  await client.openTasksTab()
  await client.page(`content.location.reload();`)
  await client.openCalendarTab()
  await noticeGone()

  // Ebenso, wenn die Lasche zugeht
  await beginTask('Rechnung')
  await pressTopButton('event')
  expect(await client.waitForElements(KEPT)).toEqual(['«Rechnung» ist noch nicht gespeichert.'])
  await client.closeTasksTab()
  await noticeGone()
})
