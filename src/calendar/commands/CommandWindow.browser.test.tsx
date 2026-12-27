// Das Befehlsmenü im kleinen Fenster bei der Mail, und Befehle, die von dort im Kalender-Tab
// ankommen (V166 bis V168).
import { afterEach, describe, expect, it } from 'vitest'
import { calendar } from '../../../tests/support/items'
import { alphabetical } from '../../../tests/support/order'
import { type AppOptions, at, type RenderedApp, renderApp } from '../../../tests/support/render-app'
import type { MailSource } from '../../core/mail/excerpt'
import type { RecentQuick } from '../../core/quick/quick'

let app: RenderedApp
afterEach(() => app?.unmount())

const element = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const found = app.$<T>(selector)
  if (!found) throw new Error(`Nicht gefunden: ${selector}`)
  return found
}
const groups = () => app.$$('.pal .list .grp').map((line) => line.textContent)
const options = () => app.$$('.pal [role="option"]').map((line) => line.firstChild?.textContent)
const calls = (name: string) => app.source.callsOf(name)
async function key(name: string): Promise<void> {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })
  ;(document.activeElement ?? document.body).dispatchEvent(event)
  await app.settled()
}
async function run(label: string): Promise<void> {
  const line = app.$$('.pal [role="option"]').find((l) => l.firstChild?.textContent === label)
  if (!line) throw new Error(`Kein Befehl «${label}»`)
  line.click()
  await app.settled()
}

/** Die Art im Kopf des Feldes: der gedrückte Knopf */
const PRESSED_TYPE = '.panel .ph .seg [aria-pressed="true"]'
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
const MAIL = ['Antworten', 'Allen antworten', 'Weiterleiten', 'Spam', 'Löschen']
/** «Heute» ist Dienstag, der 12. Januar 2027 */
const mail = (fields: Partial<MailSource> = {}): MailSource => ({
  messageId: 'offerte-17@example.com',
  subject: 'Offerte Umbau',
  from: 'Petra Keller <petra.keller@example.com>',
  sentMs: at(11, 16, 5),
  text: 'Guten Tag\n\nKönnten Sie mir die Offerte senden?\n\nPetra Keller',
  attachments: [],
  ...fields,
})
const inWindow = (
  source: MailSource | Error | null = mail(),
  recents: RecentQuick[] = [],
  more: AppOptions = {},
) => renderApp({ width: 580, height: 440, commandsFor: { source, recents }, ...more })

describe('Befehlsmenü im kleinen Fenster bei der Mail (V166, V167)', () => {
  it('nennt die Mail und bietet Schnellaktionen, die Wege mit Feld und die allgemeinen Befehle', async () => {
    app = await inWindow()

    expect(app.text('.pal .cx')).toBe('Mail: Offerte Umbau')
    expect(groups()).toEqual(['Zur Mail', 'Linus-Kalender'])
    expect(options()).toEqual([
      ...alphabetical([
        'Aufgabe: nächster Tag, 08:00',
        'Aufgabe: Freitag, 08:00',
        'Aufgabe: nächste Woche, 08:00',
        'Aufgabe aus dieser Mail …',
        'Termin aus dieser Mail …',
        ...MAIL,
      ]),
      ...alphabetical(GENERAL),
    ])
    expect(document.activeElement).toBe(element('.pal input.q'))
    expect(app.$('.tb')).toBeNull()
  })

  it('zeigt die zuletzt verwendeten Schnellaktionen in der Gruppe «Zur Mail», alphabetisch', async () => {
    const recent: RecentQuick = { type: 'event', rule: 'days2', minute: 600, calendarId: 'home' }
    app = await inWindow(mail(), [recent], {
      calendars: [calendar(), calendar({ id: 'home', name: 'Privat' })],
    })

    const forMail = options().slice(0, -GENERAL.length)
    expect(forMail).toContain('Termin: in 2 Tagen, 10:00 · Privat')
    expect(forMail).toEqual(alphabetical(forMail))
    expect(groups()).toEqual(['Zur Mail', 'Linus-Kalender'])
  })

  it('sagt ohne Mail «Nichts gewählt» und bietet nur die allgemeinen Befehle', async () => {
    app = await inWindow(null)

    expect(app.text('.pal .cx')).toBe('Nichts gewählt')
    expect(options()).toEqual(alphabetical(GENERAL))
  })

  it('füllt das Fenster: kein Schleier, kein Rahmen, die Liste reicht bis unten', async () => {
    app = await inWindow()

    const pal = element('.pal').getBoundingClientRect()
    const main = element('main').getBoundingClientRect()
    expect(Math.round(pal.width)).toBe(Math.round(main.width))
    expect(Math.round(pal.height)).toBe(Math.round(main.height))
    expect(getComputedStyle(element('.scrim')).backgroundColor).toBe('rgba(0, 0, 0, 0)')
  })

  it('lässt sich im eigenen Fenster nicht verschieben: Dort bewegt man das Fenster (K9.7)', async () => {
    app = await inWindow()
    const before = element('.pal').getBoundingClientRect()
    const grip = element('.pal .cx')
    const init = { bubbles: true, cancelable: true, button: 0, pointerId: 1 }

    grip.dispatchEvent(new PointerEvent('pointerdown', { ...init, clientX: 20, clientY: 60 }))
    window.dispatchEvent(new PointerEvent('pointermove', { ...init, clientX: 80, clientY: 120 }))
    window.dispatchEvent(new PointerEvent('pointerup', { ...init, clientX: 80, clientY: 120 }))

    expect(element('.pal').getBoundingClientRect().left).toBe(before.left)
    expect(element('.pal').getBoundingClientRect().top).toBe(before.top)
    expect(getComputedStyle(grip).cursor).not.toBe('move')
  })

  it('schliesst das Fenster mit Escape', async () => {
    app = await inWindow()

    await key('Escape')

    expect(app.win.closed).toBe(1)
  })

  it('meldet eine Mail, die sich nicht lesen liess', async () => {
    app = await inWindow(new Error('kein Zugriff'))

    expect(app.$('.pal')).toBeNull()
    expect(app.text('.mailwin')).toContain('kein Zugriff')
  })
})

describe('Befehle im kleinen Fenster ausführen (V168)', () => {
  it('legt mit einer Schnellaktion sofort an und meldet es wie das Rechtsklick-Menü', async () => {
    app = await inWindow()

    await run('Aufgabe: Freitag, 08:00')

    expect(app.$('.pal')).toBeNull()
    expect(calls('addItem')).toHaveLength(1)
    expect(calls('addItem')[0]?.[0]).toMatchObject({
      type: 'task',
      title: 'Offerte Umbau',
      startMs: at(15, 8),
      mail: { messageId: 'offerte-17@example.com' },
    })
    expect(app.text('.toast .msg')).toBe('Aufgabe erstellt: Fr. 15. Januar, 08:00')
    expect(app.$$('.toast button').map((button) => button.textContent)).toEqual([
      'Rückgängig',
      'Bearbeiten',
    ])
    expect(app.win.shrunk).toBe(1)
    expect(app.win.closed).toBe(0)
  })

  it('öffnet für «Aufgabe aus dieser Mail …» das Feld, vorausgefüllt, im hohen Fenster', async () => {
    app = await inWindow()

    await run('Aufgabe aus dieser Mail …')

    expect(app.$('.pal')).toBeNull()
    expect(element<HTMLInputElement>('.panel [data-f="title"]').value).toBe('Offerte Umbau')
    expect(app.text(PRESSED_TYPE)).toBe('Aufgabe')
    expect(app.win.grown).toBe(1)
    expect(app.win.closed).toBe(0)
  })

  it('öffnet für «Termin aus dieser Mail …» das Feld für einen Termin', async () => {
    app = await inWindow()

    await run('Termin aus dieser Mail …')

    expect(app.text(PRESSED_TYPE)).toBe('Termin')
  })

  it('schliesst nach «Abbrechen» im Feld', async () => {
    app = await inWindow()
    await run('Aufgabe aus dieser Mail …')

    await app.click('.panel [data-act="cancel"]')

    expect(app.win.closed).toBe(1)
  })

  it('«Linus-Aufgaben öffnen» holt den Tab «Linus-Aufgaben» nach vorn und schliesst (K12.10)', async () => {
    app = await inWindow()

    await run('Linus-Aufgaben öffnen')

    expect(app.tabsOpened).toEqual(['tasks'])
    expect(app.win.commands).toEqual([])
    expect(app.win.closed).toBe(1)
  })

  describe('Befehle der anderen Linus-Add-ins (K12.14)', () => {
    const SEARCH = 'search-addin@lod911'
    const siblingCommands = {
      [SEARCH]: { name: 'Linus-Suche', commands: [{ id: 'quick', title: 'Direkt suchen …' }] },
    }

    it('stehen auch im Fenster bei der Mail, als Gruppe nach den eigenen', async () => {
      app = await inWindow(mail(), [], { siblingCommands })
      await app.settled()

      expect(groups()).toEqual(['Zur Mail', 'Linus-Kalender', 'Linus-Suche'])
      expect(options().at(-1)).toBe('Direkt suchen …')
    })

    it('gehen an ihr Add-in; das Fenster schliesst, sobald es den Befehl ausgeführt hat', async () => {
      app = await inWindow(null, [], { siblingCommands })
      await app.settled()

      await run('Direkt suchen …')

      expect(app.siblingRuns).toEqual([[SEARCH, 'quick']])
      expect(app.win.commands).toEqual([])
      expect(app.win.closed).toBe(1)
    })

    it('bleibt mit einer Meldung stehen, wenn das Add-in den Befehl nicht ausführt', async () => {
      app = await inWindow(null, [], { siblingCommands, siblingRunFails: true })
      await app.settled()

      await run('Direkt suchen …')

      expect(app.win.closed).toBe(0)
      expect(document.body.textContent).toContain('Der Befehl liess sich nicht ausführen.')
    })
  })

  it.each([
    ['Neuer Termin …', { kind: 'new', type: 'event' }],
    ['Neue Aufgabe …', { kind: 'new', type: 'task' }],
    ['Gehe zu: Zeit finden', { kind: 'area', area: 'findTime' }],
    ['Gehe zu: Heute', { kind: 'area', area: 'today' }],
    ['Einstellungen …', { kind: 'settings' }],
  ])('gibt «%s» an den Kalender-Tab weiter und schliesst', async (label, expected) => {
    app = await inWindow()

    await run(label)

    expect(app.win.commands).toEqual([expected])
    expect(app.win.closed).toBe(1)
    expect(calls('addItem')).toHaveLength(0)
  })
})

describe('Thunderbirds eigene Befehle an der Mail (K8.6)', () => {
  it.each([
    ['Antworten', 'reply'],
    ['Allen antworten', 'replyAll'],
    ['Weiterleiten', 'forward'],
    ['Spam', 'junk'],
    ['Löschen', 'delete'],
  ])('«%s» läuft an der Mail, und das Fenster schliesst', async (label, action) => {
    app = await inWindow()

    await run(label)

    expect(app.win.mailActions).toEqual([action])
    expect(app.win.closed).toBe(1)
    expect(app.win.commands).toEqual([])
  })

  it('sagt es, wenn die Mail in Thunderbird nicht mehr gewählt ist, und bleibt offen', async () => {
    app = await inWindow()
    app.win.mailActionDone = false

    await run('Löschen')

    expect(app.text('.failed .emp')).toBe(
      'Das liess sich an dieser Mail nicht ausführen. Ist sie in Thunderbird noch gewählt?',
    )
    expect(app.win.closed).toBe(0)
  })

  it('ohne Mail gibt es diese Befehle nicht', async () => {
    app = await inWindow(null)

    expect(options()).toEqual(alphabetical(GENERAL))
  })

  it('«Mit Server synchronisieren» geht an den Kalender-Tab', async () => {
    app = await inWindow()

    await run('Mit Server synchronisieren')

    expect(app.win.commands).toEqual([{ kind: 'sync' }])
    expect(app.win.closed).toBe(1)
  })
})

describe('Befehl kommt im Kalender-Tab an (V166, V168)', () => {
  it('öffnet das Befehlsmenü, wenn das Kürzel ausserhalb der Seite gedrückt wurde', async () => {
    app = await renderApp()

    await app.command({ kind: 'open' })

    expect(app.$$('.pal')).toHaveLength(1)
  })

  it('öffnet für «Neue Aufgabe …» das Feld', async () => {
    app = await renderApp()

    await app.command({ kind: 'new', type: 'task' })

    expect(app.text(PRESSED_TYPE)).toBe('Aufgabe')
    expect(app.$('.pal')).toBeNull()
  })

  it('wechselt für «Gehe zu: Heute» den Bereich', async () => {
    app = await renderApp()

    await app.command({ kind: 'area', area: 'today' })

    expect(element('main').dataset.area).toBe('today')
  })

  it('öffnet die Einstellungen', async () => {
    app = await renderApp()

    await app.command({ kind: 'settings' })

    expect(app.$('.setd')).not.toBeNull()
  })

  it('synchronisiert mit dem Server und meldet, dass es läuft', async () => {
    app = await renderApp({ refreshed: 2 })

    await app.command({ kind: 'sync' })

    expect(app.setUps).toEqual([{ id: 'refresh' }])
    expect(app.text('.toast .msg')).toBe('Die Synchronisation läuft.')
  })

  it('führt den Befehl einmal aus, nicht bei jedem Wechsel des Bereichs erneut', async () => {
    app = await renderApp()
    await app.command({ kind: 'new', type: 'task' })
    await app.click('.panel [data-act="cancel"]')

    await app.click('.tb [data-area="today"]')
    await app.click('.tb [data-area="plan"]')

    expect(app.$('.panel')).toBeNull()
  })
})
