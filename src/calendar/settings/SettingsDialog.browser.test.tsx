// K3.5: Der Dialog «Einstellungen» mit seinen vier Laschen (V37, V62, V69).
import { afterEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { calendar } from '../../../tests/support/items'
import { type AppOptions, type RenderedApp, renderApp } from '../../../tests/support/render-app'

let app: RenderedApp

afterEach(() => app?.unmount())

async function opened(options: AppOptions = {}): Promise<RenderedApp> {
  app = await renderApp(options)
  await app.click('.tb [data-act="settings"]')
  return app
}

const DIALOG = '[role="dialog"].setd'
const select = (key: string) => app.$<HTMLSelectElement>(`${DIALOG} select[data-k="${key}"]`)
const shown = (key: string) => select(key)?.selectedOptions[0]?.textContent ?? ''

async function choose(key: string, label: string): Promise<void> {
  const field = select(key)
  const option = [...(field?.options ?? [])].find((candidate) => candidate.textContent === label)
  if (!field || !option) throw new Error(`«${label}» fehlt in ${key}`)
  field.value = option.value
  field.dispatchEvent(new Event('change', { bubbles: true }))
  await app.settled()
}

async function openTab(label: string): Promise<void> {
  const tab = app.$$(`${DIALOG} [role="tab"]`).find((candidate) => candidate.textContent === label)
  if (!tab) throw new Error(`Lasche «${label}» fehlt`)
  tab.click()
  await app.settled()
}

const press = async (key: string) => {
  document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  await app.settled()
}

describe('Einstellungen öffnen und schliessen', () => {
  it('öffnet über das Regler-Symbol rechts in der Kopfzeile', async () => {
    app = await renderApp()
    const gear = app.$('.tb [data-act="settings"]')
    expect(gear?.getAttribute('aria-label')).toBe('Einstellungen')
    expect(app.$(DIALOG)).toBeNull()

    await app.click('.tb [data-act="settings"]')

    expect(app.$(DIALOG)?.getAttribute('aria-modal')).toBe('true')
    expect(app.text(`${DIALOG} h2`)).toBe('Einstellungen')
    expect(app.$(DIALOG)?.contains(document.activeElement)).toBe(true)
  })

  it('steht ganz rechts in der Kopfzeile', async () => {
    app = await renderApp()
    const gear = app.$('.tb [data-act="settings"]')?.getBoundingClientRect()
    const bar = app.$('.tb')?.getBoundingClientRect()
    expect(bar && gear && bar.right - gear.right).toBeLessThan(16)
  })

  it('zeigt die vier Laschen, «Allgemein» zuerst', async () => {
    await opened()
    const tabs = app.$$(`${DIALOG} [role="tab"]`)
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'Allgemein',
      'Change-Log',
      '3rd-Party Libraries',
      'Über',
    ])
    expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual([
      'true',
      'false',
      'false',
      'false',
    ])
  })

  it('schliesst mit Escape und gibt den Fokus dem Regler-Symbol zurück', async () => {
    app = await renderApp()
    // Ein echter Klick setzt den Fokus auf den Knopf; `click()` im Test tut das nicht
    app.$('.tb [data-act="settings"]')?.focus()
    await app.click('.tb [data-act="settings"]')
    await press('Escape')
    expect(app.$(DIALOG)).toBeNull()
    expect(document.activeElement).toBe(app.$('.tb [data-act="settings"]'))
  })

  it('schliesst mit dem Knopf «Schliessen»', async () => {
    await opened()
    await app.click(`${DIALOG} [data-act="close"]`)
    expect(app.$(DIALOG)).toBeNull()
  })

  it('wechselt die Lasche mit den Pfeiltasten', async () => {
    await opened()
    app.$(`${DIALOG} [role="tab"]`)?.focus()
    await press('ArrowRight')
    expect(document.activeElement?.textContent).toBe('Change-Log')
    expect(document.activeElement?.getAttribute('aria-selected')).toBe('true')
    await press('ArrowLeft')
    await press('ArrowLeft')
    expect(document.activeElement?.textContent).toBe('Über')
  })
})

describe('Lasche «Allgemein»', () => {
  it('zeigt die Zeilen im Wortlaut des Entwurfs', async () => {
    await opened()
    expect(app.$$(`${DIALOG} .row .rl`).map((row) => row.textContent)).toEqual([
      'Erinnerung: Standard-Vorlauf',
      'Neuer Termin beginnt',
      'Neue Aufgabe beginnt',
      'Zeit finden: Standard-Dauer',
      'Zeit finden: Tag von',
      'Zeit finden: Datumsformat der Tabelle',
      'Startbereich',
      'Startansicht',
      'Auszug der Mail je Kalender',
    ])
    expect(app.text(`${DIALOG} .hint`)).toBe(
      'Die Startzeiten gelten auch, wenn du einen Eintrag ohne Uhrzeit auf einen Tag ziehst. Der Standardkalender steht links unter «Neue Einträge landen in».',
    )
  })

  it('zeigt, was gilt', async () => {
    await opened({
      settings: {
        defaultReminder: 15,
        newEventStart: 9 * 60,
        newTaskStart: 'allDay',
        findTimeDuration: 30,
        findTimeFrom: 7 * 60,
        findTimeTo: 19 * 60,
        startArea: 'today',
        startView: 'month',
      },
    })
    expect(shown('defaultReminder')).toBe('15 Minuten vorher')
    expect(shown('newEventStart')).toBe('09:00')
    expect(shown('newTaskStart')).toBe('Ganztägig')
    expect(shown('findTimeDuration')).toBe('30 Min')
    expect(shown('findTimeFrom')).toBe('07:00')
    expect(shown('findTimeTo')).toBe('19:00')
    expect(shown('startArea')).toBe('Heute')
    expect(shown('startView')).toBe('Monat')
  })

  it('ohne eigene Wahl: Erinnerung 30 Minuten vorher (V141), Termin ganztägig, Aufgabe um 08:00', async () => {
    await opened()
    expect(shown('defaultReminder')).toBe('30 Minuten vorher')
    expect(shown('newEventStart')).toBe('Ganztägig')
    expect(shown('newTaskStart')).toBe('08:00')
    expect(shown('findTimeDuration')).toBe('1 h')
  })

  it('bietet vier Datumsformate für die Tabelle; die Beispiele zeigen den heutigen Tag (V156)', async () => {
    await opened()
    const options = [...(select('findTimeDateFormat')?.options ?? [])]

    expect(options.map((option) => option.textContent)).toEqual([
      'Di. 12. Januar 2027',
      'Dienstag, 12. Januar 2027',
      'Di. 12.01.2027',
      '12.01.2027',
    ])
    expect(shown('findTimeDateFormat')).toBe('Di. 12. Januar 2027')

    await choose('findTimeDateFormat', '12.01.2027')

    expect(app.settings().findTimeDateFormat).toBe('numeric')
  })

  it('jede Änderung gilt sofort', async () => {
    await opened()
    await choose('defaultReminder', '30 Minuten vorher')
    expect(app.settings().defaultReminder).toBe(30)
    await choose('defaultReminder', 'Keine')
    expect(app.settings().defaultReminder).toBeNull()
    await choose('newEventStart', '10:00')
    expect(app.settings().newEventStart).toBe(600)
    await choose('newTaskStart', 'Ganztägig')
    expect(app.settings().newTaskStart).toBe('allDay')
    await choose('findTimeDuration', '45 Min')
    expect(app.settings().findTimeDuration).toBe(45)
    await choose('findTimeFrom', '06:00')
    await choose('findTimeTo', '20:00')
    expect(app.settings()).toMatchObject({ findTimeFrom: 360, findTimeTo: 1200 })
    await choose('startArea', 'Zeit finden')
    await choose('startView', 'Tagesspalten')
    expect(app.settings()).toMatchObject({ startArea: 'findTime', startView: 'dayColumns' })
    // Der Dialog bleibt offen, und der gezeigte Bereich wechselt nicht mitten in der Arbeit
    expect(app.$(DIALOG)).not.toBeNull()
    expect(app.$('main.area')?.dataset.area).toBe('plan')
  })

  it('ein neuer Termin beginnt danach zur gewählten Zeit', async () => {
    await opened()
    await choose('newEventStart', '10:00')
    await press('Escape')
    await app.click('.tb [data-act="new-event"]')
    expect(app.$<HTMLInputElement>('.panel [data-f="startTime"]')?.value).toBe('10:00')
  })

  it('jedes Auswahlfeld hat einen Namen für die Sprachausgabe', async () => {
    await opened()
    const names = app
      .$$<HTMLSelectElement>(`${DIALOG} select`)
      .map((field) => field.getAttribute('aria-label') ?? field.labels?.[0]?.textContent ?? '')
    expect(names.every((name) => name.length > 0)).toBe(true)
    expect(names).toContain('Tag beginnt')
    expect(names).toContain('Tag endet')
  })
})

describe('Zeile «Auszug der Mail je Kalender» (V72, V137)', () => {
  const calendars = () => [
    calendar(),
    calendar({ id: 'cloud', name: 'Wolke', type: 'caldav' }),
    calendar({ id: 'team', name: 'Team', type: 'caldav' }),
    calendar({ id: 'holidays', name: 'Feiertage', type: 'ics', isReadOnly: true }),
  ]
  const excerpt = (id: string) =>
    app.$<HTMLSelectElement>(`${DIALOG} select[data-excerpt="${id}"]`) as HTMLSelectElement
  async function chooseExcerpt(id: string, label: string): Promise<void> {
    const field = excerpt(id)
    const option = [...field.options].find((candidate) => candidate.textContent === label)
    if (!option) throw new Error(`«${label}» fehlt`)
    field.value = option.value
    field.dispatchEvent(new Event('change', { bubbles: true }))
    await app.settled()
  }

  it('zeigt je beschreibbarem Kalender auf einem Server eine Auswahl', async () => {
    await opened({ calendars: calendars(), settings: { excerptLevels: { team: 'headers' } } })

    expect(
      app
        .$$<HTMLSelectElement>(`${DIALOG} select[data-excerpt]`)
        .map((field) => [field.getAttribute('aria-label'), field.selectedOptions[0]?.textContent]),
    ).toEqual([
      ['Auszug der Mail: Wolke', 'Beim nächsten Mal fragen'],
      ['Auszug der Mail: Team', 'Nur Absender, Datum und Betreff'],
    ])
    expect([...excerpt('cloud').options].map((option) => option.textContent)).toEqual([
      'Beim nächsten Mal fragen',
      'Ganzer Text',
      'Nur Absender, Datum und Betreff',
      'Nur der Verweis auf die Mail',
    ])
  })

  it('merkt sich die Wahl sofort und fragt wieder, wenn sie zurückgestellt wird', async () => {
    await opened({ calendars: calendars(), settings: { excerptLevels: { team: 'headers' } } })

    await chooseExcerpt('cloud', 'Nur der Verweis auf die Mail')
    expect(app.settings().excerptLevels).toEqual({ team: 'headers', cloud: 'link' })

    await chooseExcerpt('team', 'Beim nächsten Mal fragen')
    expect(app.settings().excerptLevels).toEqual({ cloud: 'link' })
  })

  it('sagt ohne Kalender auf einem Server, dass lokal immer der ganze Text steht', async () => {
    await opened()

    expect(app.$(`${DIALOG} select[data-excerpt]`)).toBeNull()
    expect(app.text(`${DIALOG} [data-row="excerpt"] .rc`)).toBe(
      'In lokalen Kalendern steht immer der ganze Text. Du hast keinen beschreibbaren Kalender auf einem Server.',
    )
  })
})

describe('Lasche «Change-Log»', () => {
  it('zeigt die Neuerungen bis zur installierten Version', async () => {
    await opened({ version: '0.2.0', published: [] })
    await openTab('Change-Log')
    await expect.poll(() => app.text(`${DIALOG} [role="tabpanel"] h3`)).toContain('Installiert')
    expect(app.text(`${DIALOG} [role="tabpanel"] h3`)).toBe('Installiert: Version 0.2.0')
    const versions = app.$$(`${DIALOG} .clog h4`).map((title) => title.textContent)
    expect(versions[0]).toBe('0.2.0 24.12.2026')
    expect(versions).toContain('0.1.0 24.12.2026')
    await expect
      .poll(() => app.text(`${DIALOG} [role="status"]`))
      .toBe('Du hast die neueste Version.')
  })

  it('zeigt nichts, was erst nach der installierten Version kam', async () => {
    await opened({ version: '0.1.0', published: [] })
    await openTab('Change-Log')
    await expect.poll(() => app.$$(`${DIALOG} .clog h4`).length).toBeGreaterThan(0)
    expect(app.$$(`${DIALOG} .clog h4`).map((title) => title.textContent)).toEqual([
      '0.1.0 24.12.2026',
    ])
  })

  it('meldet eine neuere Version mit dem, was dazukommt', async () => {
    await opened({
      version: '0.2.0',
      published: [
        { version: '9.0.0', date: '2027-01-10', changes: ['Etwas Neues'] },
        { version: '0.2.0', date: '2026-12-24', changes: ['Schon da'] },
      ],
    })
    await openTab('Change-Log')
    await expect.poll(() => app.text(`${DIALOG} .upd h3`)).toBe('Version 9.0.0 steht bereit')
    expect(app.text(`${DIALOG} .upd`)).toContain('Etwas Neues')
    expect(app.text(`${DIALOG} .upd`)).not.toContain('Schon da')
    expect(app.text(`${DIALOG} .upd`)).toContain('Nach Updates suchen')
  })

  it('sagt es, wenn sich die neueste Version nicht feststellen lässt', async () => {
    await opened({ version: '0.2.0', published: new Error('kein Netz') })
    await openTab('Change-Log')
    await expect
      .poll(() => app.text(`${DIALOG} [role="status"]`))
      .toContain('liess sich nicht feststellen')
    expect(app.$$(`${DIALOG} .clog h4`).length).toBeGreaterThan(0)
  })

  it('fragt erst beim Öffnen der Lasche nach der neuesten Version', async () => {
    await opened({ version: '0.2.0', published: [] })
    expect(app.about.asked).toBe(0)
    await openTab('Change-Log')
    await expect.poll(() => app.about.asked).toBe(1)
  })
})

describe('Lasche «3rd-Party Libraries»', () => {
  it('nennt Preact mit Version, Lizenz und Links', async () => {
    await opened()
    await openTab('3rd-Party Libraries')
    await expect.poll(() => app.$$(`${DIALOG} table.libs`).length).toBe(2)
    const row = app
      .$$(`${DIALOG} table.libs tbody tr`)
      .find((candidate) => candidate.querySelector('th')?.textContent === 'preact')
    expect(row?.children[1]?.textContent).toMatch(/^\d+\.\d+\.\d+/)
    expect(row?.children[2]?.textContent).toBe('MIT')
    const links = [...(row?.querySelectorAll('a') ?? [])].map((link) => link.getAttribute('href'))
    expect(links).toEqual([
      'https://www.npmjs.com/package/preact',
      'https://github.com/preactjs/preact',
    ])
  })

  it('trennt, was im Add-in steckt, von den Werkzeugen', async () => {
    await opened()
    await openTab('3rd-Party Libraries')
    await expect.poll(() => app.$$(`${DIALOG} table.libs`).length).toBe(2)
    expect(app.$$(`${DIALOG} [role="tabpanel"] h3`).map((title) => title.textContent)).toEqual([
      'Im Add-in enthalten',
      'Nur für Entwicklung und Tests',
    ])
    const [bundled, tools] = app
      .$$(`${DIALOG} table.libs`)
      .map((table) => [...table.querySelectorAll('tbody th')].map((cell) => cell.textContent))
    expect(bundled).toContain('preact')
    expect(bundled).not.toContain('vitest')
    expect(tools).toContain('vitest')
  })

  it('ein Link geht im Browser auf, nicht im Kalender-Tab', async () => {
    await opened()
    await openTab('3rd-Party Libraries')
    await expect.poll(() => app.$$(`${DIALOG} table.libs a`).length).toBeGreaterThan(0)
    const link = app.$<HTMLAnchorElement>(`${DIALOG} table.libs a`)
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    link?.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)
    expect(app.about.opened).toEqual([link?.getAttribute('href')])
  })
})

describe('Lasche «Über»', () => {
  it('zeigt Namen, Version, Urhebervermerk und die Ablage des Quellcodes', async () => {
    await opened({ version: '0.2.0' })
    await openTab('Über')
    await expect.poll(() => app.text(`${DIALOG} [role="tabpanel"] h3`)).toBe('Linus-Kalender')
    const text = app.text(`${DIALOG} [role="tabpanel"]`)
    expect(text).toContain('Version 0.2.0')
    expect(text).toContain('Copyright (C) 2026 Li.O.')
    expect(text).toContain('GNU General Public License, Version 3 oder später')
    expect(app.$(`${DIALOG} .copyright a`)?.getAttribute('href')).toBe(
      'https://github.com/lod911/thunderbird-calendar-addin',
    )
  })

  it('hält Lizenztext und Vermerk zum Aufklappen bereit', async () => {
    await opened()
    await openTab('Über')
    await expect.poll(() => app.$$(`${DIALOG} details`).length).toBe(2)
    const [notice, license] = app.$$(`${DIALOG} details pre`).map((text) => text.textContent ?? '')
    expect(notice).toContain('Li.O.')
    expect(license).toContain('GNU GENERAL PUBLIC LICENSE')
  })
})

describe('Dialog in einem niedrigen Fenster (V198)', () => {
  // Ein Rollbalken, der über dem Inhalt liegt (Linux, je nach Einstellung auch Windows), deckte
  // sonst den rechten Rand der Auswahlfelder zu
  it('lässt rechts Platz für den Rollbalken, damit er nichts zudeckt', async () => {
    const before = { width: window.innerWidth, height: window.innerHeight }
    await page.viewport(1320, 650)
    try {
      await opened({ width: 1320, height: 650 })
      const panel = app.$<HTMLElement>(`${DIALOG} .tabp`) as HTMLElement
      const edge = panel.getBoundingClientRect().right
      const tabs = app.$<HTMLElement>(`${DIALOG} .tabs`)?.getBoundingClientRect().right ?? 0

      const covered = app
        .$$<HTMLElement>(`${DIALOG} .tabp select, ${DIALOG} .tabp .rc, ${DIALOG} .tabp .sub`)
        .filter((element) => element.getBoundingClientRect().right > edge - 14)
        .map((element) => element.getAttribute('data-k') || element.className)

      expect(panel.scrollHeight).toBeGreaterThan(panel.clientHeight)
      expect(covered).toEqual([])
      // Der Inhalt endet weiterhin bündig mit der Zeile der Laschen
      expect(edge).toBeGreaterThan(tabs)
      expect(edge).toBeLessThan((app.$(DIALOG) as HTMLElement).getBoundingClientRect().right)
    } finally {
      await page.viewport(before.width, before.height)
    }
  })
})
