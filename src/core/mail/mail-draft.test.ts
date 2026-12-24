import { describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { t } from '../../../tests/support/texts'
import {
  type DraftContext,
  draftChanges,
  draftItem,
  draftOf,
  rebased,
  withFind,
} from '../panel/draft'
import { DEFAULT_SETTINGS } from '../settings/settings'
import { type MailSource, mailLinkOf } from './excerpt'
import { findLabel, mailDraft } from './mail-draft'

const at = (day: number, hour = 0, minute = 0) => new Date(2027, 0, day, hour, minute).getTime()
const context = (settings: Partial<DraftContext['settings']> = {}): DraftContext => ({
  settings: { ...DEFAULT_SETTINGS, ...settings },
  calendars: [calendar({ id: 'work', name: 'Arbeit' })],
  // Dienstag, 12. Januar 2027
  nowMs: at(12, 9, 40),
})
/** Gesendet am Montag, 11. Januar 2027 */
const mail = (text: string, fields: Partial<MailSource> = {}): MailSource => ({
  messageId: 'offerte-17@example.com',
  subject: 'Offerte Umbau',
  from: 'Petra Keller <petra.keller@example.com>',
  sentMs: at(11, 16, 5),
  text,
  attachments: [],
  ...fields,
})
const DEADLINE = 'Könnten Sie mir bis Freitag die Offerte senden? Am Montag lege ich sie vor.'
const MEETING =
  'Passt Ihnen Dienstag, 19. Januar um 10 Uhr an der Seestrasse 12? Alternativ ginge Donnerstag, 21. Januar von 14 bis 15:30 Uhr.'

describe('mailDraft', () => {
  it('nimmt den Betreff als Titel und hängt Mailverweis und Auszug an', () => {
    const { draft } = mailDraft(mail(DEADLINE), 'task', context(), t)

    expect(draft).toMatchObject({ item: null, type: 'task', title: 'Offerte Umbau' })
    expect(draft.mail).toEqual(mailLinkOf(mail(DEADLINE), t))
    expect(draft.descriptionText).toBe('')
  })

  it('schlägt für eine Aufgabe die Frist vor, zur Standardzeit der Aufgabe', () => {
    const { draft, finds, chosen } = mailDraft(mail(DEADLINE), 'task', context(), t)

    expect(finds.map((find) => new Date(find.dayMs).getDate())).toEqual([15, 18])
    expect(chosen).toBe(0)
    expect(draft).toMatchObject({ startMs: at(15, 8), endMs: at(15, 8, 30), isAllDay: false })
  })

  it('schlägt für einen Termin den ersten Fund mit Uhrzeit vor, eine Stunde lang, samt Ort', () => {
    const { draft, chosen } = mailDraft(mail(MEETING), 'event', context(), t)

    expect(chosen).toBe(0)
    expect(draft).toMatchObject({
      startMs: at(19, 10),
      endMs: at(19, 11),
      isAllDay: false,
      location: 'Seestrasse 12',
    })
  })

  it('trägt bei einer Aufgabe keinen Ort ein', () => {
    expect(mailDraft(mail(MEETING), 'task', context(), t).draft.location).toBe('')
  })

  it('bleibt ohne Fund beim Standard: nächster Tag, Zeit der Art', () => {
    const none = mail('Im Anhang erhalten Sie die Rechnung. Besten Dank.')

    expect(mailDraft(none, 'task', context(), t)).toMatchObject({
      finds: [],
      chosen: -1,
      draft: { startMs: at(13, 8), endMs: at(13, 8, 30), isAllDay: false },
    })
    expect(mailDraft(none, 'event', context(), t).draft).toMatchObject({
      startMs: at(13),
      endMs: at(14),
      isAllDay: true,
    })
  })

  it('wählt nie einen gedämpften Fund vor', () => {
    const quoted = mail('Danke!\n\n> Wir sehen uns am 5. Januar um 8 Uhr.')
    const { finds, chosen, draft } = mailDraft(quoted, 'event', context(), t)

    expect(finds).toHaveLength(1)
    expect(chosen).toBe(-1)
    expect(draft.startMs).toBe(at(13))
  })
})

describe('withFind', () => {
  const base = (type: 'task' | 'event', ctx = context()) =>
    mailDraft(mail('ohne Datum'), type, ctx, t).draft
  const find = (startMinute: number | null, endMinute: number | null = null) => ({
    dayMs: at(21),
    startMinute,
    endMinute,
  })

  it('setzt Tag und Uhrzeit des Fundes; die Dauer ist der Standard der Art', () => {
    expect(withFind(base('event'), find(14 * 60), context())).toMatchObject({
      startMs: at(21, 14),
      endMs: at(21, 15),
      isAllDay: false,
    })
    expect(withFind(base('task'), find(14 * 60), context())).toMatchObject({
      startMs: at(21, 14),
      endMs: at(21, 14, 30),
    })
  })

  it('nimmt aus «von 14 bis 15:30 Uhr» die Dauer, auch bei einer Aufgabe', () => {
    expect(withFind(base('event'), find(14 * 60, 15 * 60 + 30), context())).toMatchObject({
      startMs: at(21, 14),
      endMs: at(21, 15, 30),
    })
    expect(withFind(base('task'), find(14 * 60, 15 * 60 + 30), context())).toMatchObject({
      startMs: at(21, 14),
      endMs: at(21, 15, 30),
      estimateMinutes: 90,
    })
  })

  it('gibt einem Datum ohne Uhrzeit die Standardzeit der Art', () => {
    expect(withFind(base('task'), find(null), context())).toMatchObject({
      startMs: at(21, 8),
      isAllDay: false,
    })
    expect(withFind(base('event'), find(null), context())).toMatchObject({
      startMs: at(21),
      endMs: at(22),
      isAllDay: true,
    })
    expect(withFind(base('event'), find(null), context({ newEventStart: 9 * 60 }))).toMatchObject({
      startMs: at(21, 9),
      endMs: at(21, 10),
      isAllDay: false,
    })
  })

  it('übergeht ein Ende vor dem Beginn', () => {
    expect(withFind(base('event'), find(14 * 60, 9 * 60), context())).toMatchObject({
      startMs: at(21, 14),
      endMs: at(21, 15),
    })
  })
})

describe('findLabel', () => {
  const labels = (text: string, type: 'task' | 'event', ctx = context()) => {
    const { draft, finds } = mailDraft(mail(text), type, ctx, t)
    return finds.map((find) => findLabel(find, draft, ctx))
  }

  it('nennt bei einer Aufgabe Tag mit Jahr und Beginn', () => {
    expect(labels(DEADLINE, 'task')).toEqual([
      'Fr. 15. Januar 2027, 08:00',
      'Mo. 18. Januar 2027, 08:00',
    ])
  })

  it('nennt bei einem Termin Beginn und Ende', () => {
    expect(labels(MEETING, 'event')).toEqual([
      'Di. 19. Januar 2027, 10:00–11:00',
      'Do. 21. Januar 2027, 14:00–15:30',
    ])
  })

  it('nennt nur den Tag, wenn der Standard der Art ganztägig ist', () => {
    expect(labels(DEADLINE, 'event')).toEqual(['Fr. 15. Januar 2027', 'Mo. 18. Januar 2027'])
  })
})

describe('Mailverweis im Entwurf', () => {
  const link = mailLinkOf(mail(DEADLINE), t)
  const saved = item({ id: 'offerte', type: 'task', descriptionText: 'Notiz', mail: link })

  it('ein neuer Eintrag aus einer Mail trägt Verweis, Auszug und immer die Notiz', () => {
    const { draft } = mailDraft(mail(DEADLINE), 'task', context(), t)

    expect(draftItem(draft)).toMatchObject({ mail: link, descriptionText: '' })
    expect(draftItem({ ...draft, descriptionHtml: '<p><b>Wichtig</b></p>' })).toMatchObject({
      mail: link,
      descriptionHtml: '<p><b>Wichtig</b></p>',
    })
  })

  it('ein Eintrag ohne Mail trägt keine Angabe zur Mail', () => {
    expect(draftItem(draftOf(item()))).not.toHaveProperty('mail')
  })

  it('ein bestehender Eintrag bringt seine Mail in den Entwurf', () => {
    expect(draftOf(saved).mail).toBe(link)
    expect(draftChanges(draftOf(saved)).changes).toEqual({})
  })

  it('wird der Auszug entfernt, gehen Verweis und Notiz zusammen in den Auftrag', () => {
    const removed = { messageId: link.messageId, excerpt: null }

    expect(draftChanges({ ...draftOf(saved), mail: removed }).changes).toEqual({
      mail: removed,
      descriptionText: 'Notiz',
    })
  })

  it('ändert sich nur die Notiz, geht die Mail mit: Der Auszug steht auch in der Beschreibung', () => {
    expect(draftChanges({ ...draftOf(saved), descriptionText: 'Neu' }).changes).toEqual({
      mail: link,
      descriptionText: 'Neu',
    })
  })

  it('ändert sich die Notiz an einem Eintrag ohne Mail, bleibt es bei der Beschreibung', () => {
    const plain = item({ descriptionText: 'Alt' })

    expect(draftChanges({ ...draftOf(plain), descriptionText: 'Neu' }).changes).toEqual({
      descriptionText: 'Neu',
    })
  })

  it('folgt einer Änderung von anderswo, solange der User die Mail nicht angefasst hat', () => {
    const elsewhere = { ...saved, mail: { messageId: link.messageId, excerpt: null } }

    expect(rebased(draftOf(saved), elsewhere).mail).toBe(elsewhere.mail)
  })
})
