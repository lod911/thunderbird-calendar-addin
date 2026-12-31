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
const titleIs = (title: string) =>
  client.waitFor(`«${title}» im Feld`, async () => (await client.values(TITLE))[0] === title)
const bringBack = (index: number) =>
  `.toast.kept:nth-child(${index + 1} of .toast.kept) [data-act="more"]`

/** Nummer des Hauptfensters, in dem der User gerade ist; 0 ist das zuerst geöffnete */
const windowInFront = () =>
  client.chrome<number>(
    `return [...Services.wm.getEnumerator('mail:3pane')]
       .indexOf(Services.wm.getMostRecentWindow('mail:3pane'));`,
  )
async function focusWindow(index: number): Promise<void> {
  await client.chrome(`[...Services.wm.getEnumerator('mail:3pane')][arguments[0]].focus();`, [
    index,
  ])
  await client.waitFor('Fenster vorn', async () => (await windowInFront()) === index)
}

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

it('nimmt die Meldung weg, sobald der Eintrag in Linus-Aufgaben gespeichert ist', async () => {
  await beginTask('Ablage')
  await pressTopButton('event')
  expect(await client.waitForElements(KEPT)).toEqual(['«Ablage» ist noch nicht gespeichert.'])

  await client.openTasksTab()
  await client.click('.panel [data-act="save"]')
  await client.waitFor('gespeichert', async () => (await client.texts(TITLE)).length === 0)

  await client.openCalendarTab()
  await noticeGone()
})

it('holt den angefangenen Termin aus Linus-Kalender zurück', async () => {
  await pressTopButton('event')
  await client.fill(TITLE, 'Sitzung')

  await client.openTasksTab()
  await client.click('.tb [data-act="new-task"]')
  expect(await client.waitForElements(KEPT)).toEqual(['«Sitzung» ist noch nicht gespeichert.'])
  await client.click('.toast.kept [data-act="more"]')

  await client.waitFor('Linus-Kalender vorn', () => client.isCalendarTabShown())
  await titleIs('Sitzung')
  await client.closeCalendarTab()
  await client.closeTasksTab()
})

it('holt bei zwei Hauptfenstern das Fenster nach vorn, in dem der Eintrag steht', async () => {
  await beginTask('Im ersten Fenster')
  await client.openSecondMainWindow()
  try {
    await focusWindow(1)
    await beginTask('Im zweiten Fenster')
    await pressTopButton('event')

    const notices = await client.waitForElements(KEPT, 2)
    expect(notices.toSorted()).toEqual([
      '«Im ersten Fenster» ist noch nicht gespeichert.',
      '«Im zweiten Fenster» ist noch nicht gespeichert.',
    ])
    const calendarWindow = await windowInFront()

    await client.click(
      bringBack(notices.indexOf('«Im ersten Fenster» ist noch nicht gespeichert.')),
    )
    await client.waitFor('erstes Fenster vorn', async () => (await windowInFront()) === 0)
    await client.waitFor('Linus-Aufgaben vorn', () => client.isTasksTabShown())
    await titleIs('Im ersten Fenster')

    await focusWindow(calendarWindow)
    await client.openCalendarTab()
    expect(await client.waitForElements(KEPT)).toEqual([
      '«Im zweiten Fenster» ist noch nicht gespeichert.',
    ])
    await client.click(bringBack(0))
    await client.waitFor('zweites Fenster vorn', async () => (await windowInFront()) === 1)
    await client.waitFor('Linus-Aufgaben vorn', () => client.isTasksTabShown())
    await titleIs('Im zweiten Fenster')
  } finally {
    await client.closeSecondMainWindow()
  }
})
