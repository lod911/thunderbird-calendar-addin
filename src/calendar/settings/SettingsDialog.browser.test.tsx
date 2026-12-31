// K3.5, K8.2: Der Dialog «Einstellungen» mit Abschnitten links und Suchfeld (V37, V62, V69).
import { afterEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { calendar } from '../../../tests/support/items'
import {
  type AppOptions,
  NOW,
  type RenderedApp,
  renderApp,
} from '../../../tests/support/render-app'
import { KEPT_COLOR } from '../../core/color/ink'
import type { SettingSection } from '../../core/settings/conversation'
import { describeSettings } from '../../core/settings/describe'
import { DEFAULT_SETTINGS } from '../../core/settings/settings'
import { t } from '../app-context'

let app: RenderedApp

afterEach(() => app?.unmount())

async function opened(options: AppOptions = {}, section?: string): Promise<RenderedApp> {
  app = await renderApp(options)
  await app.click('.tb [data-act="settings"]')
  if (section) await openTab(section)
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

/** «Über» der eigenen Gruppe, darin einer der drei Tabs; ohne Angabe «Change-Log» */
async function openAbout(inner = 'Change-Log'): Promise<void> {
  await openTab('Über')
  await expect.poll(() => app.$$(`${DIALOG} .abt [role="tab"]`).length).toBe(3)
  const tab = app.$$(`${DIALOG} .abt [role="tab"]`).find((each) => each.textContent === inner)
  if (!tab) throw new Error(`Tab «${inner}» fehlt`)
  tab.click()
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

  it('zeigt links die Abschnitte wie in Thunderbirds Einstellungen, «Allgemein» zuerst', async () => {
    await opened()
    const tabs = app.$$(`${DIALOG} [role="tab"]`)
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'Allgemein',
      'Ansichten',
      'Neue Einträge',
      'Zeit finden',
      'Aus der Mail',
      'Über',
    ])
    expect(tabs.map((tab) => tab.getAttribute('aria-selected')).indexOf('true')).toBe(0)
    expect(app.$(`${DIALOG} [role="tablist"]`)?.getAttribute('aria-orientation')).toBe('vertical')
    expect(app.text(`${DIALOG} .setn .grp`)).toBe('Linus-Kalender')
    // Die Abschnitte stehen links neben dem Inhalt, untereinander
    const first = tabs[0]?.getBoundingClientRect()
    const second = tabs[1]?.getBoundingClientRect()
    const panel = app.$(`${DIALOG} [role="tabpanel"]`)?.getBoundingClientRect()
    expect(first && panel && first.right <= panel.left).toBe(true)
    expect(first && second && second.top >= first.bottom).toBe(true)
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

  it('wechselt den Abschnitt mit den Pfeiltasten nach unten und oben', async () => {
    await opened()
    app.$(`${DIALOG} [role="tab"]`)?.focus()
    await press('ArrowDown')
    expect(document.activeElement?.textContent).toBe('Ansichten')
    expect(document.activeElement?.getAttribute('aria-selected')).toBe('true')
    await press('ArrowUp')
    await press('ArrowUp')
    expect(document.activeElement?.textContent).toBe('Über')
  })
})

describe('Einstellungen durchsuchen', () => {
  const type = async (text: string) => {
    const field = app.$<HTMLInputElement>(`${DIALOG} input[type="search"]`)
    if (!field) throw new Error('Suchfeld fehlt')
    field.value = text
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await app.settled()
  }
  const found = () => app.$$(`${DIALOG} [role="tabpanel"] .row .rl`).map((row) => row.textContent)

  it('hat über den Abschnitten ein Suchfeld mit Namen', async () => {
    await opened()
    const field = app.$<HTMLInputElement>(`${DIALOG} input[type="search"]`)
    expect(field?.getAttribute('aria-label')).toBe('Einstellungen durchsuchen')
    // Der ganze Name hätte im schmalen Feld keinen Platz
    expect(field?.placeholder).toBe('Suchen …')
    const tab = app.$(`${DIALOG} [role="tab"]`)?.getBoundingClientRect()
    expect(tab && field && field.getBoundingClientRect().bottom <= tab.top).toBe(true)
  })

  it('zeigt die Treffer aus allen Abschnitten, die besten zuoberst, je mit ihrem Abschnitt', async () => {
    await opened()
    await type('start')
    expect(found()).toEqual([
      'Startbereich',
      'Startansicht',
      'Zeit finden: Startansicht',
      'Zeit finden: Nur Startzeit',
    ])
    expect(app.$$(`${DIALOG} [role="tabpanel"] h3`).map((head) => head.textContent)).toEqual([
      'Allgemein',
      'Zeit finden',
    ])
  })

  it('hebt die gefundenen Stellen blau und fett hervor (K9.6)', async () => {
    const marks = (within = '') =>
      app.$$(`${DIALOG} [role="tabpanel"] ${within} mark`).map((mark) => mark.textContent)
    await opened()
    expect(marks()).toEqual([])

    await type('start')
    expect(marks('.row .rl')).toEqual(['Start', 'Start', 'Start', 'Start'])
    const mark = app.$(`${DIALOG} [role="tabpanel"] .rl mark`) as HTMLElement
    const style = getComputedStyle(mark)
    const accent = getComputedStyle(app.$('.tb .btn.pri') as HTMLElement).backgroundColor
    expect(style.color).toBe(accent)
    expect(Number(style.fontWeight)).toBeGreaterThanOrEqual(700)
    expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)')

    // Auch im Namen des Abschnitts, im Hinweis unter einer Zeile und über Umlaute hinweg
    await type('ruckgangig')
    expect(marks('.rl')).toEqual(['Rückgängig'])
    await type('allgemein')
    expect(marks('h3')).toEqual(['Allgemein'])
    await type('woche tagesspalten monat')
    expect(marks('.rl')).toEqual(['Woche', 'Tagesspalten', 'Monat'])
    await type('über')
    expect(marks('.row.whole')).toEqual(['Über'])

    // Ohne Suche ist nichts hervorgehoben
    await type('')
    expect(marks()).toEqual([])
  })

  it('sucht unscharf: Tippfehler bei Umlauten und ausgelassene Zeichen stören nicht', async () => {
    await opened()
    await type('ruckgangig')
    expect(found()).toEqual(['Meldung mit «Rückgängig»: Anzeigedauer'])
    await type('datfrm')
    expect(found()).toEqual(['Zeit finden: Datumsformat der Tabelle'])
  })

  it('findet eine Zeile auch über das, was sie zur Wahl stellt, und über ihren Abschnitt', async () => {
    await opened()
    await type('tagesspalten')
    expect(found()).toContain('Startansicht')
    await type('zeit finden dauer')
    expect(found()).toEqual(['Zeit finden: Standard-Dauer'])
  })

  it('eine gefundene Zeile lässt sich gleich ändern', async () => {
    await opened()
    await type('startansicht')
    await choose('startView', 'Monat')
    expect(app.settings().startView).toBe('month')
  })

  it('nennt die Abschnitte ohne eigene Zeilen als Treffer zum Öffnen', async () => {
    await opened()
    await type('über')
    await app.click(`${DIALOG} [role="tabpanel"] [data-open="about"]`)
    expect(app.$(`${DIALOG} .setn [role="tab"][aria-selected="true"]`)?.textContent).toBe('Über')
    expect(app.$<HTMLInputElement>(`${DIALOG} input[type="search"]`)?.value).toBe('')
  })

  it('sagt es, wenn nichts passt, und zeigt nach dem Leeren wieder den Abschnitt', async () => {
    await opened()
    await type('xyzxyz')
    expect(app.text(`${DIALOG} [role="tabpanel"]`)).toBe('Dazu gibt es keine Einstellung.')
    await type('')
    expect(found()).toEqual([
      'Startbereich',
      'Startansicht',
      'Meldung mit «Rückgängig»: Anzeigedauer',
      'Meldung «noch nicht gespeichert»: Farbe',
      'Thunderbirds alter Aufgaben-Tab führt zu',
      'Alles Alte wieder einblenden',
    ])
  })

  it('ein Klick auf einen Abschnitt beendet die Suche', async () => {
    await opened()
    await type('start')
    await openTab('Zeit finden')
    expect(app.$<HTMLInputElement>(`${DIALOG} input[type="search"]`)?.value).toBe('')
    expect(found()).toEqual([
      'Zeit finden: Standard-Dauer',
      'Zeit finden: Tag beginnt',
      'Zeit finden: Tag endet',
      'Zeit finden: Datumsformat der Tabelle',
      'Zeit finden: Startansicht',
      'Zeit finden: Nur Startzeit',
      'Zeit finden: Vorschläge ausgeben als',
    ])
  })
})

describe('Die Abschnitte von Linus-Kalender', () => {
  const rows = () => app.$$(`${DIALOG} .row .rl`).map((row) => row.textContent)

  it('«Allgemein»: Start, Meldung und der Schalter der Übernahme', async () => {
    await opened()
    expect(rows()).toEqual([
      'Startbereich',
      'Startansicht',
      'Meldung mit «Rückgängig»: Anzeigedauer',
      'Meldung «noch nicht gespeichert»: Farbe',
      'Thunderbirds alter Aufgaben-Tab führt zu',
      'Alles Alte wieder einblenden',
    ])
    expect(app.$(`${DIALOG} [data-row="showOld"]`)).not.toBeNull()
  })

  it('«Ansichten»: Lage von heute, Farbe für heute, Erledigte, Aufgaben, Monatsname, Kalenderwoche', async () => {
    await opened()
    await openTab('Ansichten')
    expect(rows()).toEqual([
      'Woche zeigt',
      'Tagesspalten zeigen',
      'Heutiger Tag: eigene Farbe',
      'Heutiger Tag: Deckkraft der eigenen Farbe',
      'Erledigte Aufgaben in den Ansichten zeigen',
      'Aufgaben in Woche, Tagesspalten und Monat zeigen',
      'Kalendertag mit Monatsname anzeigen',
      'Kalenderwoche in der Monatsanzeige links anzeigen',
    ])
  })

  it('«Neue Einträge»: Erinnerung und Startzeiten im Wortlaut des Entwurfs', async () => {
    await opened()
    await openTab('Neue Einträge')
    expect(rows()).toEqual([
      'Erinnerung: Standard-Vorlauf',
      'Neuer Termin beginnt',
      'Neue Aufgabe beginnt',
      'Ort: auch Adressen und Orte aus dem Netz vorschlagen',
    ])
    expect(app.text(`${DIALOG} .hint`)).toBe(
      'Die Startzeiten gelten auch, wenn du einen Eintrag ohne Uhrzeit auf einen Tag ziehst. Der Standardkalender steht links unter «Neue Einträge landen in».',
    )
  })

  it('«Zeit finden» und «Aus der Mail»', async () => {
    await opened()
    await openTab('Zeit finden')
    expect(rows()).toEqual([
      'Zeit finden: Standard-Dauer',
      'Zeit finden: Tag beginnt',
      'Zeit finden: Tag endet',
      'Zeit finden: Datumsformat der Tabelle',
      'Zeit finden: Startansicht',
      'Zeit finden: Nur Startzeit',
      'Zeit finden: Vorschläge ausgeben als',
    ])
    await openTab('Aus der Mail')
    expect(rows()).toEqual([])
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
    expect(shown('startArea')).toBe('Heute')
    expect(shown('startView')).toBe('Monat')
    await openTab('Neue Einträge')
    expect(shown('defaultReminder')).toBe('15 Minuten vorher')
    expect(shown('newEventStart')).toBe('09:00')
    expect(shown('newTaskStart')).toBe('Ganztägig')
    await openTab('Zeit finden')
    expect(shown('findTimeDuration')).toBe('30 Min')
    expect(shown('findTimeFrom')).toBe('07:00')
    expect(shown('findTimeTo')).toBe('19:00')
  })

  it('ohne eigene Wahl: Erinnerung 30 Minuten vorher (V141), Termin ganztägig, Aufgabe um 08:00', async () => {
    await opened()
    await openTab('Neue Einträge')
    expect(shown('defaultReminder')).toBe('30 Minuten vorher')
    expect(shown('newEventStart')).toBe('Ganztägig')
    expect(shown('newTaskStart')).toBe('08:00')
    await openTab('Zeit finden')
    expect(shown('findTimeDuration')).toBe('1 h')
  })

  it('bietet fünf Datumsformate für die Tabelle; die Beispiele zeigen den heutigen Tag (V156)', async () => {
    await opened()
    await openTab('Zeit finden')
    const options = [...(select('findTimeDateFormat')?.options ?? [])]

    expect(options.map((option) => option.textContent)).toEqual([
      'Di. 12. Januar 2027',
      'Dienstag, 12. Januar 2027',
      'Dienstag, 12.01.2027',
      'Di. 12.01.2027',
      '12.01.2027',
    ])
    expect(shown('findTimeDateFormat')).toBe('Di. 12. Januar 2027')

    await choose('findTimeDateFormat', 'Dienstag, 12.01.2027')

    expect(app.settings().findTimeDateFormat).toBe('longNumeric')
  })

  it('«Zeit finden»: Startansicht, «Nur Startzeit» und Ausgabe lassen sich wählen (K13.3)', async () => {
    await opened()
    await openTab('Zeit finden')
    expect(shown('findTimeView')).toBe('Woche')
    expect(shown('findTimeStartOnly')).toBe('Nur in der Monatsansicht')
    expect(shown('findTimeOutput')).toBe('Tabelle')
    // Die Einzelheiten stehen im Tooltip der Zeile
    expect(app.$<HTMLElement>(`${DIALOG} [data-row="findTimeOutput"]`)?.title).toBe(
      t('settingsFindOutputTip'),
    )

    await choose('findTimeView', 'Tag')
    await choose('findTimeStartOnly', 'In allen Ansichten')
    await choose('findTimeOutput', 'Liste')

    expect(app.settings()).toMatchObject({
      findTimeView: 'day',
      findTimeStartOnly: 'always',
      findTimeOutput: 'list',
    })
  })

  it('jede Änderung gilt sofort', async () => {
    await opened()
    await choose('startArea', 'Zeit finden')
    await choose('startView', 'Tagesspalten')
    expect(app.settings()).toMatchObject({ startArea: 'findTime', startView: 'dayColumns' })
    await openTab('Neue Einträge')
    await choose('defaultReminder', '30 Minuten vorher')
    expect(app.settings().defaultReminder).toBe(30)
    await choose('defaultReminder', 'Keine')
    expect(app.settings().defaultReminder).toBeNull()
    await choose('newEventStart', '10:00')
    expect(app.settings().newEventStart).toBe(600)
    await choose('newTaskStart', 'Ganztägig')
    expect(app.settings().newTaskStart).toBe('allDay')
    await openTab('Zeit finden')
    await choose('findTimeDuration', '45 Min')
    expect(app.settings().findTimeDuration).toBe(45)
    await choose('findTimeFrom', '06:00')
    await choose('findTimeTo', '20:00')
    expect(app.settings()).toMatchObject({ findTimeFrom: 360, findTimeTo: 1200 })
    // Der Dialog bleibt offen, und der gezeigte Bereich wechselt nicht mitten in der Arbeit
    expect(app.$(DIALOG)).not.toBeNull()
    expect(app.$('main.area')?.dataset.area).toBe('plan')
  })

  it('ein neuer Termin beginnt danach zur gewählten Zeit', async () => {
    await opened()
    await openTab('Neue Einträge')
    await choose('newEventStart', '10:00')
    await press('Escape')
    await app.click('.tb [data-act="new-event"]')
    expect(app.$<HTMLInputElement>('.panel [data-f="startTime"]')?.value).toBe('10:00')
  })

  it('jedes Feld hat in jedem Abschnitt einen Namen für die Sprachausgabe', async () => {
    await opened()
    const names: string[] = []
    for (const label of ['Allgemein', 'Ansichten', 'Neue Einträge', 'Zeit finden']) {
      await openTab(label)
      names.push(
        ...app
          .$$<HTMLSelectElement | HTMLInputElement>(
            `${DIALOG} [role="tabpanel"] :is(select, input)`,
          )
          .map((field) => field.getAttribute('aria-label') ?? field.labels?.[0]?.textContent ?? ''),
      )
    }
    expect(names.every((name) => name.length > 0)).toBe(true)
    expect(names).toContain('Zeit finden: Tag beginnt')
    expect(names).toContain('Zeit finden: Tag endet')
    expect(names).toContain('Heutiger Tag: eigene Farbe')
  })
})

describe('Neue Zeilen der Einstellungen', () => {
  it('Startansicht: «Letzte geöffnete Ansicht» steht zur Wahl', async () => {
    await opened()
    expect([...(select('startView')?.options ?? [])].map((option) => option.textContent)).toEqual([
      'Tagesspalten',
      'Woche',
      'Monat',
      'Letzte geöffnete Ansicht',
    ])
    await choose('startView', 'Letzte geöffnete Ansicht')
    expect(app.settings().startView).toBe('last')
  })

  it('Thunderbirds alter Aufgaben-Tab: führt in den Bereich Planen oder zu «Linus-Aufgaben» (K12.7)', async () => {
    await opened()
    expect(app.text(`${DIALOG} label[for="setting-oldTasksTab"]`)).toBe(
      'Thunderbirds alter Aufgaben-Tab führt zu',
    )
    expect(shown('oldTasksTab')).toBe('Linus-Kalender (Planen)')
    expect([...(select('oldTasksTab')?.options ?? [])].map((option) => option.textContent)).toEqual(
      ['Linus-Kalender (Planen)', 'Linus-Aufgaben'],
    )

    await choose('oldTasksTab', 'Linus-Aufgaben')

    expect(app.settings().oldTasksTab).toBe('tasks')
    expect(shown('oldTasksTab')).toBe('Linus-Aufgaben')
  })

  it('Anzeigedauer der Meldung: fünf Sekunden ist die Vorgabe', async () => {
    await opened()
    expect(shown('toastSeconds')).toBe('5 Sekunden')
    expect(
      [...(select('toastSeconds')?.options ?? [])].map((option) => option.textContent),
    ).toEqual([
      '3 Sekunden',
      '5 Sekunden',
      '7 Sekunden',
      '10 Sekunden',
      '15 Sekunden',
      '30 Sekunden',
    ])
    await choose('toastSeconds', '10 Sekunden')
    expect(app.settings().toastSeconds).toBe(10)
  })

  it('Farbe der Meldung «noch nicht gespeichert»: helles Gelb, wählbar und wieder auf die Vorgabe zu stellen (K17.4)', async () => {
    await opened()
    const color = () => app.$<HTMLInputElement>(`${DIALOG} input[data-k="keptToastColor"]`)
    const reset = () => app.$<HTMLButtonElement>(`${DIALOG} [data-reset="keptToastColor"]`)
    const rows = app.$$<HTMLElement>(`${DIALOG} [role="tabpanel"] [data-row]`)
    const keys = rows.map((row) => row.dataset.row)
    expect(keys[keys.indexOf('toastSeconds') + 1]).toBe('keptToastColor')
    expect(app.text(`${DIALOG} label[for="setting-keptToastColor"]`)).toBe(
      'Meldung «noch nicht gespeichert»: Farbe',
    )
    expect(color()?.value).toBe(KEPT_COLOR)
    expect(reset()?.disabled).toBe(true)

    const field = color()
    if (!field) throw new Error('Farbfeld fehlt')
    field.value = '#1f6feb'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await app.settled()
    expect(app.settings().keptToastColor).toBe('#1f6feb')

    await app.click(`${DIALOG} [data-reset="keptToastColor"]`)
    expect(app.settings().keptToastColor).toBeNull()
    expect(color()?.value).toBe(KEPT_COLOR)
  })

  it('Farbe für heute: wählen und wieder auf die Vorgabe stellen', async () => {
    await opened()
    await openTab('Ansichten')
    const color = app.$<HTMLInputElement>(`${DIALOG} input[type="color"]`)
    const reset = () => app.$<HTMLButtonElement>(`${DIALOG} [data-reset="todayColor"]`)
    expect(reset()?.disabled).toBe(true)
    if (!color) throw new Error('Farbfeld fehlt')
    color.value = '#ffe08a'
    color.dispatchEvent(new Event('input', { bubbles: true }))
    await app.settled()
    expect(app.settings().todayColor).toBe('#ffe08a')
    expect(reset()?.textContent).toBe('Wie vorgegeben')
    await app.click(`${DIALOG} [data-reset="todayColor"]`)
    expect(app.settings().todayColor).toBeNull()
  })

  it('Farbe für heute: das Farbfeld zeigt ohne eigene Wahl das vorgegebene Blau', async () => {
    await opened()
    await openTab('Ansichten')
    const color = () => app.$<HTMLInputElement>(`${DIALOG} input[type="color"]`)
    expect(color()?.value).toBe('#1f6feb')
    const field = color()
    if (!field) throw new Error('Farbfeld fehlt')
    field.value = '#ffe08a'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await app.settled()
    await app.click(`${DIALOG} [data-reset="todayColor"]`)
    expect(color()?.value).toBe('#1f6feb')
  })

  it('Deckkraft der Farbe für heute: 40 % ist die Vorgabe (K9.2)', async () => {
    await opened()
    await openTab('Ansichten')
    expect(shown('todayOpacity')).toBe('40 %')
    expect(
      [...(select('todayOpacity')?.options ?? [])].map((option) => option.textContent),
    ).toEqual(['10 %', '20 %', '30 %', '40 %', '50 %', '60 %', '70 %', '80 %', '90 %', '100 %'])
    await choose('todayOpacity', '80 %')
    expect(app.settings().todayOpacity).toBe(80)
  })

  it('Ortsvorschläge aus dem Netz: aus, bis der Haken gesetzt ist; der Hinweis nennt die Dienste (K10.4)', async () => {
    await opened()
    await openTab('Neue Einträge')
    const box = () => app.$<HTMLInputElement>(`${DIALOG} input[data-k="placesOnline"]`)
    expect(box()?.checked).toBe(false)
    const hint = app.$(`${DIALOG} #setting-placesOnline-hint`)?.textContent ?? ''
    expect(hint).toContain('geo.admin.ch')
    expect(hint).toContain('photon.komoot.io')
    await app.click(`${DIALOG} input[data-k="placesOnline"]`)
    expect(app.settings().placesOnline).toBe(true)
  })

  it('Erledigte und Aufgaben in den Ansichten: zwei Haken', async () => {
    await opened()
    await openTab('Ansichten')
    const box = (key: string) => app.$<HTMLInputElement>(`${DIALOG} input[data-k="${key}"]`)
    expect(box('completedShown')?.checked).toBe(false)
    expect(box('tasksInViews')?.checked).toBe(true)
    await app.click(`${DIALOG} input[data-k="completedShown"]`)
    await app.click(`${DIALOG} input[data-k="tasksInViews"]`)
    expect(app.settings()).toMatchObject({ completedShown: true, tasksInViews: false })
  })

  it('Monatsname und Kalenderwoche: zwei Haken, beide an, jeder für sich (K15.1)', async () => {
    await opened()
    await openTab('Ansichten')
    const box = (key: string) => app.$<HTMLInputElement>(`${DIALOG} input[data-k="${key}"]`)
    expect(box('dayMonthName')?.checked).toBe(true)
    expect(box('miniWeekNumbers')?.checked).toBe(true)
    expect(app.text(`${DIALOG} #setting-dayMonthName-hint`)).toBe(t('settingsDayMonthNameHint'))
    await app.click(`${DIALOG} input[data-k="dayMonthName"]`)
    expect(app.settings()).toMatchObject({ dayMonthName: false, miniWeekNumbers: true })
    await app.click(`${DIALOG} input[data-k="miniWeekNumbers"]`)
    expect(app.settings()).toMatchObject({ dayMonthName: false, miniWeekNumbers: false })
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
    app.$<HTMLSelectElement>(`${DIALOG} select[data-k="excerpt:${id}"]`) as HTMLSelectElement
  async function chooseExcerpt(id: string, label: string): Promise<void> {
    const field = excerpt(id)
    const option = [...field.options].find((candidate) => candidate.textContent === label)
    if (!option) throw new Error(`«${label}» fehlt`)
    field.value = option.value
    field.dispatchEvent(new Event('change', { bubbles: true }))
    await app.settled()
  }

  it('zeigt je beschreibbarem Kalender auf einem Server eine Auswahl', async () => {
    await opened(
      { calendars: calendars(), settings: { excerptLevels: { team: 'headers' } } },
      'Aus der Mail',
    )

    expect(
      app
        .$$<HTMLSelectElement>(`${DIALOG} select[data-k^="excerpt:"]`)
        .map((field) => [field.labels?.[0]?.textContent, field.selectedOptions[0]?.textContent]),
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
    await opened(
      { calendars: calendars(), settings: { excerptLevels: { team: 'headers' } } },
      'Aus der Mail',
    )

    await chooseExcerpt('cloud', 'Nur der Verweis auf die Mail')
    expect(app.settings().excerptLevels).toEqual({ team: 'headers', cloud: 'link' })

    await chooseExcerpt('team', 'Beim nächsten Mal fragen')
    expect(app.settings().excerptLevels).toEqual({ cloud: 'link' })
  })

  it('sagt ohne Kalender auf einem Server, dass lokal immer der ganze Text steht', async () => {
    await opened({}, 'Aus der Mail')

    expect(app.$(`${DIALOG} select[data-k^="excerpt:"]`)).toBeNull()
    expect(app.text(`${DIALOG} [role="tabpanel"] .hint`)).toBe(
      'In lokalen Kalendern steht immer der ganze Text. Du hast keinen beschreibbaren Kalender auf einem Server.',
    )
  })
})

describe('«Über», Tab «Change-Log»', () => {
  it('zeigt die Neuerungen bis zur installierten Version', async () => {
    await opened({ version: '0.2.0', published: [] })
    await openAbout()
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
    await openAbout()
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
    await openAbout()
    await expect.poll(() => app.text(`${DIALOG} .upd h3`)).toBe('Version 9.0.0 steht bereit')
    expect(app.text(`${DIALOG} .upd`)).toContain('Etwas Neues')
    expect(app.text(`${DIALOG} .upd`)).not.toContain('Schon da')
    expect(app.text(`${DIALOG} .upd`)).toContain('Nach Updates suchen')
  })

  it('sagt es, wenn sich die neueste Version nicht feststellen lässt', async () => {
    await opened({ version: '0.2.0', published: new Error('kein Netz') })
    await openAbout()
    await expect
      .poll(() => app.text(`${DIALOG} [role="status"]`))
      .toContain('liess sich nicht feststellen')
    expect(app.$$(`${DIALOG} .clog h4`).length).toBeGreaterThan(0)
  })

  it('fragt erst beim Öffnen von «Über» nach der neuesten Version', async () => {
    await opened({ version: '0.2.0', published: [] })
    expect(app.about.asked).toBe(0)
    await openAbout()
    await expect.poll(() => app.about.asked).toBe(1)
  })
})

describe('«Über», Tab «3rd-Party Libraries»', () => {
  it('nennt Preact mit Version, Lizenz und Links', async () => {
    await opened()
    await openAbout('3rd-Party Libraries')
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
    await openAbout('3rd-Party Libraries')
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
    await openAbout('3rd-Party Libraries')
    await expect.poll(() => app.$$(`${DIALOG} table.libs a`).length).toBeGreaterThan(0)
    const link = app.$<HTMLAnchorElement>(`${DIALOG} table.libs a`)
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    link?.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)
    expect(app.about.opened).toEqual([link?.getAttribute('href')])
  })
})

describe('«Über», Tab «Über»', () => {
  it('zeigt Namen, Version, Urhebervermerk und die Ablage des Quellcodes', async () => {
    await opened({ version: '0.2.0' })
    await openAbout('Über')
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
    await openAbout('Über')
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
    await page.viewport(1320, 280)
    try {
      await opened({ width: 1320, height: 280 })
      const panel = app.$<HTMLElement>(`${DIALOG} .tabp`) as HTMLElement
      const edge = panel.getBoundingClientRect().right

      const covered = app
        .$$<HTMLElement>(`${DIALOG} .tabp select, ${DIALOG} .tabp .rc, ${DIALOG} .tabp .sub`)
        .filter((element) => element.getBoundingClientRect().right > edge - 14)
        .map((element) => element.getAttribute('data-k') || element.className)

      expect(panel.scrollHeight).toBeGreaterThan(panel.clientHeight)
      expect(covered).toEqual([])
      expect(edge).toBeLessThan((app.$(DIALOG) as HTMLElement).getBoundingClientRect().right)
    } finally {
      await page.viewport(before.width, before.height)
    }
  })
})

const MAIL_ID = 'mail-addin@lod911'
const VIEWER_ID = 'mail-viewer-addin@lod911'
const SEARCH_ID = 'search-addin@lod911'

describe('Einstellungen von Linus-Mail im selben Dialog (K8.8)', () => {
  const MAIL: SettingSection[] = [
    {
      id: 'work',
      title: 'Arbeitsweise',
      fields: [
        {
          key: 'workMode',
          kind: 'select',
          label: 'Mails schreiben',
          hint: 'Eine Änderung gilt ab der nächsten Mail.',
          value: 'editorOnly',
          options: [
            { value: 'editorOnly', label: 'Nur Editor' },
            { value: 'sideBySide', label: 'Editor und Thunderbird-Fenster' },
          ],
        },
        { key: 'hideOriginalButtons', kind: 'check', label: 'Knöpfe ausblenden', value: false },
      ],
    },
    {
      id: 'text',
      title: 'Text',
      fields: [
        {
          key: 'font',
          kind: 'select',
          label: 'Schriftart',
          value: 'Arial',
          options: [
            { value: 'Arial', label: 'Arial' },
            { value: 'Verdana', label: 'Verdana' },
          ],
        },
      ],
    },
  ]
  const groups = () => app.$$(`${DIALOG} .setn .grp`).map((group) => group.textContent)
  const tabs = () => app.$$(`${DIALOG} [role="tab"]`).map((tab) => tab.textContent)
  const mailField = <T extends HTMLElement>(key: string) =>
    app.$<T>(`${DIALOG} [role="tabpanel"] [data-mk="${key}"]`)
  const type = async (text: string) => {
    const field = app.$<HTMLInputElement>(`${DIALOG} input[type="search"]`)
    if (!field) throw new Error('Suchfeld fehlt')
    field.value = text
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await app.settled()
  }

  it('zeigt ohne Linus-Mail nur die eigene Gruppe', async () => {
    await opened()

    expect(groups()).toEqual(['Linus-Kalender'])
    expect(tabs()).toHaveLength(6)
  })

  it('zeigt mit Linus-Mail eine zweite Gruppe mit dessen Abschnitten', async () => {
    await opened({ mailSettings: MAIL })

    expect(groups()).toEqual(['Linus-Kalender', 'Linus-Editor'])
    expect(tabs().slice(6)).toEqual(['Arbeitsweise', 'Text', 'Über'])
    // Die zweite Gruppe steht unter der ersten
    const [own, other] = app
      .$$(`${DIALOG} .setn .grp`)
      .map((group) => group.getBoundingClientRect())
    const last = app.$$(`${DIALOG} [role="tab"]`)[5]?.getBoundingClientRect()
    expect(own && other && last && other.top >= last.bottom && own.top < other.top).toBe(true)
  })

  it('zeigt die Felder eines Abschnitts mit Hinweis', async () => {
    await opened({ mailSettings: MAIL }, 'Arbeitsweise')

    expect(app.$$(`${DIALOG} [role="tabpanel"] .row .rl`).map((row) => row.textContent)).toEqual([
      'Mails schreiben',
      'Knöpfe ausblenden',
    ])
    const select = mailField<HTMLSelectElement>('workMode')
    expect(select?.selectedOptions[0]?.textContent).toBe('Nur Editor')
    expect(app.text(`${DIALOG} [role="tabpanel"] .row .sub`)).toBe(
      'Eine Änderung gilt ab der nächsten Mail.',
    )
    expect(mailField<HTMLInputElement>('hideOriginalButtons')?.checked).toBe(false)
    expect(app.text(`${DIALOG} [role="tabpanel"] .hint`)).toContain('Linus-Editor')
  })

  it('ändert eine Auswahl bei Linus-Mail und zeigt, was es danach meldet', async () => {
    await opened({ mailSettings: MAIL }, 'Arbeitsweise')
    const select = mailField<HTMLSelectElement>('workMode') as HTMLSelectElement
    select.focus()

    select.value = 'sideBySide'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await app.settled()

    expect(app.siblingChanges).toEqual([[MAIL_ID, 'workMode', 'sideBySide']])
    expect(mailField<HTMLSelectElement>('workMode')?.value).toBe('sideBySide')
    // Das Feld bleibt dasselbe: Der Fokus geht nicht verloren
    expect(document.activeElement).toBe(select)
  })

  it('setzt einen Haken bei Linus-Mail', async () => {
    await opened({ mailSettings: MAIL }, 'Arbeitsweise')

    mailField<HTMLInputElement>('hideOriginalButtons')?.click()
    await app.settled()

    expect(app.siblingChanges).toEqual([[MAIL_ID, 'hideOriginalButtons', true]])
    expect(mailField<HTMLInputElement>('hideOriginalButtons')?.checked).toBe(true)
  })

  it('findet auch die Einstellungen von Linus-Mail und nennt die Gruppe', async () => {
    await opened({ mailSettings: MAIL })

    await type('schrift')

    expect(app.$$(`${DIALOG} [role="tabpanel"] .row .rl`).map((row) => row.textContent)).toEqual([
      'Schriftart',
    ])
    expect(app.$$(`${DIALOG} [role="tabpanel"] h3`).map((head) => head.textContent)).toEqual([
      'Linus-Editor · Text',
    ])
    // Auch über das, was zur Wahl steht
    await type('verdana')
    expect(mailField('font')).not.toBeNull()
  })

  it('zeigt neben «Linus-Editor» die Quick Actions von Linus-Mail', async () => {
    const answer = {
      name: 'Linus-Mail',
      subgroup: 'Linus-Editor',
      quickActions: true,
      sections: MAIL,
    }
    const office = { id: 'office', name: 'Büro', folders: [{ path: '/Archiv', name: 'Archiv' }] }
    const draft = { id: 'a', name: 'Ablegen', color: '#1f6feb', accountId: 'office' }
    await opened(
      {
        siblings: { [MAIL_ID]: answer },
        mailQuickActions: {
          accounts: [office],
          actions: [{ ...draft, folderPath: '/Archiv', folderName: 'Archiv' }],
        },
      },
      'Quick Actions',
    )

    expect(groups()).toEqual(['Linus-Kalender', 'Linus-Mail'])
    expect(app.$$(`${DIALOG} .setn .subgrp`).map((each) => each.textContent)).toEqual([
      'Linus-Editor',
    ])
    expect(tabs().slice(6)).toEqual(['Arbeitsweise', 'Text', 'Quick Actions', 'Über'])
    expect(app.text(`${DIALOG} [role="tabpanel"] [data-action="a"] .t`)).toBe('AblegenArchiv')
  })

  it('erreicht die Abschnitte von Linus-Mail mit den Pfeiltasten', async () => {
    await opened({ mailSettings: MAIL }, 'Über')
    app.$$<HTMLElement>(`${DIALOG} [role="tab"]`)[7]?.focus()

    await press('ArrowDown')

    expect(document.activeElement?.textContent).toBe('Arbeitsweise')
    expect(document.activeElement?.getAttribute('aria-selected')).toBe('true')
  })
})

describe('Einstellungen aller Linus-Add-ins im selben Dialog (K12.3)', () => {
  const PANEL = `${DIALOG} [role="tabpanel"]`
  const mailAnswer = () => ({
    sections: [
      {
        id: 'text',
        title: 'Text',
        fields: [
          {
            key: 'font',
            kind: 'select',
            label: 'Schriftart',
            value: 'Arial',
            options: [
              { value: 'Arial', label: 'Arial' },
              { value: 'Verdana', label: 'Verdana' },
            ],
          },
        ],
      },
    ],
  })
  const zoom = {
    key: 'zoom',
    kind: 'select',
    label: 'Vergrösserung beim Öffnen',
    value: '100',
    options: [
      { value: '100', label: '100 %' },
      { value: 'fit', label: 'Ganze Seite' },
    ],
  }
  const mark = { key: 'mark', kind: 'color', label: 'Farbe der Fundstellen', value: '#ffe08a' }
  const winmail = { key: 'winmail', kind: 'check', label: 'winmail.dat auspacken', value: true }
  const LOCKED = 'Gesperrt: In dieser Version immer an.'
  const viewerAnswer = (name = 'Linus-Mail-Viewer') => ({
    name,
    sections: [
      {
        id: 'view',
        title: 'Ansicht',
        fields: [
          zoom,
          mark,
          { ...mark, key: 'frame', label: 'Farbe des Rahmens', value: '' },
          { ...winmail, hint: LOCKED, disabled: true },
          { key: 'tomorrow', kind: 'slider', label: 'Eine Feldart von morgen', value: 3 },
        ],
      },
    ],
  })
  // Derselbe Abschnitt und derselbe Schlüssel wie beim Viewer: Jedes Add-in zählt für sich
  const searchAnswer = () => ({
    name: 'Linus-Suche',
    sections: [
      {
        id: 'view',
        title: 'Treffer',
        fields: [
          {
            key: 'zoom',
            kind: 'select',
            label: 'Treffer je Seite',
            value: '20',
            options: [
              { value: '20', label: '20' },
              { value: '50', label: '50' },
            ],
          },
        ],
      },
    ],
  })
  const groups = () => app.$$(`${DIALOG} .setn .grp`).map((group) => group.textContent)
  const tabs = () => app.$$(`${DIALOG} [role="tab"]`).map((tab) => tab.textContent)
  const from = <T extends HTMLElement>(slug: string, key: string) =>
    app.$<T>(`${PANEL} [data-from="${slug}"] [data-mk="${key}"]`)
  const reset = (key: string) =>
    app.$<HTMLButtonElement>(`${PANEL} [data-from="viewer"] [data-reset="${key}"]`)
  const hintOf = (field: HTMLElement | null) =>
    document.getElementById(field?.getAttribute('aria-describedby') ?? '')?.textContent
  const type = async (text: string) => {
    const field = app.$<HTMLInputElement>(`${DIALOG} input[type="search"]`)
    if (!field) throw new Error('Suchfeld fehlt')
    field.value = text
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await app.settled()
  }
  const change = async (field: HTMLInputElement | HTMLSelectElement | null, value: string) => {
    if (!field) throw new Error('Feld fehlt')
    field.value = value
    field.dispatchEvent(new Event('change', { bubbles: true }))
    await app.settled()
  }

  it('zeigt jedes Add-in, das antwortet, als eigene Gruppe in fester Reihenfolge', async () => {
    await opened({
      siblings: {
        [SEARCH_ID]: searchAnswer(),
        [VIEWER_ID]: viewerAnswer(),
        [MAIL_ID]: mailAnswer(),
      },
    })

    expect(groups()).toEqual(['Linus-Kalender', 'Linus-Editor', 'Linus-Mail-Viewer', 'Linus-Suche'])
    expect(tabs().slice(6)).toEqual(['Text', 'Über', 'Ansicht', 'Über', 'Treffer', 'Über'])
  })

  it('lässt die Gruppe weg, wenn ein Add-in fehlt oder Unbrauchbares sagt, und meldet nichts', async () => {
    await opened({
      siblings: {
        [MAIL_ID]: new Error('Could not establish connection. Receiving end does not exist.'),
        [VIEWER_ID]: { name: 'Linus-Mail-Viewer', sections: 'keine' },
        [SEARCH_ID]: searchAnswer(),
      },
    })

    expect(groups()).toEqual(['Linus-Kalender', 'Linus-Suche'])
    expect(tabs().slice(6)).toEqual(['Treffer', 'Über'])
    expect(app.text(DIALOG)).not.toContain('Linus-Mail-Viewer')
    expect(app.$$('[role="alert"], [role="status"]').map((note) => note.textContent)).toEqual([])
  })

  it('zeigt ein Add-in ohne Einstellungen mit «Über» und dem, was es von sich sagt', async () => {
    await opened({
      siblings: { [VIEWER_ID]: { name: 'Linus-Mail-Viewer', sections: [] } },
      siblingAbouts: {
        [VIEWER_ID]: {
          name: 'Linus-Mail-Viewer',
          version: '0.4.0',
          copyright: 'Copyright (C) 2026 Li.O.',
          changelog: [{ version: '0.4.0', date: '2026-12-26', changes: ['Neu: Über'] }],
          newer: [],
        },
      },
    })

    expect(groups()).toEqual(['Linus-Kalender', 'Linus-Mail-Viewer'])
    expect(tabs().slice(6)).toEqual(['Über'])
    await app.click(`${DIALOG} #settings-tab-viewer-about`)
    await expect
      .poll(() => app.text(`${DIALOG} .abt [role="tabpanel"] h3`))
      .toBe('Linus-Mail-Viewer')
    expect(app.text(`${DIALOG} .abt [role="tab"][aria-selected="true"]`)).toBe('Über')
    await app.click(`${DIALOG} #about-tab-changelog`)
    expect(app.text(`${DIALOG} .abt [role="tabpanel"] h3`)).toBe('Installiert: Version 0.4.0')
    expect(app.text(`${DIALOG} .abt .clog`)).toContain('Neu: Über')
  })

  it('sagt es, wenn ein anderes Add-in sich noch nicht beschreibt', async () => {
    await opened({ siblings: { [SEARCH_ID]: searchAnswer() } })
    await app.click(`${DIALOG} #settings-tab-search-about`)
    await expect
      .poll(() => app.text(`${DIALOG} [role="tabpanel"]`))
      .toContain('erst ab einer neueren Version')
  })

  it('fragt nur die drei bekannten Add-ins', async () => {
    await opened({
      siblings: { 'fremd@example.com': { ...searchAnswer(), name: 'Fremd' } },
    })

    expect(groups()).toEqual(['Linus-Kalender'])
  })

  it('ein Add-in, das nicht antwortet, hält die anderen nicht auf', async () => {
    await opened({
      siblings: { [MAIL_ID]: () => new Promise(() => {}), [SEARCH_ID]: searchAnswer() },
    })

    expect(groups()).toEqual(['Linus-Kalender', 'Linus-Suche'])
  })

  it('eine späte Antwort reiht sich an ihrem Platz ein; der gewählte Abschnitt bleibt gewählt', async () => {
    let arrive: (answer: unknown) => void = () => {}
    const late = new Promise((resolve) => {
      arrive = resolve
    })
    await opened({ siblings: { [MAIL_ID]: () => late, [SEARCH_ID]: searchAnswer() } }, 'Treffer')

    arrive(mailAnswer())
    await app.settled()

    expect(groups()).toEqual(['Linus-Kalender', 'Linus-Editor', 'Linus-Suche'])
    expect(app.text(`${DIALOG} [role="tab"][aria-selected="true"]`)).toBe('Treffer')
    expect(from('search', 'zoom')).not.toBeNull()
  })

  it('nennt die Gruppe so, wie das Add-in sich selbst nennt', async () => {
    await opened({ siblings: { [VIEWER_ID]: viewerAnswer('Linus-Betrachter') } }, 'Ansicht')

    expect(groups()).toEqual(['Linus-Kalender', 'Linus-Betrachter'])
    expect(app.text(`${PANEL} .hint`)).toBe(
      'Diese Einstellungen gehören zum Add-in Linus-Betrachter und gelten sofort.',
    )
  })

  it('zeichnet Auswahl, Farbe und Haken; eine Feldart, die es nicht kennt, fällt weg', async () => {
    await opened({ siblings: { [VIEWER_ID]: viewerAnswer() } }, 'Ansicht')

    expect(app.$$(`${PANEL} .row .rl`).map((row) => row.textContent)).toEqual([
      'Vergrösserung beim Öffnen',
      'Farbe der Fundstellen',
      'Farbe des Rahmens',
      'winmail.dat auspacken',
    ])
    expect(from<HTMLSelectElement>('viewer', 'zoom')?.selectedOptions[0]?.textContent).toBe('100 %')
    expect(from<HTMLInputElement>('viewer', 'mark')?.type).toBe('color')
    expect(from<HTMLInputElement>('viewer', 'winmail')?.type).toBe('checkbox')
  })

  it('Farbe: zeigt den Wert, ändert ihn beim Add-in und stellt mit «Wie vorgegeben» die Vorgabe her', async () => {
    await opened({ siblings: { [VIEWER_ID]: viewerAnswer() } }, 'Ansicht')
    const color = () => from<HTMLInputElement>('viewer', 'mark')
    expect(color()?.value).toBe('#ffe08a')
    expect(reset('mark')?.textContent).toBe('Wie vorgegeben')
    expect(reset('mark')?.disabled).toBe(false)

    await change(color(), '#112233')

    expect(app.siblingChanges).toEqual([[VIEWER_ID, 'mark', '#112233']])
    expect(color()?.value).toBe('#112233')

    reset('mark')?.click()
    await app.settled()

    expect(app.siblingChanges.at(-1)).toEqual([VIEWER_ID, 'mark', ''])
    expect(reset('mark')?.disabled).toBe(true)
    expect(color()?.classList.contains('unset')).toBe(true)
  })

  it('Farbe ohne eigene Wahl: nichts zurückzustellen, und das Farbfeld gibt sich als leer zu erkennen', async () => {
    await opened({ siblings: { [VIEWER_ID]: viewerAnswer() } }, 'Ansicht')

    expect(reset('frame')?.disabled).toBe(true)
    expect(from('viewer', 'frame')?.classList.contains('unset')).toBe(true)
    expect(from('viewer', 'mark')?.classList.contains('unset')).toBe(false)
    expect(from('viewer', 'frame')?.getAttribute('aria-label')).toBeNull()
    expect(app.$(`${PANEL} label[for="${from('viewer', 'frame')?.id}"]`)?.textContent).toBe(
      'Farbe des Rahmens',
    )
  })

  it('ein gesperrtes Feld lässt sich nicht ändern und sagt, warum', async () => {
    await opened(
      {
        siblings: {
          [VIEWER_ID]: {
            sections: [
              {
                id: 'view',
                title: 'Ansicht',
                fields: [
                  { ...zoom, disabled: true, hint: LOCKED },
                  { ...mark, disabled: true, hint: LOCKED },
                  { ...winmail, disabled: true, hint: LOCKED },
                ],
              },
            ],
          },
        },
      },
      'Ansicht',
    )
    const fields = ['zoom', 'mark', 'winmail'].map((key) =>
      from<HTMLInputElement | HTMLSelectElement>('viewer', key),
    )

    expect(fields.map((field) => field?.disabled)).toEqual([true, true, true])
    expect(fields.map(hintOf)).toEqual([LOCKED, LOCKED, LOCKED])
    expect(reset('mark')?.disabled).toBe(true)
    expect(from<HTMLInputElement>('viewer', 'winmail')?.checked).toBe(true)
    from('viewer', 'winmail')?.click()
    reset('mark')?.click()
    await app.settled()
    expect(app.siblingChanges).toEqual([])
  })

  it('ein Feld ohne Sperre ist frei, auch neben einem gesperrten', async () => {
    await opened({ siblings: { [VIEWER_ID]: viewerAnswer() } }, 'Ansicht')

    expect(from<HTMLInputElement>('viewer', 'winmail')?.disabled).toBe(true)
    expect(from<HTMLSelectElement>('viewer', 'zoom')?.disabled).toBe(false)
    expect(from<HTMLInputElement>('viewer', 'mark')?.disabled).toBe(false)
  })

  it('gleiche Schlüssel und Abschnitte zweier Add-ins kommen sich nicht in die Quere', async () => {
    await opened(
      { siblings: { [VIEWER_ID]: viewerAnswer(), [SEARCH_ID]: searchAnswer() } },
      'Treffer',
    )
    expect(app.$$(`${PANEL} .row .rl`).map((row) => row.textContent)).toEqual(['Treffer je Seite'])

    await change(from<HTMLSelectElement>('search', 'zoom'), '50')

    expect(app.siblingChanges).toEqual([[SEARCH_ID, 'zoom', '50']])
    expect(from<HTMLSelectElement>('search', 'zoom')?.value).toBe('50')
    await openTab('Ansicht')
    expect(from<HTMLSelectElement>('viewer', 'zoom')?.value).toBe('100')
  })

  it('die Suche findet Felder aller Add-ins und nennt Gruppe und Abschnitt', async () => {
    await opened({ siblings: { [VIEWER_ID]: viewerAnswer(), [SEARCH_ID]: searchAnswer() } })

    // «Ganze Seite» steht beim Viewer zur Wahl, «Treffer je Seite» heisst ein Feld der Suche
    await type('seite')

    expect(
      app
        .$$(`${PANEL} h3`)
        .map((head) => head.textContent)
        .sort(),
    ).toEqual(['Linus-Mail-Viewer · Ansicht', 'Linus-Suche · Treffer'])
    const found = [from('viewer', 'zoom'), from('search', 'zoom')]
    expect(found.every((field) => field !== null)).toBe(true)
    expect(found[0]?.id).not.toBe(found[1]?.id)
    // Ein gefundenes Feld lässt sich gleich ändern, beim richtigen Add-in
    await change(from<HTMLSelectElement>('viewer', 'zoom'), 'fit')
    expect(app.siblingChanges).toEqual([[VIEWER_ID, 'zoom', 'fit']])
  })

  it('die Suche findet ein Add-in auch über seinen Namen', async () => {
    await opened({ siblings: { [VIEWER_ID]: viewerAnswer(), [SEARCH_ID]: searchAnswer() } })

    await type('viewer')

    expect(app.$$(`${PANEL} h3`).map((head) => head.textContent)).toEqual([
      'Linus-Mail-Viewer · Ansicht',
    ])
  })

  it('erreicht die Abschnitte aller Gruppen mit den Pfeiltasten und kommt wieder oben an', async () => {
    await opened({ siblings: { [VIEWER_ID]: viewerAnswer(), [SEARCH_ID]: searchAnswer() } }, 'Über')
    app.$$<HTMLElement>(`${DIALOG} .setn [role="tab"]`)[5]?.focus()

    await press('ArrowDown')
    expect(document.activeElement?.textContent).toBe('Ansicht')
    await press('ArrowDown')
    expect(document.activeElement?.id).toBe('settings-tab-viewer-about')
    await press('ArrowDown')
    expect(document.activeElement?.textContent).toBe('Treffer')
    expect(from('search', 'zoom')).not.toBeNull()
    await press('ArrowDown')
    expect(document.activeElement?.id).toBe('settings-tab-search-about')
    await press('ArrowDown')
    expect(document.activeElement?.textContent).toBe('Allgemein')
  })

  it('zeigt die Gruppen auch im Dialog des Tabs «Linus-Aufgaben»', async () => {
    app = await renderApp({ tasksTab: {}, siblings: { [VIEWER_ID]: viewerAnswer() } })
    await app.click('.tb [data-act="table-menu"]')
    await app.click('.tmenu [data-cmd="settings"]')

    expect(groups()).toEqual(['Linus-Kalender', 'Linus-Mail-Viewer'])
  })
})

describe('Was der eigene Dialog zur Wahl stellt, beschreibt Linus-Kalender auch den anderen (K12.1)', () => {
  const PANEL = `${DIALOG} [role="tabpanel"]`
  const calendars = () => [calendar(), calendar({ id: 'team', name: 'Team', type: 'caldav' })]

  it('nennt dieselben Einstellungen, Abschnitt für Abschnitt', async () => {
    await opened({ calendars: calendars() })
    const described = describeSettings(DEFAULT_SETTINGS, {
      t,
      nowMs: NOW,
      calendars: calendars(),
      takeover: null,
    })

    for (const section of described) {
      await openTab(section.title)
      const inDialog = app.$$(`${PANEL} [data-k]`).map((field) => field.dataset.k)
      expect(inDialog, section.title).toEqual(section.fields.map((field) => field.key))
    }
    // Und kein Abschnitt mit Zeilen fehlt in der Beschreibung
    expect(tabs().slice(0, 5)).toEqual(described.map((section) => section.title))
  })

  it('bietet je Auswahl dieselben Möglichkeiten in derselben Reihenfolge', async () => {
    // Die Testumgebung gibt sonst für Woche und Tagesspalten «Mo bis So» vor
    await opened({ calendars: calendars(), settings: DEFAULT_SETTINGS })
    const described = describeSettings(DEFAULT_SETTINGS, {
      t,
      nowMs: NOW,
      calendars: calendars(),
      takeover: null,
    })

    for (const section of described) {
      await openTab(section.title)
      for (const field of section.fields) {
        if (field.kind !== 'select') continue
        const own = app.$<HTMLSelectElement>(`${PANEL} select[data-k="${field.key}"]`)
        expect(
          [...(own?.options ?? [])].map((option) => option.textContent),
          field.key,
        ).toEqual(field.options.map((option) => option.label))
        expect(own?.selectedOptions[0]?.textContent, field.key).toBe(
          field.options.find((option) => option.value === field.value)?.label,
        )
      }
    }
  })

  const tabs = () => app.$$(`${DIALOG} [role="tab"]`).map((tab) => tab.textContent)
})
