// K7.3: Die Übernahme ist der Standard; der Schalter «Alles Alte wieder einblenden» nimmt sie
// sofort zurück, und an einem Thunderbird, dem eine Stelle fehlt, bleibt alles Alte (V81, V182).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient

const OLD = ['#calendarButton', '#tasksButton']
const BOX = '[role="dialog"].setd [data-row="show-old"]'
const FIRST = '[data-note="takeover-first"]'
const FAILED = '[data-note="takeover-failed"]'

const shown = () => client.shownInMainWindows(OLD)
const takenOver = () => client.old<boolean>('isTakenOver()')
const box = () =>
  client.page<{ isChecked: boolean; isDisabled: boolean } | null>(`
    const input = content.document.querySelector(${JSON.stringify(`${BOX} input`)});
    return input && { isChecked: input.checked, isDisabled: input.disabled };
  `)
async function openSettings(): Promise<void> {
  await client.click('.tb [data-act="settings"]')
  await client.waitForElements(BOX)
}
async function closeSettings(): Promise<void> {
  await client.click('[role="dialog"].setd [data-act="close"]')
  await client.waitFor('Dialog zu', async () => (await client.texts(BOX)).length === 0)
}

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  await client.openCalendarTab({ keepNote: true })
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Die Übernahme ist der Standard (V182)', () => {
  it('ersetzt Thunderbirds Kalender gleich nach der Installation, ohne Zutun', async () => {
    await client.waitFor('übernommen', takenOver)

    expect(await shown()).toEqual([[false, false]])
    expect(await client.spaceButtonTitle()).toBe('Linus-Kalender')
  })

  it('sagt es einmal im Kalender-Tab, mit «Verstanden»', async () => {
    expect(await client.waitForElements(`${FIRST} .msg`)).toEqual([
      'Linus-Kalender ersetzt jetzt Thunderbirds Kalender. Zurück geht es in den Einstellungen mit «Alles Alte wieder einblenden».',
    ])
    await client.screenshot('uebernahme-hinweis.png')
    await client.setDark(true)
    await client.screenshot('uebernahme-hinweis-dunkel.png')
    await client.setDark(false)

    await client.click(`${FIRST} [data-act="noticed"]`)

    await client.waitFor('Hinweis weg', async () => (await client.texts(FIRST)).length === 0)
  })

  it('zeigt den Hinweis nach dem erneuten Öffnen des Tabs nicht wieder', async () => {
    await client.closeCalendarTab()
    await client.openCalendarTab({ keepNote: true })
    await client.waitFor('übernommen', takenOver)
    await new Promise((resolve) => setTimeout(resolve, 600))

    expect(await client.texts(FIRST)).toEqual([])
  })
})

describe('Schalter «Alles Alte wieder einblenden» (V51, V182)', () => {
  it('steht in den Einstellungen in «Allgemein» zuunterst und ist frei', async () => {
    await openSettings()

    expect(await client.texts(`${BOX} label`)).toEqual(['Alles Alte wieder einblenden'])
    expect(await client.texts(`${BOX} .sub`)).toEqual([
      'Zeigt Thunderbirds eigenen Kalender und die Aufgaben wieder an. Linus-Kalender bleibt daneben benutzbar.',
    ])
    expect(await box()).toEqual({ isChecked: false, isDisabled: false })
    await client.show(BOX)
    await client.screenshot('uebernahme-schalter.png')
    await client.setDark(true)
    await client.screenshot('uebernahme-schalter-dunkel.png')
    await client.setDark(false)
  })

  it('blendet sofort alles Alte wieder ein, ohne Neustart', async () => {
    await client.click(`${BOX} input`)

    await client.waitFor('zurückgegeben', async () => !(await takenOver()))
    expect(await shown()).toEqual([[true, true]])
    expect(await client.boolPrefs(['calendar.alarms.show', 'calendar.itip.showImipBar'])).toEqual([
      { value: true, isSetByUser: false },
      { value: true, isSetByUser: false },
    ])
    expect(await box()).toEqual({ isChecked: true, isDisabled: false })
    // Linus-Kalender bleibt daneben benutzbar
    expect(await client.isCalendarTabShown()).toBe(true)
    expect(await client.spaceButtonTitle()).toBe('Linus-Kalender')
  })

  it('übernimmt sofort wieder, wenn das Kästchen geleert wird', async () => {
    await client.click(`${BOX} input`)

    await client.waitFor('übernommen', takenOver)
    expect(await shown()).toEqual([[false, false]])
    expect(await box()).toEqual({ isChecked: false, isDisabled: false })
    await closeSettings()
  })
})

describe('Ein Thunderbird, dem eine Stelle fehlt (V49, V81)', () => {
  it('bleibt beim alten Kalender und sagt es oben im Kalender-Tab', async () => {
    await openSettings()
    await client.click(`${BOX} input`)
    await client.waitFor('zurückgegeben', async () => !(await takenOver()))
    // So sähe ein Thunderbird aus, das seinen Knopf «Aufgaben» umbenannt hat
    await client.chrome(
      `Services.wm.getMostRecentWindow('mail:3pane').document.getElementById('tasksButton').id = 'tasksButtonRenamed';`,
    )

    await client.click(`${BOX} input`)

    await closeSettings()
    expect(await client.waitForElements(`${FAILED} .msg`)).toEqual([
      'Linus-Kalender kann Thunderbirds Kalender in dieser Version von Thunderbird nicht ersetzen (1 von 15 Stellen fehlt). Der alte Kalender bleibt sichtbar.',
    ])
    expect(await takenOver()).toBe(false)
    // Keine Mischlösung: Auch der Knopf «Kalender» und die zwei Einstellungen bleiben, wie sie sind
    expect(await client.shownInMainWindows(['#calendarButton'])).toEqual([[true]])
    expect(await client.boolPrefs(['calendar.alarms.show', 'calendar.itip.showImipBar'])).toEqual([
      { value: true, isSetByUser: false },
      { value: true, isSetByUser: false },
    ])
  })

  it('nennt mit «Einzelheiten» die fehlende Stelle', async () => {
    await client.click(`${FAILED} [data-act="details"]`)

    expect(await client.waitForElements(`${FAILED} li`)).toEqual(['#tasksButton'])
    await client.screenshot('uebernahme-gescheitert.png')
    await client.setDark(true)
    await client.screenshot('uebernahme-gescheitert-dunkel.png')
    await client.setDark(false)
  })

  it('sperrt den Schalter und nennt den Grund', async () => {
    await openSettings()

    expect(await box()).toEqual({ isChecked: true, isDisabled: true })
    expect(await client.texts(`${BOX} [data-note="show-old-locked"]`)).toEqual([
      'Gesperrt: In dieser Version von Thunderbird kann Linus-Kalender den alten Kalender nicht ersetzen.',
    ])
    await client.show(BOX)
    await client.screenshot('uebernahme-schalter-gesperrt.png')
    await closeSettings()
  })
})
