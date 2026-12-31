import { afterEach, describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { alphabetical } from '../../../tests/support/order'
import { hoverOver, mouseAway, press, release } from '../../../tests/support/pointer'
import { type AppOptions, at, type RenderedApp, renderApp } from '../../../tests/support/render-app'

let app: RenderedApp
afterEach(() => app?.unmount())

const element = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const found = app.$<T>(selector)
  if (!found) throw new Error(`Nicht gefunden: ${selector}`)
  return found
}
const calls = (name: string) => app.source.callsOf(name)
const toast = () => app.text('.toast .msg')
const options = () => app.$$('.pal [role="option"]').map((line) => line.firstChild?.textContent)
/** Die Überschriften der Gruppen, wie sie ohne Suchwort stehen */
const groups = () => app.$$('.pal .list .grp').map((line) => line.textContent)
const chosen = () => app.$('.pal [role="option"][aria-selected="true"]')?.firstChild?.textContent
const query = () => element<HTMLInputElement>('.pal input')

/** Ein Tastendruck dort, wo der Fokus steht; liefert, ob die Seite ihn für sich genommen hat */
async function key(name: string, init: KeyboardEventInit = {}): Promise<boolean> {
  const event = new KeyboardEvent('keydown', {
    key: name,
    bubbles: true,
    cancelable: true,
    ...init,
  })
  ;(document.activeElement ?? document.body).dispatchEvent(event)
  await app.settled()
  return event.defaultPrevented
}
const shortcut = () => key('P', { ctrlKey: true, shiftKey: true })
/** Ein Klick im Plan wählt den Eintrag und öffnet sein Feld */
async function open(id: string): Promise<void> {
  release(press(element(`[data-item="${id}"]`)))
  await app.settled()
}
/** Der Eintrag bleibt gewählt, wenn das Feld wieder zu ist */
async function choose(id: string): Promise<void> {
  await open(id)
  await app.click('.panel [data-act="cancel"]')
}
async function search(text: string): Promise<void> {
  const input = query()
  input.value = text
  input.dispatchEvent(new InputEvent('input', { bubbles: true }))
  await app.settled()
}
async function run(label: string): Promise<void> {
  const line = app.$$('.pal [role="option"]').find((l) => l.firstChild?.textContent === label)
  if (!line) throw new Error(`Kein Befehl «${label}»`)
  line.click()
  await app.settled()
}

const GENERAL = [
  'Neuer Termin …',
  'Neue Aufgabe …',
  'Gehe zu: Planen',
  'Gehe zu: Zeit finden',
  'Gehe zu: Heute',
  'Linus-Aufgaben öffnen',
  'Mit Server synchronisieren',
  'Einstellungen …',
]
const meeting = () =>
  item({ id: 'sitzung', title: 'Sitzung', startMs: at(12, 14), endMs: at(12, 15) })
const chore = (fields = {}) =>
  item({
    id: 'belege',
    type: 'task',
    title: 'Belege',
    startMs: at(12, 11),
    endMs: at(12, 11, 30),
    ...fields,
  })
const calendars = () => [calendar(), calendar({ id: 'home', name: 'Privat', color: '#1a7f37' })]
const withItems = (more: AppOptions = {}) =>
  renderApp({ items: [meeting(), chore()], calendars: calendars(), ...more })

describe('Befehlsmenü öffnen und schliessen (V166, V169)', () => {
  it('hat in der Kopfzeile den Knopf «Befehle» mit dem Kürzel im Hinweis', async () => {
    app = await renderApp()

    const button = element('.tb [data-act="commands"]')
    expect(button.textContent).toBe('Befehle')
    expect(button.title).toBe('Befehle (Ctrl+Shift+P)')
    expect(button.getAttribute('aria-haspopup')).toBe('dialog')
  })

  it('öffnet mit dem Knopf als Dialog: Suchfeld mit Fokus, keine Zeile vorgewählt', async () => {
    app = await renderApp()

    await app.click('.tb [data-act="commands"]')

    const dialog = element('.pal')
    expect(dialog.getAttribute('role')).toBe('dialog')
    expect(dialog.getAttribute('aria-label')).toBe('Befehle')
    expect(document.activeElement).toBe(query())
    expect(query().placeholder).toBe('Befehl suchen …')
    expect(app.text('.pal .cx')).toBe('Nichts gewählt')
    expect(options()).toEqual(alphabetical(GENERAL))
    expect(chosen()).toBeUndefined()
    expect(query().getAttribute('aria-activedescendant')).toBeNull()
  })

  it('tut mit Enter nichts, solange keine Zeile gewählt ist', async () => {
    app = await renderApp({ recentCommands: ['goto-today'] })
    await shortcut()
    expect(options()[0]).toBe('Gehe zu: Heute')

    expect(await key('Enter')).toBe(true)

    expect(app.$('.pal')).not.toBeNull()
    expect(element('main').dataset.area).not.toBe('today')
    expect(chosen()).toBeUndefined()
  })

  it('tut mit Enter auch dann nichts, wenn die Maus über einer Zeile steht', async () => {
    app = await renderApp({ recentCommands: ['goto-today'] })
    await shortcut()
    // Auch nach der kurzen Sperre, die auf nachkommende Zeilen folgt
    await new Promise((resolve) => setTimeout(resolve, 600))
    const row = element('.pal [role="option"]')
    expect(row.firstChild?.textContent).toBe('Gehe zu: Heute')

    await hoverOver(row)
    await app.settled()

    expect(chosen()).toBeUndefined()
    expect(query().getAttribute('aria-activedescendant')).toBeNull()
    expect(await key('Enter')).toBe(true)
    expect(app.$('.pal')).not.toBeNull()
    expect(element('main').dataset.area).not.toBe('today')
    await mouseAway()
  })

  it('öffnet mit Ctrl+Shift+P und nimmt die Tasten für sich', async () => {
    app = await renderApp()

    expect(await shortcut()).toBe(true)

    expect(app.$('.pal')).not.toBeNull()
    // Nochmals gedrückt, bleibt es offen
    expect(await shortcut()).toBe(true)
    expect(app.$$('.pal')).toHaveLength(1)
  })

  it('überhört Ctrl+P und Shift+P', async () => {
    app = await renderApp()

    expect(await key('p', { ctrlKey: true })).toBe(false)
    expect(await key('P', { shiftKey: true })).toBe(false)

    expect(app.$('.pal')).toBeNull()
  })

  it('schliesst mit Escape; der Fokus geht dorthin zurück, wo er war', async () => {
    app = await renderApp()
    const button = element('.tb [data-act="commands"]')
    button.focus()
    await app.click('.tb [data-act="commands"]')

    await key('Escape')

    expect(app.$('.pal')).toBeNull()
    expect(document.activeElement).toBe(button)
  })

  it('schliesst mit einem Klick neben das Befehlsmenü, nicht mit einem Klick hinein', async () => {
    app = await renderApp()
    await app.click('.tb [data-act="commands"]')

    element('.pal .cx').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await app.settled()
    expect(app.$('.pal')).not.toBeNull()

    element('.scrim').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await app.settled()
    expect(app.$('.pal')).toBeNull()
  })

  it('hält den Fokus mit Tab im Suchfeld', async () => {
    app = await renderApp()
    await app.click('.tb [data-act="commands"]')

    expect(await key('Tab')).toBe(true)

    expect(document.activeElement).toBe(query())
  })
})

describe('Worauf das Befehlsmenü wirkt (V167)', () => {
  it('wirkt auf den gewählten Eintrag', async () => {
    app = await withItems()
    await choose('belege')

    await shortcut()

    expect(app.text('.pal .cx')).toBe('Aufgabe: Belege')
    expect(options()).toEqual([
      ...alphabetical([
        'Erledigt',
        'Verschieben: nächster Tag, 08:00',
        'Verschieben: in 3 Tagen, 08:00',
        'Verschieben: nächste Woche, 08:00',
        'Bearbeiten …',
        'Duplizieren …',
        'In Termin umwandeln',
        'In Kalender «Privat» verschieben',
        'Löschen',
      ]),
      ...alphabetical(GENERAL),
    ])
    const hintOf = (label: string) =>
      app
        .$$('.pal [role="option"]')
        .find((line) => line.firstChild?.textContent === label)
        ?.querySelector('span')?.textContent
    expect(hintOf('Erledigt')).toBe('Aufgabe')
  })

  it('wirkt auf den Eintrag im offenen Feld', async () => {
    app = await withItems()
    await choose('belege')
    await open('sitzung')
    expect(app.$('.panel')).not.toBeNull()

    await shortcut()

    expect(app.text('.pal .cx')).toBe('Termin: Sitzung')
  })

  it('wirkt im Bereich Heute auf den dort gewählten Eintrag', async () => {
    app = await withItems({ settings: { startArea: 'today' } })
    await app.click('.hrow[data-id="belege"] [data-act="select"]')

    await shortcut()

    expect(app.text('.pal .cx')).toBe('Aufgabe: Belege')
  })
})

describe('Suchen und Bedienen (V169)', () => {
  it('sucht ohne Rücksicht auf Gross und Klein, mit mehreren Wörtern', async () => {
    app = await renderApp()
    await shortcut()

    await search('HEUTE gehe')

    expect(options()).toEqual(['Gehe zu: Heute'])
  })

  it('sagt, wenn nichts passt, und tut dann mit Enter nichts', async () => {
    app = await renderApp()
    await shortcut()

    await search('zzz')
    await key('Enter')

    expect(options()).toEqual([])
    expect(app.text('.pal .none')).toBe('Kein Befehl gefunden.')
    expect(element('.pal input.q').getAttribute('aria-expanded')).toBe('false')
    expect(app.$('.pal')).not.toBeNull()
  })

  it('wandert mit den Pfeiltasten und beginnt am Ende wieder vorn', async () => {
    app = await renderApp()
    await shortcut()

    const shown = alphabetical(GENERAL)

    await key('ArrowDown')
    expect(chosen()).toBe(shown[0])
    await key('ArrowDown')
    expect(chosen()).toBe(shown[1])
    await key('ArrowUp')
    await key('ArrowUp')
    expect(chosen()).toBe(shown.at(-1))
    await key('ArrowDown')
    expect(chosen()).toBe(shown[0])
    expect(query().getAttribute('aria-activedescendant')).toBe(
      app.$('.pal [role="option"][aria-selected="true"]')?.id,
    )
  })

  it('wählt mit dem Pfeil nach oben zuerst die letzte Zeile', async () => {
    app = await renderApp()
    await shortcut()

    await key('ArrowUp')

    expect(chosen()).toBe(alphabetical(GENERAL).at(-1))
  })

  it('wählt mit jedem Buchstaben die oberste Zeile; die Pfeiltasten gehen von dort weiter', async () => {
    app = await renderApp()
    await shortcut()
    await key('ArrowUp')

    await search('gehe')
    expect(options().length).toBeGreaterThan(2)
    expect(chosen()).toBe(options()[0])
    expect(query().getAttribute('aria-activedescendant')).toBe('lk-command-0')
    await key('ArrowDown')
    expect(chosen()).toBe(options()[1])

    await search('gehe z')
    expect(chosen()).toBe(options()[0])
    await key('ArrowUp')
    expect(chosen()).toBe(options().at(-1))
  })

  it('hat nach dem Leeren des Suchfelds keine Zeile gewählt; Leerzeichen zählen als leer', async () => {
    app = await renderApp()
    await shortcut()

    for (const blank of ['', '   ']) {
      await search('gehe')
      expect(chosen()).toBe(options()[0])

      await search(blank)

      expect(options()).toEqual(alphabetical(GENERAL))
      expect(chosen()).toBeUndefined()
      expect(query().getAttribute('aria-activedescendant')).toBeNull()
      await key('Enter')
      expect(app.$('.pal')).not.toBeNull()
    }
  })

  it('zeigt nach dem Tippen wieder den Anfang der Liste', async () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ id: `nr-${i}`, title: `Beispiel ${i}` }))
    app = await renderApp({
      siblingCommands: { 'search-addin@lod911': { name: 'Linus-Suche', commands: many } },
    })
    await shortcut()
    const list = element('.pal .list')
    await key('ArrowUp')
    expect(list.scrollTop).toBeGreaterThan(0)

    await search('beispiel')

    expect(list.scrollHeight).toBeGreaterThan(list.clientHeight)
    expect(list.scrollTop).toBe(0)
  })

  it('führt nach dem Tippen mit Enter die oberste Zeile aus und schliesst dann', async () => {
    app = await renderApp()
    await shortcut()
    await search('gehe heute')

    await key('Enter')

    expect(app.$('.pal')).toBeNull()
    expect(element('main').dataset.area).toBe('today')
  })

  it('führt mit Enter unmittelbar nach dem letzten Buchstaben aus, was dazu zuoberst steht', async () => {
    app = await renderApp()
    await shortcut()
    await search('neu')
    expect(chosen()).toMatch(/^Neue/)

    // Vor dem nächsten Bild: Zwischen zwei Eingaben des Users liegt nur das Ende der ersten
    query().value = 'gehe heute'
    query().dispatchEvent(new InputEvent('input', { bubbles: true }))
    await Promise.resolve()
    await key('Enter')

    expect(app.$('.pal')).toBeNull()
    expect(element('main').dataset.area).toBe('today')
  })

  it('lässt Enter und Pfeiltasten der Eingabe, solange ein Zeichen entsteht', async () => {
    app = await renderApp()
    await shortcut()
    await search('gehe')
    const first = options()[0]

    expect(await key('ArrowDown', { isComposing: true })).toBe(false)
    expect(chosen()).toBe(first)
    expect(await key('Enter', { isComposing: true })).toBe(false)
    expect(app.$('.pal')).not.toBeNull()

    expect(await key('ArrowDown')).toBe(true)
    expect(chosen()).toBe(options()[1])
  })
})

describe('Befehle ausführen (V168)', () => {
  it('wechselt den Bereich', async () => {
    app = await renderApp()
    await shortcut()

    await run('Gehe zu: Zeit finden')

    expect(element('main').dataset.area).toBe('findTime')
  })

  it('öffnet für «Neue Aufgabe …» das Feld; der Fokus steht im Titel', async () => {
    app = await renderApp()
    await shortcut()

    await run('Neue Aufgabe …')

    expect(app.text('.panel .ph .seg [aria-pressed="true"]')).toBe('Aufgabe')
    expect(document.activeElement).toBe(element('.panel [data-f="title"]'))
  })

  it('«Linus-Aufgaben öffnen» holt den Tab «Linus-Aufgaben» nach vorn (K12.10)', async () => {
    app = await renderApp()
    await shortcut()

    await run('Linus-Aufgaben öffnen')

    expect(app.tabsOpened).toEqual(['tasks'])
    expect(app.$('.pal')).toBeNull()
  })

  it('öffnet die Einstellungen', async () => {
    app = await renderApp()
    await shortcut()

    await run('Einstellungen …')

    expect(app.$('.setd')).not.toBeNull()
  })

  it('hakt die gewählte Aufgabe ab und meldet es', async () => {
    app = await withItems()
    await choose('belege')
    await shortcut()

    await run('Erledigt')

    expect(calls('modifyItem')).toHaveLength(1)
    expect(calls('modifyItem')[0]?.[1]).toMatchObject({ isCompleted: true })
    expect(toast()).toContain('Belege')
  })

  it('verschiebt auf den nächsten Tag zur Standardzeit', async () => {
    app = await withItems()
    await choose('belege')
    await shortcut()

    await run('Verschieben: nächster Tag, 08:00')

    expect(calls('modifyItem')[0]?.[1]).toMatchObject({
      startMs: at(13, 8),
      endMs: at(13, 8, 30),
    })
    expect(toast()).toMatch(/^Verschoben auf /)
  })

  it('zeigt für «Duplizieren …» das Duplikat im Feld und schreibt es erst beim Speichern (K9.5)', async () => {
    app = await withItems()
    await choose('sitzung')
    await shortcut()

    await run('Duplizieren …')

    expect(element<HTMLInputElement>('.panel [data-f="title"]').value).toBe('Sitzung')
    expect(app.$('.panel [data-act="delete"]')).toBeNull()
    expect(calls('addItem')).toEqual([])
  })

  it('löscht den gewählten Eintrag mit «Löschen» (K9.4)', async () => {
    app = await withItems()
    await choose('sitzung')
    await shortcut()

    await run('Löschen')

    expect(calls('deleteItem')[0]?.[0]).toMatchObject({ id: 'sitzung' })
    expect(toast()).toBe('Gelöscht: Sitzung')
  })

  it('öffnet für «Bearbeiten …» das Feld zum Eintrag', async () => {
    app = await withItems()
    await choose('sitzung')
    await shortcut()

    await run('Bearbeiten …')

    expect(element<HTMLInputElement>('.panel [data-f="title"]').value).toBe('Sitzung')
  })

  it('wandelt den Termin in eine Aufgabe um', async () => {
    app = await withItems()
    await choose('sitzung')
    await shortcut()

    await run('In Aufgabe umwandeln')

    expect(toast()).toMatch(/^In Aufgabe umgewandelt: Sitzung/)
  })

  it('verschiebt in einen anderen Kalender und meldet «Kalender geändert»', async () => {
    app = await withItems()
    await choose('sitzung')
    await shortcut()

    await run('In Kalender «Privat» verschieben')

    expect(calls('moveItem')).toHaveLength(1)
    expect(calls('moveItem')[0]?.[1]).toMatchObject({ calendarId: 'home' })
    expect(toast()).toBe('Kalender geändert: Privat')
    expect(app.$('.toast [data-act="undo"]')).not.toBeNull()
  })
})

describe('Ohne Suchwort: Gruppen, «Zuletzt verwendet» zuoberst', () => {
  const siblingCommands = {
    'search-addin@lod911': { name: 'Linus-Suche', commands: [{ id: 'search', title: 'Suche …' }] },
  }
  /** Die Zeilen des Menüs in ihrer Reihenfolge: Überschriften in eckigen Klammern */
  const lines = () =>
    app
      .$$('.pal .list > *')
      .map((line) =>
        line.getAttribute('role') === 'option'
          ? line.firstChild?.textContent
          : `[${line.textContent}]`,
      )

  it('zeigt die Befehle zum gewählten Eintrag als eigene Gruppe vor dem eigenen Add-in', async () => {
    app = await withItems({ siblingCommands })
    await choose('belege')
    await shortcut()

    expect(groups()).toEqual(['Zur Aufgabe', 'Linus-Kalender', 'Linus-Suche'])
    expect(lines().slice(0, 2)).toEqual(['[Zur Aufgabe]', 'Bearbeiten …'])
    expect(chosen()).toBeUndefined()
  })

  it('merkt sich, was ausgeführt wurde, und zeigt es beim nächsten Öffnen zuoberst', async () => {
    app = await renderApp({ siblingCommands })
    await shortcut()
    expect(groups()).toEqual(['Linus-Kalender', 'Linus-Suche'])

    await run('Gehe zu: Heute')
    await shortcut()
    await run('Suche …')
    await shortcut()

    expect(app.recentCommands).toEqual(['sibling-search-search', 'goto-today'])
    expect(lines().slice(0, 4)).toEqual([
      '[Zuletzt verwendet]',
      'Suche …',
      'Gehe zu: Heute',
      '[Linus-Kalender]',
    ])
    expect(options().filter((label) => label === 'Gehe zu: Heute')).toHaveLength(1)
    expect(groups()).toEqual(['Zuletzt verwendet', 'Linus-Kalender'])
  })

  it('zeigt, was in einer früheren Sitzung zuletzt verwendet wurde', async () => {
    app = await renderApp({ recentCommands: ['settings', 'gibt-es-nicht'] })
    await shortcut()

    expect(lines().slice(0, 3)).toEqual([
      '[Zuletzt verwendet]',
      'Einstellungen …',
      '[Linus-Kalender]',
    ])
  })

  it('wandert mit den Pfeiltasten über die Gruppen hinweg; Überschriften sind nicht wählbar', async () => {
    app = await renderApp({ recentCommands: ['settings'] })
    await shortcut()

    expect(chosen()).toBeUndefined()
    await key('ArrowDown')
    expect(chosen()).toBe('Einstellungen …')
    await key('ArrowDown')
    expect(chosen()).toBe(alphabetical(GENERAL.filter((label) => label !== 'Einstellungen …'))[0])
    await key('ArrowUp')
    await key('ArrowUp')
    expect(chosen()).toBe(options().at(-1))
  })

  it('zeigt mit Suchwort keine Gruppen: der beste Treffer zuerst', async () => {
    app = await renderApp({ siblingCommands, recentCommands: ['settings'] })
    await shortcut()

    await search('heute')

    expect(groups()).toEqual([])
    expect(options()).toEqual(['Gehe zu: Heute'])
  })
})

describe('Befehle der anderen Linus-Add-ins (K12.14)', () => {
  const SEARCH = 'search-addin@lod911'
  const MAIL = 'mail-addin@lod911'
  const siblingCommands = {
    [SEARCH]: {
      name: 'Linus-Suche',
      commands: [
        {
          id: 'search',
          title: 'Suche …',
          hint: 'Öffnet die Suche über Mails, Termine und Aufgaben',
          keys: 'Ctrl+K',
          keywords: ['finden', 'Volltext'],
        },
        { id: 'broken' },
      ],
    },
    [MAIL]: { commands: [{ id: 'new-mail', title: 'Neue Mail im Linus-Editor' }] },
  }
  const line = (label: string) =>
    app.$$('.pal [role="option"]').find((option) => option.firstChild?.textContent === label)

  it('stehen nach den eigenen, je Add-in eine Gruppe, mit dem Namen ihres Add-ins und den Tasten', async () => {
    app = await renderApp({ siblingCommands })
    await shortcut()

    expect(groups()).toEqual(['Linus-Kalender', 'Linus-Editor', 'Linus-Suche'])
    expect(options()).toEqual([...alphabetical(GENERAL), 'Neue Mail im Linus-Editor', 'Suche …'])
    expect(line('Suche …')?.querySelector('span')?.textContent).toBe('Linus-Suche · Ctrl+K')
    expect(line('Neue Mail im Linus-Editor')?.querySelector('span')?.textContent).toBe(
      'Linus-Editor',
    )
    expect(line('Suche …')?.title).toBe('Öffnet die Suche über Mails, Termine und Aufgaben')
  })

  it('fehlen still, wenn kein anderes Linus-Add-in antwortet', async () => {
    app = await renderApp()
    await shortcut()

    expect(options()).toEqual(alphabetical(GENERAL))
  })

  it('finden sich in der unscharfen Suche über Suchwort und Namen des Add-ins', async () => {
    app = await renderApp({ siblingCommands })
    await shortcut()

    query().value = 'voltext'
    query().dispatchEvent(new InputEvent('input', { bubbles: true }))
    await app.settled()
    expect(options()).toEqual(['Suche …'])

    query().value = 'linus-editor'
    query().dispatchEvent(new InputEvent('input', { bubbles: true }))
    await app.settled()
    expect(options()).toEqual(['Neue Mail im Linus-Editor'])
  })

  it('schickt die Wahl an das Add-in, dem der Befehl gehört, und schliesst das Befehlsmenü', async () => {
    app = await renderApp({ siblingCommands })
    await shortcut()

    await run('Suche …')

    expect(app.siblingRuns).toEqual([[SEARCH, 'search']])
    expect(app.$('.pal')).toBeNull()
    expect(app.$('.toast')).toBeNull()
  })

  it('meldet, wenn das Add-in den Befehl nicht ausführt', async () => {
    app = await renderApp({ siblingCommands, siblingRunFails: true })
    await shortcut()

    await run('Suche …')

    expect(app.text('.toast.bad .msg')).toBe('Der Befehl liess sich nicht ausführen.')
  })
})
