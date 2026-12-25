// V177: «Kalender einrichten …» in der Seitenleiste öffnet Thunderbirds eigene Fenster für einen
// neuen Kalender, die Eigenschaften und das Entfernen, ohne den alten Kalender-Tab.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CalendarItems } from '../../src/core/calendar/types'
import { startOfDay } from '../../src/core/time/days'
import { ics, icsEvent } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient
let workId: string
let clubId: string

const ROW = '.side [data-section="calendars"] [data-act="setup"]'
const sideNames = () => client.texts('.side .calrow .nm')
async function openMenu(): Promise<void> {
  await client.show(ROW)
  await client.click(ROW)
  await client.waitForElements('.ctx [role="menuitem"]')
}

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  workId = await client.createCalendar('Arbeit', '#1f6feb')
  clubId = await client.createCalendar('Verein', '#1a7f37')
  await client.openCalendarTab()
  await client.waitFor('übernommen', () => client.old<boolean>('isTakenOver()'))
  await client.waitFor('Kalender in der Seitenleiste', async () =>
    (await sideNames()).includes('Verein'),
  )
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('«Kalender einrichten …» (V177)', () => {
  it('steht unter den Kalendern und nennt je Kalender Eigenschaften und Entfernen', async () => {
    expect(await client.texts(ROW)).toEqual(['Kalender einrichten …'])

    await openMenu()

    const labels = await client.texts('.ctx .lb')
    expect(labels[0]).toBe('Kalender einrichten')
    expect(labels).toEqual(expect.arrayContaining(['Arbeit', 'Verein']))
    expect(await client.texts(`.ctx [data-calendar="${clubId}"]`)).toEqual([
      'Eigenschaften …',
      'Entfernen …',
    ])
    await client.screenshot('einrichten-menue.png')
    await client.setDark(true)
    await client.screenshot('einrichten-menue-dunkel.png')
    await client.setDark(false)
  })

  it('öffnet Thunderbirds Fenster für einen neuen Kalender, ohne den alten Kalender-Tab', async () => {
    await client.click('.ctx [data-cmd="new"]')

    await client.waitFor('Fenster «Neuer Kalender»', async () =>
      (await client.setupWindows()).some((win) => win.kind === 'new'),
    )
    expect(await client.setupWindows()).toEqual([{ kind: 'new', calendar: null }])
    expect(await client.oldTabs()).toEqual([])
    expect(await client.texts('.ctx')).toEqual([])
    await client.closeSetupWindows()
  })

  it('öffnet die Eigenschaften des gewählten Kalenders', async () => {
    await openMenu()

    await client.click(`.ctx [data-cmd="properties"][data-calendar="${clubId}"]`)

    await client.waitFor('Fenster «Eigenschaften»', async () =>
      (await client.setupWindows()).some((win) => win.kind === 'properties'),
    )
    expect(await client.setupWindows()).toEqual([{ kind: 'properties', calendar: 'Verein' }])
    expect(await client.oldTabs()).toEqual([])
    await client.closeSetupWindows()
  })

  it('fragt vor dem Entfernen mit Thunderbirds eigener Rückfrage; «Abbrechen» lässt alles stehen', async () => {
    await openMenu()

    await client.click(`.ctx [data-cmd="remove"][data-calendar="${clubId}"]`)

    const question = await client.waitFor('Rückfrage', () => client.openQuestion())
    expect(question).toContain('Verein')
    await client.answerQuestion(false)
    await client.waitFor('Rückfrage zu', async () => (await client.openQuestion()) === null)
    expect(await client.calendarNames()).toContain('Verein')
  })

  it('entfernt den Kalender nach der Bestätigung; die Seitenleiste zieht nach', async () => {
    // Thunderbird sperrt «Löschen» zuerst kurz gegen versehentliches Bestätigen; der Test wartet nicht
    await client.chrome(`Services.prefs.setIntPref('security.dialog_enable_delay', 0);`)
    await openMenu()
    await client.click(`.ctx [data-cmd="remove"][data-calendar="${clubId}"]`)
    await client.waitFor('Rückfrage', () => client.openQuestion())

    await client.answerQuestion(true)

    await client.waitFor(
      'Kalender entfernt',
      async () => !(await client.calendarNames()).includes('Verein'),
    )
    await client.waitFor(
      'Seitenleiste ohne den Kalender',
      async () => !(await sideNames()).includes('Verein'),
    )
    expect(await sideNames()).toContain('Arbeit')
  })

  it('lehnt einen Kalender ab, den es nicht mehr gibt, und öffnet nichts', async () => {
    await expect(client.old(`openSetup('properties', 'gibt-es-nicht')`)).rejects.toThrow(
      'calendar-not-found',
    )
    await expect(client.old(`openSetup('remove', ${JSON.stringify(clubId)})`)).rejects.toThrow(
      'calendar-not-found',
    )

    expect(await client.setupWindows()).toEqual([])
    expect(await client.openQuestion()).toBeNull()
  })

  it('sagt bei «Mit Server synchronisieren», wenn kein Kalender auf einem Server liegt (V193)', async () => {
    await openMenu()

    await client.click('.ctx [data-cmd="refresh"]')

    expect(await client.waitForElements('.toast .msg')).toEqual([
      'Es gibt nichts zu synchronisieren: Kein Kalender liegt auf einem Server.',
    ])
  })

  it('holt mit «Mit Server synchronisieren», was anderswo in einen Kalender eingetragen wurde', async () => {
    // Ein Kalender aus einer Datei steht für einen Kalender auf einem Server: Thunderbird liest
    // ihn von sich aus erst nach einer halben Stunde wieder
    const file = path.join(thunderbird.profileDir, 'abgleich.ics')
    const noon = startOfDay(Date.now()) + 12 * 3_600_000
    const entry = (uid: string, title: string, hour: number) =>
      icsEvent({
        uid,
        title,
        startMs: noon + hour * 3_600_000,
        endMs: noon + (hour + 1) * 3_600_000,
      })
    fs.writeFileSync(file, ics(entry('alt', 'Schon da', 0)))
    const remoteId = await client.chrome<string>(
      `const { cal } = ChromeUtils.importESModule('resource:///modules/calendar/calUtils.sys.mjs');
       const file = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile);
       file.initWithPath(arguments[0]);
       const calendar = cal.manager.createCalendar('ics', Services.io.newFileURI(file));
       calendar.name = 'Geteilt';
       cal.manager.registerCalendar(calendar);
       return calendar.id;`,
      [file],
    )
    const titles = async () =>
      (
        await client.api<CalendarItems[]>(
          `getItems(${noon - 86_400_000}, ${noon + 86_400_000}, ${JSON.stringify([remoteId])})`,
        )
      ).flatMap((result) => result.items.map((item) => item.title))
    await client.waitFor('Kalender gelesen', async () => (await titles()).includes('Schon da'))
    fs.writeFileSync(file, ics(entry('alt', 'Schon da', 0), entry('neu', 'Neu vom Telefon', 2)))
    await openMenu()

    await client.click('.ctx [data-cmd="refresh"]')

    await client.waitFor('Meldung', async () =>
      (await client.texts('.toast .msg')).includes('Die Synchronisation läuft.'),
    )
    await client.waitFor('neuer Eintrag gelesen', async () =>
      (await titles()).includes('Neu vom Telefon'),
    )
    expect(await client.oldTabs()).toEqual([])
  })

  it('geht auch, wenn alles Alte wieder eingeblendet ist', async () => {
    await client.setTakeover(false)
    await openMenu()

    await client.click(`.ctx [data-cmd="properties"][data-calendar="${workId}"]`)

    await client.waitFor('Fenster «Eigenschaften»', async () =>
      (await client.setupWindows()).some((win) => win.calendar === 'Arbeit'),
    )
    await client.closeSetupWindows()
    await client.setTakeover(true)
  })
})
