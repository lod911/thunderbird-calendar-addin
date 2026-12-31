import { describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { rule } from '../calendar/repeat-rule'
import type { Attendee } from '../calendar/types'
import { DEFAULT_SETTINGS } from '../settings/settings'
import {
  continued,
  type DraftContext,
  descriptionReplaced,
  draftAsItem,
  draftChanges,
  draftItem,
  draftOf,
  draftOverlaps,
  duplicated,
  invalidAttendees,
  isBegun,
  isBegunBesidesTime,
  isChangedSince,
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

  // Umstellung in der Schweiz: 28. März und 31. Oktober 2027
  it.each([
    ['Frühling', 2, 27],
    ['Herbst', 9, 30],
  ])(
    'lässt einen Nachttermin in der Umstellungsnacht im %s um 6 Uhr enden',
    (_name, month, day) => {
      const time = (date: number, hour: number) => new Date(2027, month, date, hour).getTime()
      const night = { startMs: time(day, 22), endMs: time(day + 1, 6) }
      const before = draftOf(item({ startMs: time(day - 3, 22), endMs: time(day - 2, 6) }))
      expect(withStartDay(before, time(day, 0))).toMatchObject(night)

      const early = draftOf(item({ startMs: time(day, 14), endMs: time(day, 22) }))
      expect(withStartMinute(early, 22 * 60)).toMatchObject(night)
    },
  )

  it('behält die Dauer einer Aufgabe auch über die Umstellung', () => {
    const time = (date: number, hour: number) => new Date(2027, 2, date, hour).getTime()
    const task = draftOf(item({ type: 'task', startMs: time(24, 22), endMs: time(25, 6) }))
    const moved = withStartDay(task, time(27, 0))
    expect(moved.endMs).toBe(time(27, 22) + moved.estimateMinutes * 60_000)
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

describe('Angefangener Eintrag (E39)', () => {
  const meeting = item({ title: 'Sitzung', startMs: at(12, 9), endMs: at(12, 10) })
  const link = { messageId: 'offerte@example.com', excerpt: null }

  it('ein bestehender Eintrag ist angefangen, sobald etwas geändert ist', () => {
    const draft = draftOf(meeting)

    expect(isBegun(draft, draft)).toBe(false)
    expect(isBegun({ ...draft, location: 'Saal 2' }, draft)).toBe(true)
  })

  it('was das Add-in vorausgefüllt hat, zählt nicht: Duplikat und Eintrag aus einer Mail', () => {
    const duplicate = duplicated(draftOf(meeting))
    const fromMail = { ...newDraft('task', context()), title: 'Offerte', mail: link }

    expect(isBegun(duplicate, duplicate)).toBe(false)
    expect(isBegun(fromMail, fromMail)).toBe(false)
  })

  it('jede Eingabe an einem neuen Eintrag zählt, auch eine andere Zeit und ein geleerter Titel', () => {
    const duplicate = duplicated(draftOf(meeting))

    expect(isBegun({ ...duplicate, title: '' }, duplicate)).toBe(true)
    expect(isBegun({ ...duplicate, startMs: at(12, 8) }, duplicate)).toBe(true)
    expect(isBegun({ ...duplicate, calendarId: 'home' }, duplicate)).toBe(true)
    expect(isBegun({ ...duplicate, descriptionText: 'Notiz' }, duplicate)).toBe(true)
    expect(isBegun({ ...duplicate, repeatRule: rule() }, duplicate)).toBe(true)
  })

  it('für «Zeit finden» zählt an einem neuen Termin alles ausser den Zeitangaben', () => {
    const origin = newDraft('event', context())
    const timed = { ...origin, startMs: at(14, 10), endMs: at(14, 12) }

    expect(isBegunBesidesTime(timed, origin)).toBe(false)
    expect(isBegunBesidesTime({ ...origin, isAllDay: true }, origin)).toBe(false)
    expect(isBegunBesidesTime({ ...timed, calendarId: 'home' }, origin)).toBe(true)
    expect(isBegunBesidesTime({ ...timed, reminderMinutes: 5 }, origin)).toBe(true)
    expect(isBegunBesidesTime({ ...timed, repeatRule: rule() }, origin)).toBe(true)
    // Ein bestehender Termin verlöre seine geänderte Zeit
    const existing = draftOf(meeting)
    expect(isBegunBesidesTime({ ...existing, startMs: at(12, 8) }, existing)).toBe(true)
  })

  it('zurückgenommene Eingaben und blosse Leerzeichen zählen nicht', () => {
    const origin = { ...newDraft('event', context()), repeatRule: rule() }

    expect(isBegun({ ...origin, title: '  ', repeatRule: rule() }, origin)).toBe(false)
    // Der Editor lässt für den geleerten Text leere Absätze stehen
    expect(isBegun({ ...origin, descriptionHtml: '<p><br></p>' }, origin)).toBe(false)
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

  it('behält Beginn und Ende zusammen, auch wenn der User nur eines davon geändert hat', () => {
    const longer = withEndMinute(draftOf(before), 12 * 60)

    const fresh = rebased(longer, moved)

    expect(fresh).toMatchObject({ startMs: at(14, 10), endMs: at(14, 12), isAllDay: false })
    expect(normalized(fresh, context()).endMs).toBe(at(14, 12))
  })

  it('behält Beginn und Ende auch, wenn der Termin anderswo ganztägig wurde', () => {
    const longer = withEndMinute(draftOf(before), 12 * 60)
    const allDay = { ...before, startMs: at(15), endMs: at(16), isAllDay: true }

    expect(rebased(longer, allDay)).toMatchObject({
      startMs: at(14, 10),
      endMs: at(14, 12),
      isAllDay: false,
    })
  })

  it('behält bei einer Aufgabe mit der Zeit auch ihre Dauer', () => {
    const task = item({ type: 'task', startMs: at(14, 10), endMs: at(14, 10, 30) })
    const later = withStartMinute(draftOf(task), 11 * 60)

    expect(rebased(later, { ...task, endMs: at(14, 12) })).toMatchObject({
      startMs: at(14, 11),
      endMs: at(14, 11, 30),
      estimateMinutes: 30,
    })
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

describe('Weiterschreiben, während gespeichert wird', () => {
  const saving = { ...newDraft('event', context()), title: ' Offerte ', location: 'Bern' }
  const saved = item({
    id: 'neu',
    calendarId: 'work',
    title: 'Offerte',
    location: 'Bern',
    startMs: at(13),
    endMs: at(14),
    isAllDay: true,
    reminders: [{ minutesBefore: 30 }],
  })

  it('erkennt, ob seit Beginn des Speicherns etwas eingegeben wurde', () => {
    expect(isChangedSince(saving, saving)).toBe(false)
    expect(isChangedSince({ ...saving, location: 'Bern ' }, saving)).toBe(false)
    expect(isChangedSince({ ...saving, location: 'Biel' }, saving)).toBe(true)
  })

  it('macht aus dem Entwurf eine Änderung am gespeicherten Eintrag', () => {
    const next = continued({ ...saving, location: 'Biel' }, saving, saved)

    expect(next).toMatchObject({ item: saved, title: 'Offerte', location: 'Biel' })
    expect(draftChanges(next).changes).toEqual({ location: 'Biel' })
  })

  it('behält die Zeitangaben ganz, wenn eine davon geändert wurde', () => {
    const timed = { ...saving, isAllDay: false, startMs: at(13, 9), endMs: at(13, 10) }
    const stored = { ...saved, isAllDay: false, startMs: at(13, 9), endMs: at(13, 10) }
    const longer = withEndMinute(timed, 11 * 60)

    expect(continued(longer, timed, stored)).toMatchObject({
      startMs: at(13, 9),
      endMs: at(13, 11),
      title: 'Offerte',
    })
  })
})
