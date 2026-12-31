import { afterEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { calendar, item } from '../../../tests/support/items'
import { press, release } from '../../../tests/support/pointer'
import { type AppOptions, at, type RenderedApp, renderApp } from '../../../tests/support/render-app'
import type { ItemType } from '../../core/calendar/types'
import type { MailSource } from '../../core/mail/excerpt'
import type { QuickAction } from '../../core/quick/quick'

let app: RenderedApp
afterEach(() => app?.unmount())

const element = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const found = app.$<T>(selector)
  if (!found) throw new Error(`Nicht gefunden: ${selector}`)
  return found
}
const field = <T extends HTMLElement = HTMLInputElement>(name: string): T =>
  element<T>(`.panel [data-f="${name}"]`)
const act = (name: string) => app.click(`.panel [data-act="${name}"]`)
const calls = (name: string) => app.source.callsOf(name)
const toast = () => app.text('.toast .msg')
async function type(name: string, value: string): Promise<void> {
  const input = field(name)
  input.focus()
  input.value = value
  input.dispatchEvent(new InputEvent('input', { bubbles: true }))
  await app.settled()
}
async function choose(name: string, value: string): Promise<void> {
  const select = field<HTMLSelectElement>(name)
  select.value = value
  select.dispatchEvent(new Event('change', { bubbles: true }))
  await app.settled()
}

const TEXT =
  'Guten Tag\n\nKönnten Sie mir bis Freitag die überarbeitete Offerte senden? Dann kann ich sie am Montag in der Geschäftsleitung vorlegen.\n\nFreundliche Grüsse\nPetra Keller'
/** Gesendet am Montag, 11. Januar 2027; «heute» ist Dienstag, der 12. */
const mail = (fields: Partial<MailSource> = {}): MailSource => ({
  messageId: 'offerte-17@example.com',
  subject: 'Offerte Umbau',
  from: 'Petra Keller <petra.keller@example.com>',
  sentMs: at(11, 16, 5),
  text: TEXT,
  attachments: ['Plan.pdf'],
  ...fields,
})
const MEETING =
  'Passt Ihnen Dienstag, 19. Januar um 10 Uhr an der Seestrasse 12? Alternativ ginge Donnerstag, 21. Januar um 14 Uhr.'
const calendars = () => [
  calendar(),
  calendar({ id: 'cloud', name: 'Wolke', type: 'caldav', color: '#1a7f37' }),
]
const fromMail = (
  itemType: ItemType = 'task',
  source: MailSource | Error = mail(),
  options: AppOptions = {},
) => renderApp({ width: 520, height: 760, fromMail: { source, type: itemType }, ...options })
const finds = () =>
  app.$$('.panel .find').map((button) => ({
    label: button.querySelector('b')?.textContent,
    reason: button.querySelector('.muted')?.textContent,
    quote: button.querySelector('q')?.innerHTML,
    isChosen: button.getAttribute('aria-pressed') === 'true',
    isWeak: button.classList.contains('weak'),
  }))

describe('Aufgabe und Termin aus der Mail (V39, V135)', () => {
  it('öffnet das Feld vorausgefüllt: Titel ist der Betreff, die Art der gedrückte Knopf', async () => {
    app = await fromMail('task')

    expect(app.text('.panel .ph .seg [aria-pressed="true"]')).toBe('Aufgabe')
    expect(field('title').value).toBe('Offerte Umbau')
    expect(document.activeElement).toBe(field('title'))
    // Im Fenster bei der Mail gibt es keine Kopfzeile und keine Bereiche
    expect(app.$('.tb')).toBeNull()
  })

  it('zeigt, was im Mailtext gefunden wurde, mit Grund und Fundstelle; der beste Fund ist gewählt', async () => {
    app = await fromMail('task')

    expect(app.text('.panel [data-part="finds"] .lb')).toBe(
      'Im Mailtext gefunden (Vorschlag, bitte prüfen)',
    )
    expect(finds()).toEqual([
      {
        label: 'Fr. 15. Januar 2027, 08:00',
        reason: '· Frist, vom Sendedatum der Mail aus gerechnet',
        quote: 'Könnten Sie mir bis <mark>Freitag</mark> die überarbeitete Offerte senden?',
        isChosen: true,
        isWeak: false,
      },
      {
        label: 'Mo. 18. Januar 2027, 08:00',
        reason: '· weiteres Datum im Text',
        quote: 'Dann kann ich sie am <mark>Montag</mark> in der Geschäftsleitung vorlegen.',
        isChosen: false,
        isWeak: true,
      },
    ])
    expect(field('start').textContent).toBe('Fr. 15. Januar 2027')
    expect(field('startTime').value).toBe('08:00')
  })

  it('übernimmt einen anderen Fund mit einem Klick', async () => {
    app = await fromMail('event', mail({ text: MEETING }))
    expect(field('start').textContent).toBe('Di. 19. Januar 2027')
    expect(field('location').value).toBe('Seestrasse 12')

    await app.click('.panel .find:nth-of-type(2)')

    expect(finds().map((find) => find.isChosen)).toEqual([false, true])
    expect(field('start').textContent).toBe('Do. 21. Januar 2027')
    expect(field('startTime').value).toBe('14:00')
    expect(field('endTime').value).toBe('15:00')
  })

  it('dämpft Funde aus Zitiertem und Vergangenem und wählt sie nicht vor', async () => {
    app = await fromMail(
      'event',
      mail({ text: 'Danke!\n\n> Wir sehen uns am 5. Januar um 8 Uhr.' }),
    )

    expect(finds()).toMatchObject([
      { label: 'Di. 5. Januar 2027, 08:00–09:00', isChosen: false, isWeak: true },
    ])
    expect(finds()[0]?.reason).toBe('· vergangen, aus zitierter Mail')
    expect(field('start').textContent).toBe('Mi. 13. Januar 2027')
  })

  it('sagt ohne Fund, dass der Standard vorgeschlagen ist', async () => {
    app = await fromMail('task', mail({ text: 'Im Anhang die Rechnung. Besten Dank.' }))

    expect(app.$$('.panel .find')).toEqual([])
    expect(app.text('.panel [data-part="finds"]')).toBe(
      'Im Mailtext wurde kein Datum gefunden. Vorgeschlagen ist der Standard: nächster Tag, 08:00.',
    )
    expect(field('start').textContent).toBe('Mi. 13. Januar 2027')
  })

  it('nennt beim Termin ohne Fund den Standard «ganztägig»', async () => {
    app = await fromMail('event', mail({ text: 'Besten Dank.' }))

    expect(app.text('.panel [data-part="finds"]')).toBe(
      'Im Mailtext wurde kein Datum gefunden. Vorgeschlagen ist der Standard: nächster Tag, ganztägig.',
    )
  })

  it('zeigt die Notiz als «Eigene Notiz» und darunter den Auszug der Mail', async () => {
    app = await fromMail('task')

    expect(app.text('.panel label[for="lk-description"]')).toBe('Eigene Notiz')
    expect(app.text('.panel .exc summary')).toBe('Auszug der Mail')
    expect(element<HTMLDetailsElement>('.panel .exc').open).toBe(true)
    expect(app.text('.panel .exc .xh')).toBe(
      'Offerte Umbau · Petra Keller · Mo. 11. Januar 2027, 16:05',
    )
    expect(element('.panel .exc .xq').textContent).toBe(TEXT)
    expect(app.text('.panel .exc [data-note="attachments"]')).toBe('Plan.pdf bleibt in der Mail')
    expect(app.$$('.panel .exc button').map((button) => button.textContent)).toEqual([
      'Mail öffnen',
      'Mail im Ordner anzeigen',
      'Auszug entfernen',
    ])
  })

  it('nennt mehrere Anhänge in der Mehrzahl und keine, wenn es keine gibt', async () => {
    app = await fromMail('task', mail({ attachments: ['Plan.pdf', 'Foto.jpg'] }))
    expect(app.text('.panel .exc [data-note="attachments"]')).toBe(
      'Plan.pdf, Foto.jpg bleiben in der Mail',
    )
    app.unmount()

    app = await fromMail('task', mail({ attachments: [] }))
    expect(app.$('.panel .exc [data-note="attachments"]')).toBeNull()
  })

  it('sagt beim Termin mit Teilnehmern, dass der Auszug an alle Eingeladenen mitgeht', async () => {
    app = await fromMail('event')
    expect(app.$('.panel .exc .badge')).toBeNull()

    await type('attendees', 'lea@example.com')

    expect(app.text('.panel .exc .badge')).toBe('geht an alle Eingeladenen mit')
  })

  it('entfernt den Auszug auf Wunsch und fügt ihn wieder ein', async () => {
    app = await fromMail('task')

    await act('excerpt-remove')

    expect(app.$('.panel .exc')).toBeNull()
    expect(app.text('.panel [data-part="mail-link"] .txt')).toBe(
      'Nur der Verweis auf die Mail wird gespeichert.',
    )

    await act('excerpt-restore')

    expect(element('.panel .exc .xq').textContent).toBe(TEXT)
  })

  it('öffnet die Mail über ihre Kennung', async () => {
    app = await fromMail('task')

    await act('mail-open')

    expect(app.mail.opened).toEqual(['offerte-17@example.com'])
    expect(app.$('.panel [data-note="mail-gone"]')).toBeNull()
  })

  it('hat rechts neben «Mail öffnen» den Knopf «Mail im Ordner anzeigen»', async () => {
    app = await fromMail('task')
    const [open, show] = ['mail-open', 'mail-show'].map((name) =>
      element(`.panel [data-act="${name}"]`),
    )
    expect(show?.textContent?.trim()).toBe('Mail im Ordner anzeigen')
    expect(open?.nextElementSibling).toBe(show)

    await act('mail-show')

    expect(app.mail.shown).toEqual(['offerte-17@example.com'])
    expect(app.mail.opened).toEqual([])
    expect(app.$('.panel [data-note="mail-gone"]')).toBeNull()
  })

  it('sagt auch dort «Mail nicht mehr vorhanden», wenn sie nirgends mehr liegt', async () => {
    app = await fromMail('task')
    app.mail.isGone = true

    await act('mail-show')

    expect(app.text('.panel [data-note="mail-gone"]')).toBe('Mail nicht mehr vorhanden')
  })

  it('sagt «Mail nicht mehr vorhanden», wenn sie nirgends mehr liegt', async () => {
    app = await fromMail('task')
    app.mail.isGone = true

    await act('mail-open')

    expect(app.text('.panel [data-note="mail-gone"]')).toBe('Mail nicht mehr vorhanden')
  })
})

describe('Speichern aus dem Fenster bei der Mail', () => {
  const excerpt = {
    from: 'Petra Keller <petra.keller@example.com>',
    sentMs: at(11, 16, 5),
    subject: 'Offerte Umbau',
    text: TEXT,
    attachments: ['Plan.pdf'],
  }

  it('speichert in einen lokalen Kalender den ganzen Auszug, ohne zu fragen', async () => {
    app = await fromMail('task', mail(), { calendars: calendars() })

    await act('save')

    expect(calls('addItem')).toEqual([
      [
        {
          calendarId: 'work',
          type: 'task',
          title: 'Offerte Umbau',
          startMs: at(15, 8),
          endMs: at(15, 8, 30),
          isAllDay: false,
          reminders: [{ minutesBefore: 30 }],
          descriptionText: '',
          mail: { messageId: 'offerte-17@example.com', excerpt },
        },
        {},
      ],
    ])
    expect(app.$('.dlg')).toBeNull()
  })

  it('meldet danach mit «Rückgängig» und «Im Kalender zeigen»; das Fenster bleibt für die Meldung', async () => {
    app = await fromMail('task')

    await act('save')

    expect(app.$('.panel')).toBeNull()
    expect(toast()).toBe('Aufgabe gespeichert in «Arbeit»: Fr. 15. Januar, 08:00')
    expect(app.$$('.toast button').map((button) => button.textContent)).toEqual([
      'Rückgängig',
      'Im Kalender zeigen',
    ])
    expect(app.win.closed).toBe(0)
  })

  it('zeigt den Eintrag auf Wunsch im Kalender', async () => {
    app = await fromMail('task')
    await act('save')

    await app.click('.toast [data-act="more"]')

    expect(app.win.shown).toMatchObject([
      { id: 'neu-1', title: 'Offerte Umbau', startMs: at(15, 8) },
    ])
  })

  it('schliesst das Fenster nach «Rückgängig»', async () => {
    app = await fromMail('task')
    await act('save')

    await app.click('.toast [data-act="undo"]')

    expect(calls('deleteItem')).toHaveLength(1)
    expect(app.win.closed).toBe(1)
  })

  it('nimmt den Fehler weg, sobald das Speichern gelingt; danach schliesst das Fenster wie immer', async () => {
    app = await fromMail('task')
    app.source.failNextWrite('Server nicht erreichbar')
    await act('save')
    expect(toast()).toContain('Server nicht erreichbar')
    expect(app.$('.panel')).not.toBeNull()

    await act('save')

    expect(app.$$('.toast .msg').map((message) => message.textContent)).toEqual([
      'Aufgabe gespeichert in «Arbeit»: Fr. 15. Januar, 08:00',
    ])
    await app.click('.toast [data-act="undo"]')
    expect(app.win.closed).toBe(1)
  })

  it('schliesst das Fenster mit «Abbrechen» und mit Escape, ohne zu speichern', async () => {
    app = await fromMail('task')
    await act('cancel')
    expect(app.win.closed).toBe(1)
    app.unmount()

    app = await fromMail('event')
    field('title').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await app.settled()

    expect(app.win.closed).toBe(1)
    expect(calls('addItem')).toEqual([])
  })

  it('fragt beim ersten Eintrag in einen Kalender auf einem Server, was von der Mail gespeichert wird (V72)', async () => {
    app = await fromMail('task', mail(), { calendars: calendars() })
    await choose('calendar', 'cloud')

    await act('save')

    expect(app.text('.dlg h2')).toBe('Mailtext in «Wolke» speichern?')
    expect(app.text('.dlg p')).toBe(
      'Dieser Kalender liegt auf einem Server. Was soll von der Mail am Eintrag stehen?',
    )
    expect(app.$$('.dlg .opts label').map((label) => label.textContent)).toEqual([
      'Ganzer Text',
      'Nur Absender, Datum und Betreff',
      'Nur der Verweis auf die Mail',
    ])
    expect(app.$$('.dlg .acts button').map((button) => button.textContent)).toEqual([
      'Abbrechen',
      'Merken',
    ])
    expect(document.activeElement?.textContent).toBe('Merken')
    expect(calls('addItem')).toEqual([])
  })

  it('speichert nach «Abbrechen» in der Nachfrage nichts und lässt das Feld offen', async () => {
    app = await fromMail('task', mail(), { calendars: calendars() })
    await choose('calendar', 'cloud')
    await act('save')

    await app.click('.dlg [data-answer="cancel"]')

    expect(calls('addItem')).toEqual([])
    expect(app.settings().excerptLevels).toEqual({})
    expect(field('title').value).toBe('Offerte Umbau')
    expect(app.win.closed).toBe(0)
  })

  it('merkt sich die Stufe für den Kalender und speichert danach', async () => {
    app = await fromMail('task', mail(), { calendars: calendars() })
    await choose('calendar', 'cloud')
    await act('save')

    await app.click('.dlg input[value="headers"]')
    await app.click('.dlg [data-answer="remember"]')

    expect(app.settings().excerptLevels).toEqual({ cloud: 'headers' })
    expect(calls('addItem')[0]?.[0]).toMatchObject({
      calendarId: 'cloud',
      mail: {
        messageId: 'offerte-17@example.com',
        excerpt: { ...excerpt, text: '', attachments: [] },
      },
    })
    expect(toast()).toBe('Aufgabe gespeichert in «Wolke»: Fr. 15. Januar, 08:00')
  })

  it('fragt nicht mehr, wenn die Stufe gemerkt ist, und zeigt schon im Feld, was gespeichert wird', async () => {
    app = await fromMail('task', mail(), {
      calendars: calendars(),
      settings: { excerptLevels: { cloud: 'link' } },
    })
    await choose('calendar', 'cloud')

    expect(app.$('.panel .exc')).toBeNull()
    expect(app.text('.panel [data-part="mail-link"] .txt')).toBe(
      'Nur der Verweis auf die Mail wird gespeichert.',
    )
    // Die Einstellung des Kalenders gilt: Hier lässt sich der Auszug nicht wieder einfügen
    expect(app.$('.panel [data-act="excerpt-restore"]')).toBeNull()

    await act('save')

    expect(app.$('.dlg')).toBeNull()
    expect(calls('addItem')[0]?.[0]).toMatchObject({
      mail: { messageId: 'offerte-17@example.com', excerpt: null },
    })
  })

  it('sagt in der Stufe «nur Kopfdaten», dass der Text nicht gespeichert wird', async () => {
    app = await fromMail('task', mail(), {
      calendars: calendars(),
      settings: { excerptLevels: { cloud: 'headers' } },
    })

    await choose('calendar', 'cloud')

    expect(app.$('.panel .exc .xq')).toBeNull()
    expect(app.text('.panel .exc [data-note="headers-only"]')).toBe(
      'Der Text der Mail wird in diesem Kalender nicht gespeichert.',
    )
  })

  it('fragt nicht, wenn der User den Auszug selbst entfernt hat', async () => {
    app = await fromMail('task', mail(), { calendars: calendars() })
    await choose('calendar', 'cloud')
    await act('excerpt-remove')

    await act('save')

    expect(app.$('.dlg')).toBeNull()
    expect(calls('addItem')[0]?.[0]).toMatchObject({
      mail: { messageId: 'offerte-17@example.com', excerpt: null },
    })
  })
})

describe('Das Fenster bei der Mail', () => {
  it('wächst für das Overlay «Wann?» und schrumpft danach wieder (V135)', async () => {
    app = await fromMail('task')
    expect(app.win.wide).toEqual([])

    await app.click('.panel [data-f="start"]')
    expect(app.$('.pick')).not.toBeNull()
    expect(app.win.wide).toEqual([true])

    element('.pick').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await app.settled()

    expect(app.win.wide).toEqual([true, false])
    expect(field('title').value).toBe('Offerte Umbau')
  })

  it('sagt, wenn sich die Mail nicht lesen liess, und lässt sich schliessen', async () => {
    app = await fromMail('task', new Error('Nachricht nicht gefunden'))

    expect(app.$('.panel')).toBeNull()
    expect(app.text('.mailwin .emp')).toBe(
      'Die Mail liess sich nicht lesen. (Nachricht nicht gefunden)',
    )

    await app.click('.mailwin [data-act="close"]')

    expect(app.win.closed).toBe(1)
  })

  it('meldet, dass die Mail gesendet ist, «wartet auf …» aber nicht gespeichert (V173)', async () => {
    app = await renderApp({
      width: 620,
      height: 150,
      notice: { kind: 'assignNotSaved', reason: 'Der Kalender ist schreibgeschützt.' },
    })

    expect(app.text('.mailwin .emp')).toBe(
      'Die Mail ist gesendet, aber «wartet auf …» liess sich nicht speichern. (Der Kalender ist schreibgeschützt.)',
    )

    await app.click('.mailwin [data-act="close"]')

    expect(app.win.closed).toBe(1)
  })

  it('lässt die Klammer weg, wenn kein Grund bekannt ist', async () => {
    app = await renderApp({
      width: 620,
      height: 150,
      notice: { kind: 'assignNotSaved', reason: '' },
    })

    expect(app.text('.mailwin .emp')).toBe(
      'Die Mail ist gesendet, aber «wartet auf …» liess sich nicht speichern.',
    )
  })
})

describe('Schnellaktion im Fenster bei der Mail (V163, V164)', () => {
  const friday: QuickAction = { type: 'task', rule: 'friday', minute: 8 * 60, calendarId: null }
  /** Die Regeln für schmale und niedrige Fenster richten sich nach dem Fenster des Browsers */
  async function inViewport(width: number, height: number, run: () => Promise<void>) {
    const before = { width: window.innerWidth, height: window.innerHeight }
    await page.viewport(width, height)
    try {
      await run()
    } finally {
      await page.viewport(before.width, before.height)
    }
  }
  const quick = (action: QuickAction = friday, options: AppOptions = {}) =>
    renderApp({
      width: 480,
      height: 150,
      fromMail: { source: mail(), type: action.type, quick: action },
      ...options,
    })

  it('legt die Aufgabe ohne Feld und ohne Frage an', async () => {
    app = await quick()

    expect(app.$('.panel')).toBeNull()
    expect(app.$('.dlg')).toBeNull()
    expect(calls('addItem')).toHaveLength(1)
    expect(calls('addItem')[0]?.[0]).toMatchObject({
      calendarId: 'work',
      type: 'task',
      title: 'Offerte Umbau',
      startMs: at(15, 8),
      endMs: at(15, 8, 30),
      isAllDay: false,
      reminders: [{ minutesBefore: 30 }],
      mail: { messageId: 'offerte-17@example.com', excerpt: { text: TEXT } },
    })
  })

  it('meldet «Aufgabe erstellt» mit «Rückgängig» und «Bearbeiten»; das Fenster bleibt dafür', async () => {
    app = await quick()

    expect(toast()).toBe('Aufgabe erstellt: Fr. 15. Januar, 08:00')
    expect(app.$$('.toast button').map((button) => button.textContent)).toEqual([
      'Rückgängig',
      'Bearbeiten',
    ])
    expect(app.win.closed).toBe(0)
    expect(app.win.remembered).toEqual([])
  })

  it('zeigt die Meldung in der Mitte des niedrigen Fensters, über dessen Breite', async () => {
    await inViewport(620, 150, async () => {
      app = await quick(friday, { width: 620 })

      const box = element('.toast').getBoundingClientRect()
      const message = element('.toast .msg').getBoundingClientRect()
      // Satz und Knöpfe stehen auf einer Zeile
      expect(message.height).toBeLessThan(24)
      expect(box.height).toBeLessThan(44)
      expect(Math.abs(box.left + box.right - 620)).toBeLessThan(2)
      expect(Math.abs(box.top + box.bottom - 150)).toBeLessThan(2)
    })
  })

  it('legt aus «Zuletzt verwendet» einen Termin im gemerkten Kalender an', async () => {
    app = await quick(
      { type: 'event', rule: 'days2', minute: 10 * 60, calendarId: 'cloud' },
      { calendars: calendars(), settings: { excerptLevels: { cloud: 'link' } } },
    )

    expect(calls('addItem')[0]?.[0]).toMatchObject({
      calendarId: 'cloud',
      type: 'event',
      startMs: at(14, 10),
      endMs: at(14, 11),
      mail: { messageId: 'offerte-17@example.com', excerpt: null },
    })
    expect(toast()).toBe('Termin erstellt: Do. 14. Januar, 10:00–11:00')
  })

  it('lässt auf einem Server mit offener Frage den Mailtext weg und sagt es', async () => {
    app = await quick(friday, {
      calendars: calendars(),
      settings: { defaultCalendarId: 'cloud' },
    })

    expect(app.$('.dlg')).toBeNull()
    expect(calls('addItem')[0]?.[0]).toMatchObject({
      calendarId: 'cloud',
      mail: { excerpt: { subject: 'Offerte Umbau', text: '', attachments: [] } },
    })
    expect(toast()).toBe('Aufgabe erstellt: Fr. 15. Januar, 08:00 · ohne Mailtext')
    // Die Frage bleibt offen: Sie kommt beim nächsten Eintrag über das Feld
    expect(app.settings().excerptLevels).toEqual({})
  })

  it('nimmt die Aufgabe mit «Rückgängig» zurück und schliesst das Fenster', async () => {
    app = await quick()

    await app.click('.toast [data-act="undo"]')

    expect(calls('deleteItem')).toHaveLength(1)
    expect(app.win.closed).toBe(1)
  })

  it('zeigt mit «Bearbeiten» im selben Fenster das Feld zu diesem Eintrag', async () => {
    app = await quick()

    await app.click('.toast [data-act="more"]')

    expect(app.win.grown).toBe(1)
    expect(field('title').value).toBe('Offerte Umbau')
    // Ein bestehender Eintrag: Er lässt sich löschen
    expect(app.$('.panel [data-act="delete"]')).not.toBeNull()
    expect(app.win.closed).toBe(0)

    await act('cancel')

    expect(app.win.closed).toBe(1)
    expect(calls('addItem')).toHaveLength(1)
  })

  it('füllt mit dem Feld das schmale Fenster in der ganzen Breite', async () => {
    await inViewport(480, 760, async () => {
      app = await quick()

      await app.click('.toast [data-act="more"]')

      const box = element('.panel').getBoundingClientRect()
      expect([box.left, box.width]).toEqual([0, 480])
      // Nicht nur so breit wie sein Inhalt: Im schmalen Kalender-Tab schwebt das Feld, hier nie
      expect(getComputedStyle(element('.panel')).position).toBe('static')
    })
  })

  it('sagt, wenn es keinen Kalender für Aufgaben gibt, und legt nichts an', async () => {
    app = await quick(friday, { calendars: [calendar({ supportsTasks: false })] })

    expect(calls('addItem')).toEqual([])
    expect(app.text('.mailwin .emp')).toBe(
      'Es gibt keinen Kalender, in den sich der Eintrag schreiben lässt.',
    )

    await app.click('.mailwin [data-act="close"]')

    expect(app.win.closed).toBe(1)
  })
})

describe('«Zuletzt verwendet» merken (V165)', () => {
  it('merkt, was aus einer Mail über das Feld gespeichert wurde', async () => {
    // «bis Freitag» im Mailtext: Freitag, 15. Januar
    app = await fromMail('task')

    await act('save')

    expect(app.win.remembered).toEqual([
      { type: 'task', rule: 'friday', minute: 8 * 60, calendarId: 'work' },
    ])
  })

  it('merkt nichts, wenn der Tag zu keiner Regel passt', async () => {
    app = await fromMail('event', mail({ text: 'Treffen am 3. März 2027 um 10 Uhr.' }))

    await act('save')

    expect(calls('addItem')).toHaveLength(1)
    expect(app.win.remembered).toEqual([])
  })
})

describe('Ein Eintrag mit Mail im Kalender-Tab', () => {
  const link = {
    messageId: 'offerte-17@example.com',
    excerpt: {
      from: 'Petra Keller <petra.keller@example.com>',
      sentMs: at(11, 16, 5),
      subject: 'Offerte Umbau',
      text: 'Bitte bis Freitag.',
      attachments: [],
    },
  }
  const offer = (fields = {}) =>
    item({
      id: 'offerte',
      type: 'task',
      title: 'Offerte Umbau',
      startMs: at(12, 8),
      endMs: at(12, 8, 30),
      descriptionText: 'Preise prüfen',
      mail: link,
      ...fields,
    })
  const open = async () => {
    release(press(element('[data-item="offerte"]')))
    await app.settled()
  }

  it('zeigt beim Bearbeiten die Notiz und den Auszug, ohne Funde', async () => {
    app = await renderApp({ items: [offer()] })

    await open()

    expect(app.$('.panel [data-part="finds"]')).toBeNull()
    expect(app.text('.panel label[for="lk-description"]')).toBe('Eigene Notiz')
    expect(element('.panel .exc .xq').textContent).toBe('Bitte bis Freitag.')
  })

  it('speichert das Entfernen des Auszugs zusammen mit der Notiz', async () => {
    app = await renderApp({ items: [offer()] })
    await open()

    await act('excerpt-remove')
    await act('save')

    expect(calls('modifyItem')[0]?.[1]).toEqual({
      descriptionText: 'Preise prüfen',
      mail: { messageId: 'offerte-17@example.com', excerpt: null },
    })
  })

  it('zeigt bei einem Eintrag mit blossem Verweis nur die zwei Knöpfe zur Mail', async () => {
    app = await renderApp({
      items: [offer({ mail: { messageId: 'offerte-17@example.com', excerpt: null } })],
    })

    await open()

    expect(app.text('.panel [data-part="mail-link"] .txt')).toBe(
      'Nur der Verweis auf die Mail ist gespeichert.',
    )
    expect(app.$$('.panel [data-part="mail-link"] button').map((b) => b.textContent)).toEqual([
      'Mail öffnen',
      'Mail im Ordner anzeigen',
    ])
  })

  it('zeigt einen Eintrag, den das Fenster bei der Mail meldet: seine Woche, gewählt', async () => {
    const later = offer({ startMs: at(27, 8), endMs: at(27, 8, 30) })
    app = await renderApp({ items: [later] })
    expect(app.$('[data-item="offerte"]')).toBeNull()

    await app.show(later)

    expect(app.text('.tb .ttl')).toBe('25. – 31. Januar 2027 · KW 4')
    expect(element('[data-item="offerte"]').classList.contains('sel')).toBe(true)
  })
})
