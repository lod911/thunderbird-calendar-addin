// K12.15: «Eintrag zeigen» von aussen im echten Thunderbird. Das Test-Add-in «geschwister» trägt
// die Kennung eines anderen Linus-Add-ins und nennt Linus-Kalender einen Eintrag, wie es eine
// Suche täte; «fremd» trägt eine unbekannte Kennung. Alles erfunden.
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { atMinutes, startOfDay } from '../../src/core/time/days'
import { addDays } from '../../src/core/time/week'
import { ics, icsDay, icsEvent, icsTask } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const ADDINS = path.join(import.meta.dirname, 'addins')
const SIBLING_PAGE = 'geschwister.html'
const FOREIGN_PAGE = 'fremd.html'
const LINUS_CALENDAR_ID = 'calendar-addin@lod911'

let thunderbird: RunningThunderbird
let client: CalendarClient
let workId: string

const today = startOfDay(Date.now())
const at = (offset: number, hour: number) => atMinutes(addDays(today, offset), hour * 60)
const allDay = (offset: number) => {
  const day = addDays(today, offset)
  return { startMs: day, endMs: day, isAllDay: true }
}

/** Schickt die Frage aus der Seite des Test-Add-ins an Linus-Kalender. `null`: keine Antwort */
async function ask(message: object, pagePart = SIBLING_PAGE): Promise<{ handled: boolean } | null> {
  const json = await client.inPopup(pagePart, () =>
    client.page<string>(
      `const page = content.wrappedJSObject;
       try {
         const answer = await page.browser.runtime.sendMessage(
           ${JSON.stringify(LINUS_CALENDAR_ID)}, page.JSON.parse(${JSON.stringify(JSON.stringify(message))}));
         return page.JSON.stringify(answer ?? null);
       } catch (error) {
         return page.JSON.stringify(null);
       }`,
    ),
  )
  return JSON.parse(json) as { handled: boolean } | null
}
const show = (id: string, more: object = {}, pagePart = SIBLING_PAGE) =>
  ask({ type: 'showItem', calendarId: workId, id, ...more }, pagePart)

const tasksShown = () => client.waitFor('Tab der Aufgaben vorn', () => client.isTasksTabShown())
const calendarShown = () => client.waitFor('Kalender-Tab vorn', () => client.isCalendarTabShown())
const fieldTitle = async () => (await client.values('.panel [data-f="title"]'))[0] ?? null
const fieldShows = (title: string) =>
  client.waitFor(`Feld «${title}»`, async () => (await fieldTitle()) === title)
async function closePanel(): Promise<void> {
  if ((await client.texts('.panel')).length > 0) await client.click('.panel [data-act="cancel"]')
  await client.waitFor('Feld zu', async () => (await client.texts('.panel')).length === 0)
}
/** Ob die Zeile ganz im sichtbaren Teil der Seite liegt */
const isRowInSight = (id: string) =>
  client.page<boolean>(
    `const box = content.document
       .querySelector('.ttable tr.trow[data-id="${id}"]')?.getBoundingClientRect();
     return Boolean(box) && box.top >= 0 && box.bottom <= content.innerHeight;`,
  )

beforeAll(async () => {
  thunderbird = await startThunderbird({
    extraAddons: [path.join(ADDINS, 'geschwister'), path.join(ADDINS, 'fremd')],
  })
  client = new CalendarClient(thunderbird)
  workId = await client.createCalendar('Arbeit', '#1f6feb')
  await client.addMailAccount()
  await client.addIcs(
    workId,
    ics(
      icsEvent({ uid: 'messe', title: 'Messe Basel', startMs: at(23, 9), endMs: at(23, 17) }),
      icsEvent({
        uid: 'jour-fixe',
        title: 'Jour fixe',
        startMs: at(-70, 10),
        endMs: at(-70, 11),
        extra: ['RRULE:FREQ=WEEKLY'],
      }),
      icsEvent({
        uid: 'kurs',
        title: 'Kurs Erste Hilfe',
        startMs: at(-70, 18),
        endMs: at(-70, 20),
        extra: ['RRULE:FREQ=WEEKLY;COUNT=3'],
      }),
      icsTask({ uid: 'offerte', title: 'Offerte Beispiel AG senden', ...allDay(1) }),
      icsTask({
        uid: 'wochenbericht',
        title: 'Wochenbericht',
        ...allDay(-14),
        extra: ['RRULE:FREQ=WEEKLY'],
      }),
      icsTask({ uid: 'bericht', title: 'Bericht lesen' }),
      icsTask({
        uid: 'rueckruf',
        title: 'Rückruf Muster',
        ...allDay(-3),
        extra: ['STATUS:COMPLETED', 'PERCENT-COMPLETE:100'],
      }),
      ...Array.from({ length: 60 }, (_, index) =>
        icsTask({ uid: `ablage-${index}`, title: `Ablage ${index}`, ...allDay(40) }),
      ),
    ),
  )
  await client.waitFor('Seiten der Test-Add-ins', async () => {
    const urls = await client.popupUrls()
    return [SIBLING_PAGE, FOREIGN_PAGE].every((page) => urls.some((url) => url.endsWith(page)))
  })
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('«Eintrag zeigen» von aussen: Termine', () => {
  it('öffnet für einen Termin den Kalender-Tab in dessen Woche, gewählt und mit offenem Feld', async () => {
    expect(await client.isCalendarTabShown()).toBe(false)

    expect(await show('messe')).toEqual({ handled: true })

    await calendarShown()
    await client.waitForElements('[data-item="messe"].sel')
    await fieldShows('Messe Basel')
    await client.screenshot('eintrag-zeigen-termin.png')
    await closePanel()
  })

  it('zeigt von einer Serie ohne genanntes Vorkommen das nächste', async () => {
    expect(await show('jour-fixe')).toEqual({ handled: true })

    await fieldShows('Jour fixe')
    const [key] = await client.page<string[]>(
      `return [...content.document.querySelectorAll('[data-item="jour-fixe"].sel')]
         .map((card) => card.getAttribute('data-key'));`,
    )
    // Die Serie begann vor zehn Wochen. Gewählt ist ein Vorkommen von heute an, nicht ihr Anfang;
    // seine Kennung endet mit dem Tag in Weltzeit, darum ein Tag Spielraum.
    const occurrenceDay = Number(key?.split('\n')[2]?.slice(0, 8))
    expect(occurrenceDay).toBeGreaterThanOrEqual(Number(icsDay(addDays(today, -1))))
    expect(occurrenceDay).toBeLessThanOrEqual(Number(icsDay(addDays(today, 8))))
    await closePanel()
  })

  it('zeigt von einer Serie, die vorbei ist, das letzte Vorkommen, und ein genanntes Vorkommen genau', async () => {
    const selectedDay = async () => {
      const [key] = await client.page<string[]>(
        `return [...content.document.querySelectorAll('[data-item="kurs"].sel')]
           .map((card) => card.getAttribute('data-key'));`,
      )
      return key?.split('\n')[2]?.slice(0, 8) ?? null
    }

    expect(await show('kurs')).toEqual({ handled: true })
    await fieldShows('Kurs Erste Hilfe')
    expect(await selectedDay()).toBe(icsDay(addDays(today, -56)))
    await closePanel()

    const second = `${icsDay(addDays(today, -63))}T180000`
    expect(await show('kurs', { recurrenceId: second })).toEqual({ handled: true })
    await client.waitFor('zweites Vorkommen gewählt', async () => {
      return (await selectedDay()) === icsDay(addDays(today, -63))
    })
    await fieldShows('Kurs Erste Hilfe')
    await closePanel()
  })

  it('zeigt einen Termin im Kalender-Tab, auch wenn «Linus-Aufgaben» verlangt ist', async () => {
    await client.openTasksTab()

    expect(await show('messe', { target: 'tasks' })).toEqual({ handled: true })

    await calendarShown()
    await fieldShows('Messe Basel')
    await closePanel()
    await client.closeTasksTab()
  })
})

describe('«Eintrag zeigen» von aussen: Aufgaben', () => {
  it('öffnet für eine Aufgabe den Tab «Linus-Aufgaben», ihre Zeile hervorgehoben, ihr Feld offen', async () => {
    expect(await client.isTasksTabShown()).toBe(false)

    expect(await show('offerte')).toEqual({ handled: true })

    await tasksShown()
    await fieldShows('Offerte Beispiel AG senden')
    await client.waitForElements('.ttable tr.trow.open[data-id="offerte"]')
    expect(await client.texts('.tb .vw')).toEqual(['Offen'])
    await client.screenshot('eintrag-zeigen-aufgabe.png')
    await closePanel()
  })

  it('wechselt auf «Alle Aufgaben», wenn die Ansicht die Aufgabe verdeckt, und sagt es', async () => {
    expect(await client.texts('.ttable tr.trow[data-id="rueckruf"]')).toEqual([])

    expect(await show('rueckruf')).toEqual({ handled: true })

    await fieldShows('Rückruf Muster')
    await client.waitForElements('.ttable tr.trow.open[data-id="rueckruf"]')
    expect(await client.texts('.tb .vw')).toEqual(['Alle Aufgaben'])
    expect(await client.texts('.toast .msg')).toEqual([
      'Ansicht «Alle Aufgaben» ohne Suche und Filter: So ist die Aufgabe zu sehen.',
    ])
    await closePanel()
  })

  it('rollt eine Zeile ausserhalb des Bilds ins Bild', async () => {
    // Die Tabelle steht nach dem letzten Zeigen am Ende: Die erste der sechzig ist weit oben
    const far = await client.page<string>(
      `return content.document.querySelector('.ttable tr.trow[data-id^="ablage-"]').dataset.id;`,
    )
    expect(await isRowInSight(far)).toBe(false)

    expect(await show(far)).toEqual({ handled: true })

    await client.waitForElements(`.ttable tr.trow.open[data-id="${far}"]`)
    await client.waitFor('Zeile im Bild', () => isRowInSight(far))
    await closePanel()
  })

  it('zeigt von einer Serie von Aufgaben ihre eine Zeile', async () => {
    expect(await show('wochenbericht')).toEqual({ handled: true })

    await fieldShows('Wochenbericht')
    await client.waitForElements('.ttable tr.trow.open[data-id="wochenbericht"]')
    await closePanel()
  })

  it('zeigt eine Aufgabe mit Datum auf Wunsch im Kalender-Tab, eine ohne Datum trotzdem in der Tabelle', async () => {
    expect(await show('offerte', { target: 'calendar' })).toEqual({ handled: true })
    await calendarShown()
    await fieldShows('Offerte Beispiel AG senden')
    await closePanel()

    expect(await show('bericht', { target: 'calendar' })).toEqual({ handled: true })
    await tasksShown()
    await fieldShows('Bericht lesen')
    await closePanel()
  })

  it('weckt den schlafenden Hintergrund und öffnet den geschlossenen Tab samt Feld', async () => {
    await client.closeTasksTab()
    await client.terminateBackground()
    expect(await client.isBackgroundRunning()).toBe(false)

    expect(await show('bericht')).toEqual({ handled: true })

    await tasksShown()
    await fieldShows('Bericht lesen')
    await client.waitForElements('.ttable tr.trow.open[data-id="bericht"]')
    await closePanel()
  })
})

describe('«Eintrag zeigen» von aussen: was nicht geht', () => {
  it('öffnet nichts für einen Eintrag, den es nicht gibt', async () => {
    await client.closeTasksTab()
    await client.closeCalendarTab()

    expect(await show('gibt-es-nicht')).toEqual({ handled: false })
    expect(await ask({ type: 'showItem', calendarId: 'kein-kalender', id: 'messe' })).toEqual({
      handled: false,
    })
    expect(await show('jour-fixe', { recurrenceId: '19990101T100000Z' })).toEqual({
      handled: false,
    })
    expect(await show('messe', { target: 'mail' })).toEqual({ handled: false })

    expect(await client.isCalendarTabShown()).toBe(false)
    expect(await client.isTasksTabShown()).toBe(false)
    expect(await client.calendarTabCount()).toBe(0)
  })

  it('antwortet einem Add-in mit fremder Kennung nicht', async () => {
    expect(await show('messe', {}, FOREIGN_PAGE)).toBeNull()

    expect(await client.isCalendarTabShown()).toBe(false)
    expect(await client.calendarTabCount()).toBe(0)
  })
})
