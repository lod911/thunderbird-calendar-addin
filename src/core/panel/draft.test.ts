import { describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { rule } from '../calendar/repeat-rule'
import type { Attendee } from '../calendar/types'
import { DEFAULT_SETTINGS } from '../settings/settings'
import {
  type DraftContext,
  descriptionReplaced,
  draftAsItem,
  draftChanges,
  draftItem,
  draftOf,
  draftOverlaps,
  duplicated,
  invalidAttendees,
  isUnsaved,
  newDraft,
  normalized,
  parseAttendees,
  rebased,
  shifted,
  withAllDay,
  withDate,
  withEndDay,
  withEndMinute,
  withEstimate,
  withoutDate,
  withPick,
  withStartDay,
  withStartMinute,
  withType,
} from './draft'

const at = (day: number, hour = 0, minute = 0) => new Date(2027, 0, day, hour, minute).getTime()
const context = (settings: Partial<DraftContext['settings']> = {}): DraftContext => ({
  settings: { ...DEFAULT_SETTINGS, ...settings },
  calendars: [
    calendar({ id: 'holidays', name: 'Feiertage', isReadOnly: true }),
    calendar({ id: 'work', name: 'Arbeit' }),
    calendar({ id: 'home', name: 'Privat' }),
    calendar({ id: 'events', name: 'Nur Termine', supportsTasks: false }),
  ],
  // Dienstag, 12. Januar 2027
  nowMs: at(12, 9, 40),
})

describe('Neuer Eintrag im seitlichen Feld', () => {
  it('schlägt den nächsten Tag vor, mit dem Standard der Art', () => {
    expect(newDraft('event', context())).toMatchObject({
      item: null,
      type: 'event',
      title: '',
      calendarId: 'work',
      startMs: at(13),
      endMs: at(14),
      isAllDay: true,
      reminderMinutes: 30,
      repeatRule: null,
      isRepeatKept: false,
    })
    expect(newDraft('event', context({ newEventStart: 540 }))).toMatchObject({
      startMs: at(13, 9),
      endMs: at(13, 10),
      isAllDay: false,
    })
    expect(newDraft('task', context())).toMatchObject({
      type: 'task',
      startMs: at(13, 8),
      endMs: at(13, 8, 30),
      isAllDay: false,
      estimateMinutes: 30,
    })
  })

  it('nimmt Standardkalender und Standard-Vorlauf aus den Einstellungen', () => {
    const draft = newDraft('event', context({ defaultCalendarId: 'home', defaultReminder: 15 }))

    expect(draft).toMatchObject({ calendarId: 'home', reminderMinutes: 15 })
  })

  it('weicht bei einer Aufgabe auf einen Kalender aus, der Aufgaben kann', () => {
    expect(newDraft('task', context({ defaultCalendarId: 'events' })).calendarId).toBe('work')
  })

  it('beginnt auf Wunsch an einem bestimmten Ort im Kalender', () => {
    const draft = newDraft('event', context(), { startMs: at(15, 14), endMs: at(15, 15) })

    expect(draft).toMatchObject({ startMs: at(15, 14), endMs: at(15, 15), isAllDay: false })
  })
})

describe('Bestehender Eintrag im seitlichen Feld', () => {
  const guests: Attendee[] = [
    { name: 'Ben Muster', email: 'ben@example.org', status: 'accepted', isOrganizer: true },
    { name: 'Anna Muster', email: 'anna@example.org', status: 'pending' },
    { name: '', email: 'beat@example.org', status: 'accepted' },
  ]

  it('übernimmt seine Angaben', () => {
    const meeting = item({
      title: 'Sitzung',
      location: 'Saal 2',
      reminders: [{ minutesBefore: 15 }],
      attendees: guests,
      isOrganizer: true,
    })

    expect(draftOf(meeting)).toMatchObject({
      item: meeting,
      type: 'event',
      title: 'Sitzung',
      calendarId: 'work',
      startMs: at(12, 9),
      endMs: at(12, 10),
      location: 'Saal 2',
      reminderMinutes: 15,
      // Der Organisator steht nicht im Feld «Teilnehmer»
      attendees: 'anna@example.org, beat@example.org',
    })
  })

  it('liest die Dauer einer Aufgabe aus Beginn und Ende', () => {
    const call = item({ type: 'task', startMs: at(12, 11), endMs: at(12, 11, 45) })
    const due = item({ type: 'task', startMs: at(12, 11), endMs: at(12, 11) })

    expect(draftOf(call).estimateMinutes).toBe(45)
    expect(draftOf(due).estimateMinutes).toBe(30)
  })
})

describe('Datum und Zeit im Feld ändern', () => {
  const meeting = draftOf(item({ startMs: at(12, 9), endMs: at(12, 10, 30) }))
  const fair = draftOf(item({ startMs: at(13), endMs: at(16), isAllDay: true }))
  const call = draftOf(item({ type: 'task', startMs: at(12, 11), endMs: at(12, 11, 30) }))

  it('setzt den Tag und behält Uhrzeit und Dauer', () => {
    expect(withStartDay(meeting, at(20))).toMatchObject({
      startMs: at(20, 9),
      endMs: at(20, 10, 30),
    })
    expect(withStartDay(fair, at(20))).toMatchObject({ startMs: at(20), endMs: at(23) })
  })

  it('setzt den letzten Tag eines ganztägigen Termins, nie vor den ersten', () => {
    expect(withEndDay(fair, at(18))).toMatchObject({ startMs: at(13), endMs: at(19) })
    expect(withEndDay(fair, at(11))).toMatchObject({ startMs: at(13), endMs: at(14) })
  })

  it('setzt den Beginn und behält die Dauer', () => {
    expect(withStartMinute(meeting, 14 * 60)).toMatchObject({
      startMs: at(12, 14),
      endMs: at(12, 15, 30),
    })
  })

  it('setzt das Ende; liegt es nicht nach dem Beginn, gilt der Folgetag', () => {
    expect(withEndMinute(meeting, 11 * 60).endMs).toBe(at(12, 11))
    expect(withEndMinute(meeting, 8 * 60).endMs).toBe(at(13, 8))
  })

  it('macht ganztägig und wieder nicht', () => {
    const allDay = withAllDay(meeting, true, context())
    expect(allDay).toMatchObject({ isAllDay: true, startMs: at(12), endMs: at(13) })
    // Zurück: der Beginn aus den Einstellungen, sonst 08:00, mit einer Stunde Dauer
    expect(withAllDay(allDay, false, context())).toMatchObject({
      isAllDay: false,
      startMs: at(12, 8),
      endMs: at(12, 9),
    })
    expect(withAllDay(allDay, false, context({ newEventStart: 600 }))).toMatchObject({
      startMs: at(12, 10),
      endMs: at(12, 11),
    })
  })

  it('rechnet das Ende einer Aufgabe aus Beginn und Dauer', () => {
    expect(withEstimate(call, 90)).toMatchObject({ estimateMinutes: 90, endMs: at(12, 12, 30) })
    expect(withStartMinute(withEstimate(call, 90), 600)).toMatchObject({
      startMs: at(12, 10),
      endMs: at(12, 11, 30),
    })
  })

  it('nimmt einer Aufgabe das Datum und gibt ihr wieder eines', () => {
    const loose = withoutDate(call)
    expect(loose).toMatchObject({ startMs: null, endMs: null, isAllDay: false })
    expect(withDate(loose, context())).toMatchObject({
      startMs: at(13, 8),
      endMs: at(13, 8, 30),
    })
  })

  it('verschiebt mit den Knöpfen nur den Tag', () => {
    expect(shifted(meeting, 'next', at(12, 9, 40))).toMatchObject({
      startMs: at(13, 9),
      endMs: at(13, 10, 30),
    })
    expect(shifted(fair, 'week', at(12, 9, 40))).toMatchObject({ startMs: at(18), endMs: at(21) })
  })

  it('übernimmt, was im Overlay «Wann?» gewählt wurde', () => {
    expect(
      withPick(meeting, { kind: 'time', dayMs: at(20), minute: 840 }, context()),
    ).toMatchObject({ startMs: at(20, 14), endMs: at(20, 15, 30), isAllDay: false })
    expect(withPick(meeting, { kind: 'day', dayMs: at(20) }, context())).toMatchObject({
      startMs: at(20, 9),
    })
    const loose = withoutDate(call)
    expect(withPick(loose, { kind: 'time', dayMs: at(20), minute: 600 }, context())).toMatchObject({
      startMs: at(20, 10),
      endMs: at(20, 10, 30),
    })
  })

  it('übernimmt aus einem gezogenen Zeitraum bei einer Aufgabe auch die Dauer', () => {
    const span = { kind: 'span', startMs: at(20, 10), endMs: at(20, 12, 15) } as const

    expect(withPick(meeting, span, context())).toMatchObject({
      startMs: at(20, 10),
      endMs: at(20, 12, 15),
    })
    expect(withPick(call, span, context())).toMatchObject({
      startMs: at(20, 10),
      endMs: at(20, 12, 15),
      estimateMinutes: 135,
    })
  })

  it('gibt sich dem Overlay als Eintrag aus', () => {
    expect(draftAsItem(meeting)).toMatchObject({ id: meeting.item?.id, startMs: at(12, 9) })
    expect(draftAsItem(newDraft('task', context()))).toMatchObject({
      id: '',
      type: 'task',
      startMs: at(13, 8),
    })
  })
})

describe('Art wechseln (E11)', () => {
  it('macht aus einer Aufgabe einen Termin in ihrer Dauer', () => {
    const call = draftOf(item({ type: 'task', startMs: at(12, 11), endMs: at(12, 11, 45) }))

    expect(withType(call, 'event', context())).toMatchObject({
      type: 'event',
      startMs: at(12, 11),
      endMs: at(12, 11, 45),
    })
  })

  it('gibt einer ungeplanten Aufgabe als Termin den nächsten Tag', () => {
    const loose = draftOf(item({ type: 'task', startMs: null, endMs: null }))

    expect(withType(loose, 'event', context())).toMatchObject({
      type: 'event',
      startMs: at(13),
      endMs: at(14),
      isAllDay: true,
    })
  })

  it('macht aus einem Termin eine Aufgabe mit seiner Dauer und wählt einen passenden Kalender', () => {
    const meeting = draftOf(
      item({ calendarId: 'events', startMs: at(12, 9), endMs: at(12, 10, 30) }),
    )

    expect(withType(meeting, 'task', context())).toMatchObject({
      type: 'task',
      estimateMinutes: 90,
      calendarId: 'work',
    })
  })

  it('nimmt bei einem neuen, unberührten Entwurf den Standard der anderen Art', () => {
    const fresh = { ...newDraft('event', context()), title: 'Offerte' }

    expect(withType(fresh, 'task', context(), true)).toMatchObject({
      type: 'task',
      title: 'Offerte',
      startMs: at(13, 8),
      endMs: at(13, 8, 30),
      isAllDay: false,
    })
    // Hat der User die Zeit schon gesetzt, bleibt sie
    expect(withType(fresh, 'task', context())).toMatchObject({ startMs: at(13), isAllDay: true })
  })
})

describe('Adressen prüfen', () => {
  it('nennt, was keine vollständige Adresse ist', () => {
    expect(invalidAttendees('anna@example.org, beat, cara@example, dora@example.org')).toEqual([
      'beat',
      'cara@example',
    ])
    expect(invalidAttendees('')).toEqual([])
  })
})

describe('Warnung bei Überschneidung (E5)', () => {
  const others = [
    item({ id: 'zahnarzt', title: 'Zahnarzt', startMs: at(12, 10), endMs: at(12, 11) }),
    item({ id: 'messe', title: 'Messe', startMs: at(12), endMs: at(13), isAllDay: true }),
    item({ id: 'anruf', type: 'task', startMs: at(12, 10), endMs: at(12, 10, 30) }),
  ]

  it('nennt die Termine, die in der Zeit liegen', () => {
    const draft = draftOf(item({ startMs: at(12, 10, 30), endMs: at(12, 11, 30) }))

    expect(draftOverlaps(draft, others).map((other) => other.id)).toEqual(['zahnarzt'])
  })

  it('warnt nicht bei Aufgaben, bei Ganztägigem und beim Eintrag selbst', () => {
    const own = item({ id: 'zahnarzt', startMs: at(12, 10), endMs: at(12, 11) })

    expect(draftOverlaps(draftOf(own), others)).toEqual([])
    expect(draftOverlaps(draftOf(item({ type: 'task', startMs: at(12, 10) })), others)).toEqual([])
    expect(
      draftOverlaps(draftOf(item({ startMs: at(12), endMs: at(13), isAllDay: true })), others),
    ).toEqual([])
  })
})

describe('Teilnehmer', () => {
  it('liest Adressen, mit Komma oder Strichpunkt getrennt', () => {
    expect(parseAttendees(' anna@example.org,  Beat@Example.org ;; ')).toEqual([
      'anna@example.org',
      'beat@example.org',
    ])
    expect(parseAttendees('')).toEqual([])
  })
})

describe('Speichern aus dem Feld', () => {
  it('räumt vor dem Speichern auf', () => {
    const event = { ...newDraft('event', context({ newEventStart: 540 })), title: '  Sitzung ' }

    expect(normalized({ ...event, endMs: event.startMs }, context())).toMatchObject({
      title: 'Sitzung',
      startMs: at(13, 9),
      endMs: at(13, 10),
    })
    const task = withoutDate({ ...newDraft('task', context()), isAllDay: true })
    expect(normalized(task, context())).toMatchObject({
      startMs: null,
      endMs: null,
      isAllDay: false,
    })
  })

  it('macht aus einem neuen Entwurf einen Eintrag zum Anlegen', () => {
    const draft = {
      ...newDraft('event', context({ newEventStart: 540, defaultReminder: 15 })),
      title: 'Sitzung',
      location: 'Saal 2',
      attendees: 'anna@example.org',
      descriptionText: 'Bitte pünktlich',
    }

    expect(draftItem(draft)).toEqual({
      calendarId: 'work',
      type: 'event',
      title: 'Sitzung',
      startMs: at(13, 9),
      endMs: at(13, 10),
      isAllDay: false,
      location: 'Saal 2',
      descriptionText: 'Bitte pünktlich',
      reminders: [{ minutesBefore: 15 }],
      attendees: [{ name: '', email: 'anna@example.org', status: 'pending' }],
    })
  })

  it('lässt beim Anlegen weg, was leer ist, und Teilnehmer bei einer Aufgabe', () => {
    const draft = {
      ...newDraft('task', context({ defaultReminder: null })),
      title: 'Belege',
      attendees: 'a@example.org',
    }

    expect(draftItem(draft)).toEqual({
      calendarId: 'work',
      type: 'task',
      title: 'Belege',
      startMs: at(13, 8),
      endMs: at(13, 8, 30),
      isAllDay: false,
    })
  })

  it('nennt bei einem bestehenden Eintrag nur, was sich geändert hat', () => {
    const meeting = item({
      title: 'Sitzung',
      reminders: [{ minutesBefore: 15 }, { minutesBefore: 60 }],
      attendees: [{ name: 'Anna Muster', email: 'anna@example.org', status: 'accepted' }],
    })
    const draft = draftOf(meeting)

    expect(draftChanges(draft)).toEqual({ changes: {}, calendarId: null, type: null })
    expect(draftChanges({ ...draft, title: 'Runde', location: 'Saal 2' }).changes).toEqual({
      title: 'Runde',
      location: 'Saal 2',
    })
    expect(draftChanges(withStartMinute(draft, 600)).changes).toEqual({
      startMs: at(12, 10),
      endMs: at(12, 11),
    })
    expect(draftChanges({ ...draft, reminderMinutes: null }).changes).toEqual({ reminders: [] })
  })

  it('behält den Stand bekannter Teilnehmer und meldet neue als eingeladen', () => {
    const meeting = item({
      attendees: [
        { name: 'Ben Muster', email: 'ben@example.org', status: 'accepted', isOrganizer: true },
        { name: 'Anna Muster', email: 'anna@example.org', status: 'accepted' },
        { name: 'Beat Beispiel', email: 'beat@example.org', status: 'declined' },
      ],
    })
    const draft = { ...draftOf(meeting), attendees: 'Anna@example.org, cara@example.org' }

    expect(draftChanges(draft).changes).toEqual({
      attendees: [
        { name: 'Ben Muster', email: 'ben@example.org', status: 'accepted', isOrganizer: true },
        { name: 'Anna Muster', email: 'anna@example.org', status: 'accepted' },
        { name: '', email: 'cara@example.org', status: 'pending' },
      ],
    })
  })

  it('meldet einen anderen Kalender, eine andere Art und eine andere Wiederholung', () => {
    const draft = draftOf(item({ title: 'Sitzung' }))

    expect(draftChanges({ ...draft, calendarId: 'home' }).calendarId).toBe('home')
    expect(draftChanges(withType(draft, 'task', context())).type).toBe('task')
    const weekly = rule({ frequency: 'weekly', end: { kind: 'until', untilMs: at(31) } })
    expect(draftChanges({ ...draft, repeatRule: weekly }).changes).toEqual({ repeatRule: weekly })
  })

  it('meldet die Wiederholung nur, wenn sich die Regel wirklich ändert (K8.5)', () => {
    const custom = rule({ frequency: 'weekly', interval: 3, weekdays: [1, 2, 4] })
    const series = item({
      title: 'Turnen',
      startMs: at(12, 18),
      endMs: at(12, 19),
      isSeries: true,
      repeat: 'custom',
      repeatRule: custom,
    })
    const draft = draftOf(series)

    expect(draft).toMatchObject({ repeatRule: custom, isRepeatKept: false })
    expect(draftChanges(draft).changes).toEqual({})
    expect(draftChanges({ ...draft, repeatRule: null }).changes).toEqual({ repeatRule: null })
    const monthly = rule({ frequency: 'monthly', weekdayPosition: 2 })
    expect(draftChanges({ ...draft, repeatRule: monthly }).changes).toEqual({
      repeatRule: monthly,
    })
  })

  it('liest die Regel einer Vorgabe, auch wenn der Eintrag sie nur mit Namen nennt', () => {
    const series = item({
      startMs: at(12, 18),
      endMs: at(12, 19),
      isSeries: true,
      repeat: 'biweekly',
      repeatUntilMs: at(31),
    })

    expect(draftOf(series).repeatRule).toEqual(
      rule({ frequency: 'weekly', interval: 2, end: { kind: 'until', untilMs: at(31) } }),
    )
    expect(draftChanges(draftOf(series)).changes).toEqual({})
  })

  it('lässt eine Regel aus Thunderbird stehen, die der Dialog nicht abbildet', () => {
    const series = item({
      startMs: at(12, 18),
      endMs: at(12, 19),
      isSeries: true,
      repeat: 'custom',
      repeatRule: null,
    })
    const draft = draftOf(series)

    expect(draft).toMatchObject({ repeatRule: null, isRepeatKept: true })
    expect(draftChanges({ ...draft, title: 'Neu' }).changes).toEqual({ title: 'Neu' })
    // Erst der Dialog ersetzt sie
    const daily = rule({ frequency: 'daily' })
    expect(draftChanges({ ...draft, repeatRule: daily, isRepeatKept: false }).changes).toEqual({
      repeatRule: daily,
    })
  })

  it('legt einen neuen Eintrag mit seiner Regel an', () => {
    const daily = rule({ frequency: 'daily', end: { kind: 'count', count: 5 } })
    const draft = { ...newDraft('event', context()), title: 'Kurs', repeatRule: daily }

    expect(draftItem(draft)).toMatchObject({ repeatRule: daily })
    expect('repeatRule' in draftItem({ ...draft, repeatRule: null })).toBe(false)
  })

  it('legt eine unformatierte Beschreibung als Text an, eine formatierte auch als HTML', () => {
    const draft = { ...newDraft('task', context()), title: 'Belege' }
    const plain = {
      ...draft,
      descriptionHtml: '<p>Eins</p><p>Zwei</p>',
      descriptionText: 'Eins\nZwei',
    }
    const bold = { ...draft, descriptionHtml: '<p><b>Eins</b></p>', descriptionText: 'Eins' }

    expect(draftItem(plain)).toMatchObject({ descriptionText: 'Eins\nZwei' })
    expect(draftItem(plain)).not.toHaveProperty('descriptionHtml')
    expect(draftItem(bold)).toMatchObject({ descriptionHtml: '<p><b>Eins</b></p>' })
    expect(draftItem(bold)).not.toHaveProperty('descriptionText')
  })

  it('ändert die Beschreibung als Text, solange sie nicht formatiert ist', () => {
    const draft = draftOf(item({ descriptionText: 'Alt', descriptionHtml: '<p>Alt</p>' }))

    expect(
      draftChanges({ ...draft, descriptionHtml: '<p>Neu</p>', descriptionText: 'Neu' }).changes,
    ).toEqual({ descriptionText: 'Neu' })
    expect(
      draftChanges({ ...draft, descriptionHtml: '<p><i>Neu</i></p>', descriptionText: 'Neu' })
        .changes,
    ).toEqual({ descriptionHtml: '<p><i>Neu</i></p>' })
    expect(draftChanges({ ...draft, descriptionHtml: '', descriptionText: '' }).changes).toEqual({
      descriptionText: '',
    })
  })

  it('nimmt einer Beschreibung die Formatierung, wenn der User sie entfernt hat', () => {
    const draft = draftOf(item({ descriptionText: 'Alt', descriptionHtml: '<p><b>Alt</b></p>' }))

    expect(
      draftChanges({ ...draft, descriptionHtml: '<p>Alt</p>', descriptionText: 'Alt' }).changes,
    ).toEqual({ descriptionText: 'Alt' })
  })

  it('lässt eine Wiederholung nie vor dem Beginn enden', () => {
    const draft = draftOf(item({ startMs: at(14, 10), endMs: at(14, 11) }))

    const early = rule({ frequency: 'daily', end: { kind: 'until', untilMs: at(12) } })
    expect(normalized({ ...draft, repeatRule: early }, context()).repeatRule?.end).toEqual({
      kind: 'until',
      untilMs: at(14),
    })
    expect(
      normalized(withoutDate({ ...draft, type: 'task', repeatRule: early }), context()),
    ).toMatchObject({ repeatRule: null })
  })

  it('passt die Regel an einen verschobenen Beginn an (K8.5)', () => {
    // Dienstag, 12. Januar: der zweite Dienstag. Verschoben auf Mittwoch, 20.: der dritte Mittwoch
    const series = item({
      startMs: at(12, 10),
      endMs: at(12, 11),
      isSeries: true,
      repeat: 'custom',
      repeatRule: rule({ frequency: 'monthly', weekdayPosition: 2 }),
    })
    const moved = normalized(
      { ...draftOf(series), startMs: at(20, 10), endMs: at(20, 11) },
      context(),
    )

    expect(moved.repeatRule).toEqual(rule({ frequency: 'monthly', weekdayPosition: 3 }))
    expect(draftChanges(moved).changes.repeatRule).toEqual(
      rule({ frequency: 'monthly', weekdayPosition: 3 }),
    )
  })
})

describe('Ungespeicherte Änderungen (V153)', () => {
  const meeting = item({ title: 'Sitzung', startMs: at(12, 9), endMs: at(12, 10) })

  it('ein eben geöffneter Eintrag hat keine', () => {
    expect(isUnsaved(draftOf(meeting))).toBe(false)
  })

  it('jede Änderung am Eintrag zählt, auch Kalender und Art', () => {
    expect(isUnsaved({ ...draftOf(meeting), title: 'Sitzung 2' })).toBe(true)
    expect(isUnsaved({ ...draftOf(meeting), calendarId: 'home' })).toBe(true)
    expect(isUnsaved(withType(draftOf(meeting), 'task', context()))).toBe(true)
  })

  it('ein neuer Entwurf zählt, sobald etwas eingetragen ist', () => {
    const fresh = newDraft('event', context())

    expect(isUnsaved(fresh)).toBe(false)
    expect(isUnsaved({ ...fresh, title: 'Offsite' })).toBe(true)
    expect(isUnsaved({ ...fresh, location: 'Saal 2' })).toBe(true)
    expect(isUnsaved({ ...fresh, attendees: 'a@example.org' })).toBe(true)
    expect(isUnsaved({ ...fresh, descriptionText: 'Notiz' })).toBe(true)
  })
})

describe('Duplizieren (K9.5)', () => {
  it('macht aus dem Entwurf einen neuen Eintrag, ohne etwas zu ändern', () => {
    const source = item({
      id: 'sitzung',
      title: 'Sitzung',
      calendarId: 'home',
      startMs: at(14, 10),
      endMs: at(14, 11),
      location: 'Sitzungszimmer 2',
      descriptionText: 'Traktanden',
    })
    const draft = draftOf(source)

    const copy = duplicated(draft)

    expect(copy).toEqual({ ...draft, item: null })
    expect(copy.title).toBe('Sitzung')
    expect(isUnsaved(copy)).toBe(true)
    expect(draftItem(copy)).toMatchObject({
      title: 'Sitzung',
      calendarId: 'home',
      startMs: at(14, 10),
      endMs: at(14, 11),
      location: 'Sitzungszimmer 2',
    })
  })

  it('nimmt mit, was im Feld schon geändert ist', () => {
    const draft = { ...draftOf(item({ title: 'Sitzung' })), title: 'Sitzung Bau' }

    expect(duplicated(draft)).toMatchObject({ item: null, title: 'Sitzung Bau' })
  })

  it('lässt eine Regel aus Thunderbird fallen, die das Feld nicht abbildet', () => {
    const draft = { ...draftOf(item({ title: 'Sitzung' })), isRepeatKept: true }

    expect(duplicated(draft)).toMatchObject({ item: null, isRepeatKept: false, repeatRule: null })
  })
})

describe('Der Eintrag ändert sich, während das Feld offen ist', () => {
  const before = item({ title: 'Sitzung', startMs: at(14, 10), endMs: at(14, 11), location: 'A' })
  const moved = { ...before, startMs: at(15, 10), endMs: at(15, 11), lastModifiedMs: 5 }

  it('übernimmt, was der User im Feld nicht angefasst hat', () => {
    const draft = { ...draftOf(before), title: 'Sitzung, neu' }

    const fresh = rebased(draft, moved)

    expect(fresh).toMatchObject({ item: moved, title: 'Sitzung, neu', startMs: at(15, 10) })
    expect(draftChanges(fresh).changes).toEqual({ title: 'Sitzung, neu' })
  })

  it('behält, was der User im Feld geändert hat', () => {
    const draft = withStartDay(draftOf(before), at(20))

    const fresh = rebased(draft, { ...moved, location: 'B' })

    expect(fresh).toMatchObject({ startMs: at(20, 10), endMs: at(20, 11), location: 'B' })
  })

  it('lässt einen neuen Entwurf, wie er ist', () => {
    const draft = newDraft('event', context())

    expect(rebased(draft, moved)).toBe(draft)
  })

  it('gibt bei der Beschreibung der neueren Fassung von anderswo den Vorrang', () => {
    const elsewhere = {
      ...before,
      descriptionText: 'Von anderswo',
      descriptionHtml: '<p>Von anderswo</p>',
    }
    const draft = {
      ...draftOf(before),
      descriptionText: 'Von mir',
      descriptionHtml: '<p>Von mir</p>',
    }

    expect(descriptionReplaced(draft, elsewhere)).toBe(true)
    expect(rebased(draft, elsewhere)).toMatchObject({
      descriptionText: 'Von anderswo',
      descriptionHtml: '<p>Von anderswo</p>',
    })
  })

  it('behält die eigene Beschreibung, wenn sich anderswo etwas anderes geändert hat', () => {
    const draft = {
      ...draftOf(before),
      descriptionText: 'Von mir',
      descriptionHtml: '<p>Von mir</p>',
    }

    expect(descriptionReplaced(draft, moved)).toBe(false)
    expect(descriptionReplaced(draftOf(before), { ...before, descriptionText: 'Neu' })).toBe(false)
    expect(rebased(draft, moved)).toMatchObject({ descriptionText: 'Von mir', startMs: at(15, 10) })
  })
})
