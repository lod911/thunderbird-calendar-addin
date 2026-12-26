// K3.5: Der Dialog «Einstellungen» im echten Thunderbird. Kein Link wird angeklickt: Das öffnete
// den Browser des Systems.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient

const DIALOG = '[role="dialog"].setd'
const field = (key: string) => `${DIALOG} select[data-k="${key}"]`
const chosen = async (key: string) => (await client.texts(`${field(key)} option:checked`))[0]
/** Wählt in der Auswahl die Möglichkeit mit dieser Beschriftung, wie es der User täte */
const choose = (key: string, label: string) =>
  client.page(
    `const select = content.document.querySelector(${JSON.stringify(field(key))});
     const option = [...select.options].find((candidate) => candidate.textContent === ${JSON.stringify(label)});
     if (!option) throw new Error('Nicht zur Wahl: ' + ${JSON.stringify(label)});
     select.value = option.value;
     select.dispatchEvent(new content.Event('change', { bubbles: true }));`,
  )
const openSettings = async () => {
  await client.click('.tb [data-act="settings"]')
  await client.waitForElements(DIALOG)
}
/** Wählt links den Abschnitt mit diesem Namen */
const openTab = (label: string) =>
  client.page(
    `const tab = [...content.document.querySelectorAll('${DIALOG} .setn [role="tab"]')]
      .find((entry) => entry.textContent === ${JSON.stringify(label)});
    if (!tab) throw new Error('Kein Abschnitt: ' + ${JSON.stringify(label)});
    tab.click();`,
  )
/** Öffnet links «Über» und darin eine der drei Laschen */
const openAbout = async (inner: 'changelog' | 'libraries' | 'about') => {
  await openTab('Über')
  await client.waitForElements(`${DIALOG} #about-tab-${inner}`)
  await client.click(`${DIALOG} #about-tab-${inner}`)
}
const closed = () =>
  client.waitFor('Dialog geschlossen', async () => (await client.texts(DIALOG)).length === 0)

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  await client.createCalendar('Arbeit', '#1f6feb')
  await client.openCalendarTab()
  await client.waitForElements('.tb [data-act="settings"]')
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Einstellungen im echten Thunderbird', () => {
  it('öffnet den Dialog mit den Abschnitten links (K8.2)', async () => {
    await openSettings()

    expect(await client.texts(`${DIALOG} .setn .grp`)).toEqual(['Linus-Kalender'])
    expect(await client.texts(`${DIALOG} .setn [role="tab"]`)).toEqual([
      'Allgemein',
      'Ansichten',
      'Neue Einträge',
      'Zeit finden',
      'Aus der Mail',
      'Über',
    ])
    expect(await chosen('startView')).toBe('Woche')
    expect(await chosen('toastSeconds')).toBe('5 Sekunden')
    await client.screenshot('einstellungen-allgemein.png')
    await openTab('Neue Einträge')
    await client.waitForElements(field('newEventStart'))
    expect(await chosen('newEventStart')).toBe('Ganztägig')
    expect(await chosen('newTaskStart')).toBe('08:00')
    await openTab('Ansichten')
    await client.waitForElements(`${DIALOG} input[type="color"]`)
    await client.screenshot('einstellungen-ansichten.png')
  })

  it('findet mit der Suche Einstellungen aus allen Abschnitten (K8.2)', async () => {
    await client.fill(`${DIALOG} .setq`, 'datumsformat')

    await client.waitForElements(`${DIALOG} .fnd`)
    expect(await client.texts(`${DIALOG} .fnd > h3`)).toEqual(['Zeit finden'])
    // Das neue Format mit ausgeschriebenem Wochentag, am Beispiel des heutigen Tages
    const formats = await client.texts(`${field('findTimeDateFormat')} option`)
    expect(formats.filter((text) => /^[A-Z][a-z]+, \d{2}\.\d{2}\.\d{4}$/.test(text))).toHaveLength(
      1,
    )
    // Die gefundene Stelle ist blau und fett hervorgehoben (K9.6)
    expect(await client.texts(`${DIALOG} .fnd mark`)).toEqual(['Datumsformat'])
    expect(
      await client.page<string>(
        `return content.getComputedStyle(content.document.querySelector('${DIALOG} .fnd mark')).fontWeight`,
      ),
    ).toBe('700')
    await client.screenshot('einstellungen-suche.png')
    await client.fill(`${DIALOG} .setq`, '')
  })

  it('eine Änderung gilt sofort und bleibt über das Schliessen des Tabs hinaus', async () => {
    await openTab('Neue Einträge')
    await client.waitForElements(field('newEventStart'))
    await choose('newEventStart', '10:00')
    await client.waitFor('gewählt', async () => (await chosen('newEventStart')) === '10:00')
    await openTab('Allgemein')
    await client.waitForElements(field('startView'))
    await choose('startView', 'Monat')
    await client.click(`${DIALOG} [data-act="close"]`)
    await closed()

    await client.click('.tb [data-act="new-event"]')
    await client.waitForElements('.panel')
    expect(await client.values('.panel [data-f="startTime"]')).toEqual(['10:00'])
    await client.click('.panel [data-act="close"]')

    await client.closeCalendarTab()
    await client.openCalendarTab()
    await client.waitForElements('.tb [data-act="settings"]')
    expect(await client.texts('.tb [data-view][aria-pressed="true"]')).toEqual(['Monat'])
    await openSettings()
    expect(await chosen('startView')).toBe('Monat')
    await openTab('Neue Einträge')
    await client.waitForElements(field('newEventStart'))
    expect(await chosen('newEventStart')).toBe('10:00')
  })

  it('zeigt im Change-Log die installierte Version und ihre Neuerungen', async () => {
    const { version } = (await client.addon()) ?? { version: '' }
    await openAbout('changelog')
    expect(await client.texts(`${DIALOG} .abt [role="tab"]`)).toEqual([
      'Change-Log',
      '3rd-Party Libraries',
      'Über',
    ])

    const titles = await client.waitForElements(`${DIALOG} .abt .apan > h3`)
    expect(titles).toContain(`Installiert: Version ${version}`)
    const entries = await client.texts(`${DIALOG} [role="tabpanel"] .clog h4`)
    expect(entries[0]).toMatch(new RegExp(`^${version.replaceAll('.', '\\.')} `))
    // Ob GitHub erreichbar ist, hängt vom Rechner ab; eine der drei Auskünfte steht da
    const note = await client.waitFor('Auskunft zur neuesten Version', async () => {
      const [text] = await client.texts(`${DIALOG} [role="status"]`)
      return text && !text.startsWith('Sucht') ? text : null
    })
    expect(note).toMatch(/neueste Version|nicht feststellen|steht bereit/)
    await client.screenshot('einstellungen-changelog.png')
  })

  it('listet die verwendeten Pakete', async () => {
    await openAbout('libraries')

    await client.waitForElements(`${DIALOG} table.libs`, 2)
    const names = await client.texts(`${DIALOG} table.libs tbody th`)
    expect(names).toContain('preact')
    expect(names).toContain('vitest')
    await client.screenshot('einstellungen-libraries.png')
  })

  it('zeigt unter «Über» Urhebervermerk und Lizenz, auch im dunklen Schema', async () => {
    await openAbout('about')

    const [text] = await client.waitForElements(`${DIALOG} .copyright`)
    expect(text).toContain('Copyright (C) 2026 Li.O.')
    expect((await client.texts(`${DIALOG} details pre`))[1]).toContain('GNU GENERAL PUBLIC LICENSE')
    await client.setDark(true)
    await client.screenshot('einstellungen-ueber-dunkel.png')
    await openTab('Allgemein')
    await client.waitForElements(field('startView'))
    await client.screenshot('einstellungen-allgemein-dunkel.png')
    await client.setDark(false)
  })

  // Thunderbirds Rollbalken liegt über dem Inhalt; er deckte den rechten Rand der Felder zu
  it('lässt rechts Platz für den Rollbalken, damit er nichts zudeckt (V198)', async () => {
    // Die Suche nach «e» trifft fast jede Einstellung: So ist der Inhalt höher als der Dialog
    await client.fill(`${DIALOG} .setq`, 'e')
    await client.waitForElements(`${DIALOG} .fnd`)
    const measured = await client.page<{ scrolls: boolean; covered: string[] }>(
      `const panel = content.document.querySelector('${DIALOG} .tabp');
       panel.scrollTop = panel.scrollHeight;
       const edge = panel.getBoundingClientRect().right;
       const covered = [...panel.querySelectorAll('select, .rc, .sub')]
         .filter((element) => element.getBoundingClientRect().right > edge - 14)
         .map((element) => element.dataset.k || element.className);
       return { scrolls: panel.scrollHeight > panel.clientHeight, covered };`,
    )
    await client.screenshot('einstellungen-rand.png')

    expect(measured).toEqual({ scrolls: true, covered: [] })
    await client.fill(`${DIALOG} .setq`, '')
  })

  it('hinterlegt den heutigen Tag in der gewählten Farbe und Deckkraft (K9.2)', async () => {
    const tint = (selector: string) =>
      client.page<string>(
        `return content.getComputedStyle(content.document.querySelector(${JSON.stringify(selector)})).backgroundColor`,
      )
    await openTab('Ansichten')
    await client.waitForElements(`${DIALOG} [data-k="todayColor"]`)
    await client.fill(`${DIALOG} [data-k="todayColor"]`, '#ff0000')
    await choose('todayOpacity', '60 %')
    await client.click(`${DIALOG} [data-act="close"]`)
    await closed()

    await client.click('.tb [data-view="month"]')
    await client.waitForElements('.mc.t')
    expect(await tint('.mc.t')).toMatch(/^color\(srgb 1 0 0 \/ 0\.6\)$|^rgba\(255, 0, 0, 0\.6\)$/)
    await client.screenshot('heute-farbe-monat.png')
    await client.click('.tb [data-view="week"]')
    await client.waitForElements('.tgc.today')
    expect(await tint('.tgc.today')).toMatch(
      /^color\(srgb 1 0 0 \/ 0\.6\)$|^rgba\(255, 0, 0, 0\.6\)$/,
    )
    expect(await tint('.wkh .dh.today')).toMatch(/1 0 0|255, 0, 0/)
    await client.screenshot('heute-farbe-woche.png')
  })
})
