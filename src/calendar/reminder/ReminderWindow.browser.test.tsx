// K4.3: das Fenster der Erinnerungen (V40, V77, V139) mit den Verschiebe-Knöpfen (V126).
import { afterEach, describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { type AppOptions, at, type RenderedApp, renderApp } from '../../../tests/support/render-app'
import { rule } from '../../core/calendar/repeat-rule'
import type { Item } from '../../core/calendar/types'
import { itemKey } from '../../core/view-cache/view-cache'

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
    expect(app.text('.rem [data-act="mail-show"]')).toBe('Mail im Ordner anzeigen')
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

  it('«Erledigt» hakt die Aufgabe ab und nimmt die Erinnerung weg; die anderen bleiben, mit Meldung', async () => {
    app = await remind([meeting(), chore()])

    await act('done', 1)

    expect(app.source.items.find((entry) => entry.id === 'belege')?.isCompleted).toBe(true)
    expect(app.reminders.dismissed.map((entry) => entry.id)).toEqual(['belege'])
    expect(app.$$('.rem .rt').map((title) => title.textContent)).toEqual(['Sitzung'])
    expect(app.text('.toast .msg')).toBe('Erledigt: Belege einreichen')
    expect(app.reminders.closed).toBe(0)
  })

  it('«Rückgängig» macht die Aufgabe wieder offen', async () => {
    app = await remind([meeting(), chore()])
    await act('done', 1)

    await app.click('.toast [data-act="undo"]')

    expect(app.source.items.find((entry) => entry.id === 'belege')?.isCompleted).toBe(false)
    expect(app.reminders.closed).toBe(0)
  })

  it('«Nächster Tag, 08:00» verlegt den Eintrag; die Dauer bleibt (V126)', async () => {
    app = await remind([meeting({ startMs: at(12, 10), endMs: at(12, 11, 30) }), chore()])

    await act('shift-next')

    expect(app.source.items.find((entry) => entry.id === 'sitzung')).toMatchObject({
      startMs: at(13, 8),
      endMs: at(13, 9, 30),
    })
    expect(app.$$('.rem .rt').map((title) => title.textContent)).toEqual(['Belege einreichen'])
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

  it('lässt die Erinnerung stehen, wenn das Verlegen scheitert: Die Karte kommt wieder, mit Fehlermeldung', async () => {
    app = await remind([meeting(), chore()])
    app.source.failNextWrite('Server nicht erreichbar')

    await act('shift-next')

    expect(app.$$('.rem .rt').map((title) => title.textContent)).toEqual([
      'Sitzung',
      'Belege einreichen',
    ])
    expect(app.reminders.dismissed).toEqual([])
    expect(app.text('.toast.bad .msg')).toBe(
      '«Sitzung» liess sich nicht speichern; die Änderung ist zurückgenommen. (Server nicht erreichbar)',
    )
    expect(app.reminders.closed).toBe(0)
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

describe('Das Fenster wartet nicht auf die Arbeit (K12.13)', () => {
  const completed = (id: string) => app.source.items.find((entry) => entry.id === id)?.isCompleted
  const shownTitles = () => app.$$('.rem .rt').map((title) => title.textContent)
  const occurrence = () =>
    meeting({ isSeries: true, recurrenceId: '2027-01-12', repeat: 'weekly', repeatRule: rule() })

  it('nimmt die Karte sofort weg, auch wenn das Schreiben noch läuft; die Meldung kommt danach', async () => {
    app = await remind([meeting(), chore()])
    const release = app.source.holdWrites()

    await act('done', 1)

    expect(shownTitles()).toEqual(['Sitzung'])
    expect(completed('belege')).toBe(false)
    expect(app.$('.toast')).toBeNull()
    expect(app.reminders.closed).toBe(0)

    release()
    await app.settled()

    expect(completed('belege')).toBe(true)
    expect(app.text('.toast .msg')).toBe('Erledigt: Belege einreichen')
  })

  it('schliesst mit der letzten Karte sofort; die Arbeit ist übergeben und läuft weiter', async () => {
    app = await remind([chore()])
    const release = app.source.holdWrites()

    await act('done')

    expect(cards()).toEqual([])
    expect(app.reminders.closed).toBe(1)
    expect(completed('belege')).toBe(false)
    expect(app.reminders.settled).toMatchObject([
      { item: { id: 'belege' }, changes: { isCompleted: true }, options: {} },
    ])

    release()
    await app.settled()

    expect(completed('belege')).toBe(true)
    expect(app.reminders.dismissed.map((entry) => entry.id)).toEqual(['belege'])
    // Ohne Meldung mit «Rückgängig»: Sie hielte das Fenster nur offen
    expect(app.$('.toast')).toBeNull()
    expect(app.reminders.closed).toBe(1)
  })

  it('schliesst auch beim Verlegen und beim Kreuz der letzten Karte sofort', async () => {
    app = await remind([meeting()])
    const release = app.source.holdWrites()

    await act('shift-next')

    expect(app.reminders.closed).toBe(1)
    release()
    app.unmount()

    app = await remind([meeting()])
    await act('dismiss')

    expect(app.reminders.closed).toBe(1)
    expect(app.reminders.settled).toMatchObject([{ item: { id: 'sitzung' }, changes: null }])
  })

  it('lässt sich von der Meldung mit «Rückgängig» nicht mehr offen halten', async () => {
    app = await remind([meeting(), chore()])
    await act('done', 1)
    expect(app.text('.toast .msg')).toBe('Erledigt: Belege einreichen')

    await act('dismiss')

    expect(app.reminders.closed).toBe(1)
  })

  it('bleibt mit Karte und Fenster, bis die Rückfrage beantwortet ist', async () => {
    app = await remind([occurrence()])

    await act('shift-next')

    expect(app.$('.dlg [data-answer="this"]')).not.toBeNull()
    expect(cards()).toHaveLength(1)
    expect(app.reminders.closed).toBe(0)
    expect(app.reminders.settled).toEqual([])

    await app.click('.dlg [data-answer="this"]')

    expect(cards()).toEqual([])
    expect(app.reminders.closed).toBe(1)
    expect(app.reminders.settled).toMatchObject([
      { item: { id: 'sitzung' }, options: { scope: 'this' } },
    ])
  })

  it('lässt nach «Abbrechen» in der Rückfrage alles, wie es war', async () => {
    app = await remind([occurrence()])

    await act('shift-next')
    await app.click('.dlg [data-answer="cancel"]')

    expect(cards()).toHaveLength(1)
    expect(app.reminders.closed).toBe(0)
    expect(app.reminders.settled).toEqual([])
    expect(app.source.callsOf('modifyItem')).toEqual([])
  })

  it('meldet beim Öffnen, was im Hintergrund gescheitert ist, während das Fenster zu war', async () => {
    const task = chore()
    app = await remind([task], {
      reminderFailures: [
        { key: itemKey(task), title: 'Belege einreichen', error: 'Server nicht erreichbar' },
      ],
    })

    expect(shownTitles()).toEqual(['Belege einreichen'])
    expect(app.text('.toast.bad .msg')).toBe(
      '«Belege einreichen» liess sich nicht speichern; die Änderung ist zurückgenommen. (Server nicht erreichbar)',
    )
    expect(app.reminders.closed).toBe(0)
  })

  it('nimmt den Fehler weg, sobald dieselbe Aufgabe sich beim zweiten Mal abhaken lässt', async () => {
    const task = chore()
    app = await remind([meeting(), task], {
      reminderFailures: [
        { key: itemKey(task), title: 'Belege einreichen', error: 'Server nicht erreichbar' },
      ],
    })

    await act('done', 1)

    expect(app.$$('.toast .msg').map((message) => message.textContent)).toEqual([
      'Erledigt: Belege einreichen',
    ])
  })

  it('zeigt eine weggenommene Karte wieder, wenn der Eintrag nach einer Änderung erneut fällig wird', async () => {
    const first = meeting({ lastModifiedMs: at(12, 9) })
    app = await remind([first, chore()])
    await act('dismiss')
    expect(shownTitles()).toEqual(['Belege einreichen'])

    await app.reminders.arrive({ ...first, lastModifiedMs: at(12, 9, 30) })

    expect(shownTitles()).toEqual(['Sitzung', 'Belege einreichen'])
  })

  it('lässt die Karte weg, wenn Thunderbird die Alarme neu lädt, während die Arbeit noch läuft', async () => {
    app = await remind([meeting(), chore()])
    const release = app.source.holdWrites()
    await act('done', 1)

    await app.reminders.reload()

    expect(shownTitles()).toEqual(['Sitzung'])
    release()
    await app.settled()
    expect(completed('belege')).toBe(true)
  })
})
