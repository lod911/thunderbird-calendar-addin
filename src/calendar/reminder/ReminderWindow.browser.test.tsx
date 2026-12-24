// K4.3: das Fenster der Erinnerungen (V40, V77, V139) mit den Verschiebe-Knöpfen (V126).
import { afterEach, describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { type AppOptions, at, type RenderedApp, renderApp } from '../../../tests/support/render-app'
import type { Item } from '../../core/calendar/types'

let app: RenderedApp
afterEach(() => app?.unmount())

const chore = (fields: Partial<Item> = {}) =>
  item({
    id: 'belege',
    type: 'task',
    title: 'Belege einreichen',
    startMs: at(12, 10),
    endMs: at(12, 10, 30),
    descriptionText: 'Ordner «Spesen», bis Ende Monat',
    ...fields,
  })
const meeting = (fields: Partial<Item> = {}) =>
  item({ id: 'sitzung', title: 'Sitzung', startMs: at(12, 10), endMs: at(12, 11), ...fields })
const withMail = (fields: Partial<Item> = {}) =>
  chore({
    id: 'offerte',
    title: 'Offerte Umbau',
    descriptionText: '',
    mail: {
      messageId: 'offerte-17@example.com',
      excerpt: {
        from: 'Petra Keller <petra.keller@example.com>',
        sentMs: at(11, 16, 5),
        subject: 'Offerte Umbau',
        text: 'Könnten Sie mir bis Freitag die Offerte senden?',
        attachments: [],
      },
    },
    ...fields,
  })
const remind = (reminders: Item[], options: AppOptions = {}) =>
  renderApp({
    width: 380,
    height: 600,
    // Der Kalender hält seine eigenen Stände, wie in Thunderbird
    items: reminders.map((reminder) => ({ ...reminder })),
    reminders,
    ...options,
  })
const cards = () => app.$$('.rem')
const buttons = (card = 0) =>
  [...(cards()[card]?.querySelectorAll('.acts button') ?? [])].map((button) =>
    button.textContent?.trim(),
  )
const act = (name: string, card = 0) => {
  const button = cards()[card]?.querySelector<HTMLElement>(`[data-act="${name}"]`)
  if (!button) throw new Error(`Knopf fehlt: ${name}`)
  button.click()
  return app.settled()
}

describe('Fenster der Erinnerungen (V40, V77)', () => {
  it('zeigt Kopf, Titel, Zeit und Notiz einer Aufgabe und ihre Knöpfe', async () => {
    app = await remind([chore()])

    expect(app.text('.rem .rh')).toBe('Erinnerung · Aufgabe')
    expect(app.text('.rem .rt')).toBe('Belege einreichen')
    expect(app.text('.rem .tm')).toBe('Di. 12. Januar, 10:00')
    expect(app.text('.rem .rn')).toBe('Ordner «Spesen», bis Ende Monat')
    expect(buttons()).toEqual([
      'Erledigt',
      'Nächster Tag, 08:00',
      'In 3 Tagen, 08:00',
      'Nächste Woche, 08:00',
      'Öffnen',
    ])
    // Im Fenster gibt es weder Kopfzeile noch seitliches Feld
    expect(app.$('.tb')).toBeNull()
    expect(app.$('.panel')).toBeNull()
  })

  it('zeigt einen Termin ohne «Erledigt», mit Beginn und Ende', async () => {
    app = await remind([meeting()])

    expect(app.text('.rem .rh')).toBe('Erinnerung · Termin')
    expect(app.text('.rem .tm')).toBe('Di. 12. Januar, 10:00–11:00')
    expect(buttons()).toEqual([
      'Nächster Tag, 08:00',
      'In 3 Tagen, 08:00',
      'Nächste Woche, 08:00',
      'Öffnen',
    ])
    expect(app.$('.rem .rn')).toBeNull()
  })

  it('zeigt mehrere fällige Erinnerungen untereinander, die neueste zuoberst', async () => {
    app = await remind([meeting(), chore()])

    expect(app.$$('.rem .rt').map((title) => title.textContent)).toEqual([
      'Sitzung',
      'Belege einreichen',
    ])

    await app.reminders.arrive(withMail())

    expect(app.$$('.rem .rt').map((title) => title.textContent)).toEqual([
      'Offerte Umbau',
      'Sitzung',
      'Belege einreichen',
    ])
  })

  it('zeigt die Mail des Eintrags und öffnet sie', async () => {
    app = await remind([withMail()])

    expect(app.text('.rem [data-part="mail"] .xh')).toBe(
      'Offerte Umbau · Petra Keller · Mo. 11. Januar 2027, 16:05',
    )
    expect(app.text('.rem [data-part="mail"] .xq')).toBe(
      'Könnten Sie mir bis Freitag die Offerte senden?',
    )

    await act('mail-open')

    expect(app.mail.opened).toEqual(['offerte-17@example.com'])
    expect(app.$('.rem [data-note="mail-gone"]')).toBeNull()
  })

  it('sagt «Mail nicht mehr vorhanden», wenn sie nirgends mehr liegt', async () => {
    app = await remind([withMail()])
    app.mail.isGone = true

    await act('mail-open')

    expect(app.text('.rem [data-note="mail-gone"]')).toBe('Mail nicht mehr vorhanden')
  })

  it('bietet bei nur einem Verweis ohne Auszug den Knopf «Mail öffnen»', async () => {
    app = await remind([withMail({ mail: { messageId: 'a@example.com', excerpt: null } })])

    expect(app.$('.rem [data-part="mail"] .xh')).toBeNull()
    expect(app.text('.rem [data-act="mail-open"]')).toBe('Mail öffnen')
  })
})

describe('Knöpfe der Erinnerung', () => {
  it('das Kreuz verwirft die Erinnerung; die anderen bleiben stehen', async () => {
    app = await remind([meeting(), chore()])

    await act('dismiss')

    expect(app.reminders.dismissed.map((entry) => entry.id)).toEqual(['sitzung'])
    expect(app.$$('.rem .rt').map((title) => title.textContent)).toEqual(['Belege einreichen'])
    expect(app.source.callsOf('modifyItem')).toEqual([])
    expect(app.reminders.closed).toBe(0)
  })

  it('schliesst das Fenster mit der letzten Erinnerung', async () => {
    app = await remind([meeting()])

    await act('dismiss')

    expect(app.reminders.closed).toBe(1)
  })

  it('«Erledigt» hakt die Aufgabe ab und nimmt die Erinnerung weg', async () => {
    app = await remind([chore()])

    await act('done')

    expect(app.source.items.find((entry) => entry.id === 'belege')?.isCompleted).toBe(true)
    expect(cards()).toEqual([])
    expect(app.text('.toast .msg')).toBe('Erledigt: Belege einreichen')
    // Solange die Meldung «Rückgängig» anbietet, bleibt das Fenster offen
    expect(app.reminders.closed).toBe(0)
  })

  it('«Rückgängig» macht die Aufgabe wieder offen; das leere Fenster schliesst', async () => {
    app = await remind([chore()])
    await act('done')

    await app.click('.toast [data-act="undo"]')

    expect(app.source.items.find((entry) => entry.id === 'belege')?.isCompleted).toBe(false)
    expect(app.reminders.closed).toBe(1)
  })

  it('«Nächster Tag, 08:00» verlegt den Eintrag; die Dauer bleibt (V126)', async () => {
    app = await remind([meeting({ startMs: at(12, 10), endMs: at(12, 11, 30) })])

    await act('shift-next')

    expect(app.source.items.find((entry) => entry.id === 'sitzung')).toMatchObject({
      startMs: at(13, 8),
      endMs: at(13, 9, 30),
    })
    expect(cards()).toEqual([])
    expect(app.text('.toast .msg')).toContain('Mi. 13. Januar')
  })

  it('«Nächste Woche» verlegt Ganztägiges ohne Uhrzeit', async () => {
    app = await remind([meeting({ startMs: at(12), endMs: at(13), isAllDay: true })])

    expect(buttons()).toEqual(['Nächster Tag', 'In 3 Tagen', 'Nächste Woche', 'Öffnen'])

    await act('shift-week')

    expect(app.source.items.find((entry) => entry.id === 'sitzung')).toMatchObject({
      startMs: at(18),
      endMs: at(19),
      isAllDay: true,
    })
  })

  it('lässt die Erinnerung stehen, wenn das Verlegen scheitert', async () => {
    app = await remind([meeting()])
    app.source.failNextWrite('Server nicht erreichbar')

    await act('shift-next')

    expect(cards()).toHaveLength(1)
    expect(app.reminders.dismissed).toEqual([])
  })

  it('«Öffnen» zeigt Heutiges im Bereich Heute und nimmt die Erinnerung weg', async () => {
    app = await remind([meeting()])

    await act('open')

    expect(app.reminders.shown).toEqual([{ id: 'sitzung', area: 'today' }])
    expect(app.reminders.dismissed.map((entry) => entry.id)).toEqual(['sitzung'])
    expect(app.reminders.closed).toBe(1)
  })

  it('«Öffnen» zeigt Späteres (Vorlauf «1 Tag vorher») im Bereich Planen (V139)', async () => {
    app = await remind([meeting({ startMs: at(13, 10), endMs: at(13, 11) })])

    await act('open')

    expect(app.reminders.shown).toEqual([{ id: 'sitzung', area: 'plan' }])
  })

  it('bietet in einem Kalender nur zum Lesen allein «Öffnen»', async () => {
    app = await remind([chore({ calendarId: 'feiertage', isReadOnly: true })], {
      calendars: [calendar(), calendar({ id: 'feiertage', name: 'Feiertage', isReadOnly: true })],
    })

    expect(buttons()).toEqual(['Öffnen'])
  })
})
