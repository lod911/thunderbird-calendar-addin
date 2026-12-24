import { afterEach, describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { press, release } from '../../../tests/support/pointer'
import { type AppOptions, at, type RenderedApp, renderApp } from '../../../tests/support/render-app'
import type { ItemType } from '../../core/calendar/types'
import type { MailSource } from '../../core/mail/excerpt'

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

  it('zeigt bei einem Eintrag mit blossem Verweis nur «Mail öffnen»', async () => {
    app = await renderApp({
      items: [offer({ mail: { messageId: 'offerte-17@example.com', excerpt: null } })],
    })

    await open()

    expect(app.text('.panel [data-part="mail-link"] .txt')).toBe(
      'Nur der Verweis auf die Mail ist gespeichert.',
    )
    expect(app.$$('.panel [data-part="mail-link"] button').map((b) => b.textContent)).toEqual([
      'Mail öffnen',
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
