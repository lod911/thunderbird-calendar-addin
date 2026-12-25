import { describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { t } from '../../../tests/support/texts'
import type { MailSource } from '../mail/excerpt'
import type { DraftContext } from '../panel/draft'
import { DEFAULT_SETTINGS } from '../settings/settings'
import {
  fixedActions,
  parseRecents,
  type QuickAction,
  quickDay,
  quickDraft,
  quickExcerpt,
  quickLabel,
  quickMessage,
  type RecentQuick,
  recentOf,
  ruleOfDay,
  shownRecents,
  withRecent,
} from './quick'

const day = (year: number, month: number, date: number, hour = 0, minute = 0) =>
  new Date(year, month - 1, date, hour, minute).getTime()

// Mittwoch, 6. Januar 2027, 15 Uhr
const now = day(2027, 1, 6, 15)
const work = calendar({ id: 'work', name: 'Arbeit' })
const home = calendar({ id: 'home', name: 'Privat' })
const context = (
  settings: Partial<DraftContext['settings']> = {},
  calendars = [work, home],
): DraftContext => ({
  settings: { ...DEFAULT_SETTINGS, ...settings },
  calendars,
  nowMs: now,
})
const mail: MailSource = {
  messageId: 'offerte-17@example.com',
  subject: ' Offerte Umbau ',
  from: 'Petra Keller <petra.keller@example.com>',
  sentMs: day(2027, 1, 5, 16, 5),
  text: 'Guten Tag\n\nKönnen wir uns am 14. Januar um 10 Uhr treffen?',
  attachments: [],
}
const task = (rule: QuickAction['rule'], fields: Partial<QuickAction> = {}): QuickAction => ({
  type: 'task',
  rule,
  minute: 8 * 60,
  calendarId: null,
  ...fields,
})

describe('Tag einer Schnellaktion (V46, V162)', () => {
  it('zählt ab heute: nächster Tag, in n Tagen, Montag der nächsten Woche', () => {
    expect(quickDay('next', now)).toBe(day(2027, 1, 7))
    expect(quickDay('days2', now)).toBe(day(2027, 1, 8))
    expect(quickDay('days3', now)).toBe(day(2027, 1, 9))
    expect(quickDay('days6', now)).toBe(day(2027, 1, 12))
    expect(quickDay('week', now)).toBe(day(2027, 1, 11))
  })

  it('nimmt den nächsten Freitag', () => {
    expect(quickDay('friday', now)).toBe(day(2027, 1, 8))
    expect(quickDay('friday', day(2027, 1, 7, 23))).toBe(day(2027, 1, 8))
    expect(quickDay('friday', day(2027, 1, 9))).toBe(day(2027, 1, 15))
  })

  it('nimmt an einem Freitag den Freitag der nächsten Woche', () => {
    expect(quickDay('friday', day(2027, 1, 8, 7))).toBe(day(2027, 1, 15))
  })

  it('rechnet über die Zeitumstellung hinweg in Tagen', () => {
    // Freitag vor der Umstellung auf Sommerzeit (28. März 2027)
    expect(quickDay('week', day(2027, 3, 26, 12))).toBe(day(2027, 3, 29))
    expect(quickDay('friday', day(2027, 3, 26, 12))).toBe(day(2027, 4, 2))
    expect(quickDay('days3', day(2027, 3, 26, 12))).toBe(day(2027, 3, 29))
  })
})

describe('Regel zu einem Tag (V165)', () => {
  it('erkennt den nächsten Tag und «in n Tagen»', () => {
    expect(ruleOfDay(day(2027, 1, 7, 14), now)).toBe('next')
    expect(ruleOfDay(day(2027, 1, 9), now)).toBe('days3')
    expect(ruleOfDay(day(2027, 1, 10, 23), now)).toBe('days4')
    expect(ruleOfDay(day(2027, 1, 12), now)).toBe('days6')
  })

  it('zieht «Freitag» und «nächste Woche» einem «in n Tagen» vor', () => {
    expect(ruleOfDay(day(2027, 1, 8, 10), now)).toBe('friday')
    expect(ruleOfDay(day(2027, 1, 11, 10), now)).toBe('week')
  })

  it('nennt den Tag danach «nächster Tag», auch wenn es ein Freitag oder Montag ist', () => {
    expect(ruleOfDay(day(2027, 1, 8), day(2027, 1, 7, 9))).toBe('next')
    expect(ruleOfDay(day(2027, 1, 11), day(2027, 1, 10, 9))).toBe('next')
  })

  it('kennt keine Regel für heute, Vergangenes und alles ab einer Woche', () => {
    expect(ruleOfDay(day(2027, 1, 6, 18), now)).toBeNull()
    expect(ruleOfDay(day(2027, 1, 5), now)).toBeNull()
    expect(ruleOfDay(day(2027, 1, 13), now)).toBeNull()
    // Der Freitag der übernächsten Woche ist kein «Freitag»
    expect(ruleOfDay(day(2027, 1, 15), now)).toBeNull()
  })
})

describe('Zeilen der Schnellaktionen (V162)', () => {
  it('bietet drei Aufgaben zur Standardzeit im Standardkalender', () => {
    expect(fixedActions(context().settings)).toEqual([task('next'), task('friday'), task('week')])
    expect(fixedActions(context({ newTaskStart: 14 * 60 }).settings)[0]).toEqual(
      task('next', { minute: 14 * 60 }),
    )
  })

  it('beschriftet die Zeilen mit Regel und Uhrzeit', () => {
    const labels = fixedActions(context().settings).map((action) => quickLabel(action, [work], t))

    expect(labels).toEqual([
      'Aufgabe: nächster Tag, 08:00',
      'Aufgabe: Freitag, 08:00',
      'Aufgabe: nächste Woche, 08:00',
    ])
  })

  it('lässt die Uhrzeit weg, wenn neue Aufgaben ganztägig beginnen', () => {
    const [first] = fixedActions(context({ newTaskStart: 'allDay' }).settings)

    expect(first).toEqual(task('next', { minute: null }))
    expect(quickLabel(task('next', { minute: null }), [work], t)).toBe('Aufgabe: nächster Tag')
  })

  it('nennt Termin, «in n Tagen» und einen anderen Kalender', () => {
    expect(quickLabel(task('days3', { minute: 14 * 60 }), [work, home], t)).toBe(
      'Aufgabe: in 3 Tagen, 14:00',
    )
    expect(
      quickLabel(
        { type: 'event', rule: 'friday', minute: 10 * 60, calendarId: 'home' },
        [work, home],
        t,
      ),
    ).toBe('Termin: Freitag, 10:00 · Privat')
  })
})

describe('Entwurf einer Schnellaktion (V163)', () => {
  it('legt eine Aufgabe mit Betreff, Standardzeit, 30 Minuten, Vorlauf und Mailverweis an', () => {
    const draft = quickDraft(mail, task('friday'), context({ defaultCalendarId: 'home' }), t)

    expect(draft).toMatchObject({
      item: null,
      type: 'task',
      title: 'Offerte Umbau',
      calendarId: 'home',
      startMs: day(2027, 1, 8, 8),
      endMs: day(2027, 1, 8, 8, 30),
      isAllDay: false,
      estimateMinutes: 30,
      reminderMinutes: 30,
    })
    expect(draft.mail?.messageId).toBe('offerte-17@example.com')
    expect(draft.mail?.excerpt?.text).toContain('Können wir uns am 14. Januar')
  })

  it('liest kein Datum aus dem Mailtext', () => {
    const draft = quickDraft(mail, task('next'), context(), t)

    expect(draft.startMs).toBe(day(2027, 1, 7, 8))
  })

  it('legt ganztägig an, wenn die Zeile keine Uhrzeit hat', () => {
    const draft = quickDraft(
      mail,
      task('week', { minute: null }),
      context({ newTaskStart: 'allDay' }),
      t,
    )

    expect(draft).toMatchObject({
      isAllDay: true,
      startMs: day(2027, 1, 11),
      endMs: day(2027, 1, 12),
    })
  })

  it('nimmt Uhrzeit und Kalender der Zeile, auch gegen den Standard', () => {
    const draft = quickDraft(
      mail,
      task('days3', { minute: 14 * 60, calendarId: 'home' }),
      context({ newTaskStart: 'allDay' }),
      t,
    )

    expect(draft).toMatchObject({
      calendarId: 'home',
      isAllDay: false,
      startMs: day(2027, 1, 9, 14),
      endMs: day(2027, 1, 9, 14, 30),
    })
  })

  it('macht aus einer Zeile «Termin» einen Termin von einer Stunde', () => {
    const draft = quickDraft(
      mail,
      { type: 'event', rule: 'friday', minute: 10 * 60, calendarId: null },
      context(),
      t,
    )

    expect(draft).toMatchObject({
      type: 'event',
      startMs: day(2027, 1, 8, 10),
      endMs: day(2027, 1, 8, 11),
      isAllDay: false,
    })
  })

  it('setzt «(ohne Betreff)», wenn die Mail keinen Betreff hat', () => {
    expect(quickDraft({ ...mail, subject: ' ' }, task('next'), context(), t).title).toBe(
      '(ohne Betreff)',
    )
  })
})

describe('Auszug einer Schnellaktion (V163)', () => {
  const draft = quickDraft(mail, task('next'), context(), t)
  const server = calendar({ id: 'server', name: 'Team', type: 'caldav' })

  it('speichert im lokalen Kalender den ganzen Auszug', () => {
    const result = quickExcerpt(draft, work, {})

    expect(result.isWithoutText).toBe(false)
    expect(result.draft.mail?.excerpt?.text).toContain('Können wir uns')
  })

  it('fragt nie: Steht die Antwort für den Kalender noch aus, bleibt der Mailtext weg', () => {
    const result = quickExcerpt(draft, server, {})

    expect(result.isWithoutText).toBe(true)
    expect(result.draft.mail?.excerpt?.text).toBe('')
    expect(result.draft.mail?.excerpt?.from).toBe('Petra Keller <petra.keller@example.com>')
  })

  it('hält sich an die gemerkte Stufe des Kalenders', () => {
    expect(quickExcerpt(draft, server, { server: 'full' })).toMatchObject({ isWithoutText: false })
    const linkOnly = quickExcerpt(draft, server, { server: 'link' })
    expect(linkOnly.isWithoutText).toBe(false)
    expect(linkOnly.draft.mail?.excerpt).toBeNull()
  })
})

describe('Meldung nach der Schnellaktion (V164)', () => {
  const saved = item({
    type: 'task',
    title: 'Offerte Umbau',
    startMs: day(2027, 1, 14, 8),
    endMs: day(2027, 1, 14, 8, 30),
  })

  it('nennt Art, Tag und Uhrzeit', () => {
    expect(quickMessage(saved, false, t)).toBe('Aufgabe erstellt: Do. 14. Januar, 08:00')
    expect(quickMessage({ ...saved, type: 'event', endMs: day(2027, 1, 14, 9) }, false, t)).toBe(
      'Termin erstellt: Do. 14. Januar, 08:00–09:00',
    )
  })

  it('sagt, wenn der Mailtext wegblieb', () => {
    expect(quickMessage(saved, true, t)).toBe(
      'Aufgabe erstellt: Do. 14. Januar, 08:00 · ohne Mailtext',
    )
  })
})

describe('«Zuletzt verwendet» (V165)', () => {
  const recent = (fields: Partial<RecentQuick> = {}): RecentQuick => ({
    type: 'task',
    rule: 'days3',
    minute: 14 * 60,
    calendarId: 'work',
    ...fields,
  })

  it('merkt Art, Regel, Uhrzeit und Kalender eines gespeicherten Eintrags', () => {
    const saved = item({
      type: 'task',
      calendarId: 'work',
      startMs: day(2027, 1, 9, 14),
      endMs: day(2027, 1, 9, 14, 30),
    })

    expect(recentOf(saved, now)).toEqual(recent())
    expect(
      recentOf({ ...saved, type: 'event', startMs: day(2027, 1, 8, 10), calendarId: 'home' }, now),
    ).toEqual({ type: 'event', rule: 'friday', minute: 10 * 60, calendarId: 'home' })
  })

  it('merkt Ganztägiges ohne Uhrzeit', () => {
    const saved = item({
      type: 'task',
      calendarId: 'work',
      startMs: day(2027, 1, 11),
      endMs: day(2027, 1, 12),
      isAllDay: true,
    })

    expect(recentOf(saved, now)).toEqual(recent({ rule: 'week', minute: null }))
  })

  it('merkt nichts ohne Datum und nichts ausserhalb der Regeln', () => {
    expect(recentOf(item({ type: 'task', startMs: null, endMs: null }), now)).toBeNull()
    expect(
      recentOf(item({ startMs: day(2027, 2, 1, 9), endMs: day(2027, 2, 1, 10) }), now),
    ).toBeNull()
  })

  it('stellt das Jüngste zuoberst und führt nichts doppelt', () => {
    const older = recent({ rule: 'days2' })
    const list = withRecent([older, recent()], recent())

    expect(list).toEqual([recent(), older])
  })

  it('behält nicht mehr als acht', () => {
    const many = Array.from({ length: 8 }, (_, index) => recent({ minute: index * 60 }))

    const list = withRecent(many, recent({ minute: 23 * 60 }))

    expect(list).toHaveLength(8)
    expect(list[0]).toEqual(recent({ minute: 23 * 60 }))
    expect(list).not.toContainEqual(recent({ minute: 7 * 60 }))
  })

  it('zeigt höchstens vier und nennt den Standardkalender nicht', () => {
    const list = [0, 1, 2, 3, 4].map((hour) => recent({ minute: (9 + hour) * 60 }))

    const shown = shownRecents([recent({ calendarId: 'home' }), ...list], context())

    expect(shown).toHaveLength(4)
    expect(shown[0]).toEqual({ ...recent(), calendarId: 'home' })
    expect(shown[1]).toEqual({ ...recent({ minute: 9 * 60 }), calendarId: null })
  })

  it('lässt weg, was einer festen Zeile gleicht', () => {
    const same = recent({ rule: 'friday', minute: 8 * 60 })

    expect(shownRecents([same, recent()], context())).toEqual([{ ...recent(), calendarId: null }])
    // Mit anderer Standardzeit ist es keine feste Zeile mehr
    expect(shownRecents([same], context({ newTaskStart: 9 * 60 }))).toHaveLength(1)
    // Ein Termin gleicht nie einer festen Zeile
    expect(shownRecents([{ ...same, type: 'event' }], context())).toHaveLength(1)
  })

  it('lässt weg, wessen Kalender fehlt, gesperrt ist oder die Art nicht fasst', () => {
    const locked = calendar({ id: 'locked', name: 'Feiertage', isReadOnly: true })
    const eventsOnly = calendar({ id: 'events', name: 'Termine', supportsTasks: false })
    const list = [
      recent({ calendarId: 'gone' }),
      recent({ calendarId: 'locked' }),
      recent({ calendarId: 'events' }),
      recent({ calendarId: 'events', type: 'event' }),
    ]

    expect(shownRecents(list, context({}, [work, locked, eventsOnly]))).toEqual([
      { type: 'event', rule: 'days3', minute: 14 * 60, calendarId: 'events' },
    ])
  })

  it('liest aus dem Speicher nur, was stimmt', () => {
    expect(parseRecents(undefined)).toEqual([])
    expect(parseRecents('x')).toEqual([])
    expect(
      parseRecents([
        recent(),
        { ...recent(), rule: 'someday' },
        { ...recent(), type: 'note' },
        { ...recent(), minute: 24 * 60 },
        { ...recent(), minute: null },
        { ...recent(), calendarId: 7 },
        null,
      ]),
    ).toEqual([recent(), recent({ minute: null })])
  })
})
