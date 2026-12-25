import { describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import { t } from '../../../tests/support/texts'
import type { Item, Waiting } from '../calendar/types'
import { readTnef } from '../tnef/tnef'
import {
  assignAttachment,
  assignIcs,
  assignSubject,
  assignText,
  decodeWaiting,
  encodeWaiting,
  endsWaiting,
  isWaiting,
  lostRepeat,
  parseRecipients,
  waitingNames,
  waitingShort,
  waitingSince,
} from './assign'

const at = (day: number, hour = 0, minute = 0) => new Date(2027, 0, day, hour, minute).getTime()
/** 20270114T070000Z */
const utc = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '')
const NOW = at(12, 9, 40)
const task = (fields: Partial<Item> = {}): Item =>
  item({
    id: 'belege-7',
    type: 'task',
    title: 'Belege prüfen',
    startMs: at(14, 8),
    endMs: at(14, 8, 30),
    ...fields,
  })
const lines = (ics: string) => ics.split('\r\n')

describe('Empfänger (V170)', () => {
  it('trennt an Kommas und Strichpunkten und räumt Leerzeichen weg', () => {
    expect(parseRecipients(' petra@example.com ,rita@example.org; urs@example.net ')).toEqual({
      list: ['petra@example.com', 'rita@example.org', 'urs@example.net'],
      invalid: [],
    })
  })

  it('nimmt «Name <Adresse>» an, auch mit Komma im Namen in Anführungszeichen', () => {
    expect(
      parseRecipients('Petra Keller <petra@example.com>, "Beispiel, Rita" <rita@example.org>'),
    ).toEqual({
      list: ['Petra Keller <petra@example.com>', '"Beispiel, Rita" <rita@example.org>'],
      invalid: [],
    })
  })

  it('nennt, was keine Adresse ist', () => {
    expect(parseRecipients('petra@example.com, Rita, urs@, <a@b.example').invalid).toEqual([
      'Rita',
      'urs@',
      '<a@b.example',
    ])
  })

  it('führt jede Adresse nur einmal, ohne Rücksicht auf Gross und Klein', () => {
    expect(parseRecipients('petra@example.com, Petra <PETRA@example.com>').list).toEqual([
      'petra@example.com',
    ])
  })

  it('kennt die leere Eingabe', () => {
    expect(parseRecipients('  ,; ')).toEqual({ list: [], invalid: [] })
  })
})

describe('Betreff und lesbarer Text (V170)', () => {
  it('nennt im Betreff «Aufgabe: Titel»', () => {
    expect(assignSubject(task(), t)).toBe('Aufgabe: Belege prüfen')
  })

  it('schreibt Titel, Fällig mit Jahr und die eigene Notiz', () => {
    const text = assignText(task({ descriptionText: 'Bitte bis Mittag.\nDanke!' }), t)

    expect(text).toBe(
      'Titel: Belege prüfen\nFällig: Do. 14. Januar 2027, 08:00\n\nBitte bis Mittag.\nDanke!\n',
    )
  })

  it('lässt «Fällig» bei einer ungeplanten Aufgabe weg und die Notiz, wenn es keine gibt', () => {
    expect(assignText(task({ startMs: null, endMs: null }), t)).toBe('Titel: Belege prüfen\n')
  })

  it('nennt eine Wiederholung', () => {
    expect(assignText(task({ repeat: 'weekly', isSeries: true }), t)).toBe(
      'Titel: Belege prüfen\nFällig: Do. 14. Januar 2027, 08:00\nWiederholung: Wöchentlich\n',
    )
  })

  it('schreibt den Auszug der Mail nicht in den Text', () => {
    const withMail = task({
      mail: {
        messageId: 'offerte-17@example.com',
        excerpt: {
          from: 'Petra Keller <petra@example.com>',
          sentMs: at(11),
          subject: 'Offerte',
          text: 'Geheimer Auszug',
          attachments: [],
        },
      },
    })

    expect(assignText(withMail, t)).not.toContain('Geheimer Auszug')
  })
})

describe('Die Aufgabe als Datei (V171)', () => {
  it('ist ein Kalender mit einer Aufgabe, ohne Methode', () => {
    const ics = assignIcs(task(), NOW)

    expect(lines(ics)).toEqual([
      'BEGIN:VCALENDAR',
      'PRODID:-//Linus-Kalender//Aufgabe//DE',
      'VERSION:2.0',
      'BEGIN:VTODO',
      'UID:belege-7',
      `DTSTAMP:${utc(NOW)}`,
      'SUMMARY:Belege prüfen',
      `DTSTART:${utc(at(14, 8))}`,
      `DUE:${utc(at(14, 8, 30))}`,
      'END:VTODO',
      'END:VCALENDAR',
      '',
    ])
    expect(ics).not.toContain('METHOD')
  })

  it('nennt bei einer Aufgabe ohne Dauer nur «Fällig»', () => {
    const ics = assignIcs(task({ endMs: at(14, 8) }), NOW)

    expect(ics).toContain(`DUE:${utc(at(14, 8))}`)
    expect(ics).not.toContain('DTSTART')
  })

  it('schreibt ganztägig als Datum; fällig ist der letzte Tag', () => {
    const ics = assignIcs(task({ isAllDay: true, startMs: at(14), endMs: at(16) }), NOW)

    expect(ics).toContain('DTSTART;VALUE=DATE:20270114')
    expect(ics).toContain('DUE;VALUE=DATE:20270115')
  })

  it('schreibt bei einem einzelnen ganzen Tag nur «Fällig»', () => {
    const ics = assignIcs(task({ isAllDay: true, startMs: at(14), endMs: at(15) }), NOW)

    expect(ics).toContain('DUE;VALUE=DATE:20270114')
    expect(ics).not.toContain('DTSTART')
  })

  it('lässt beides bei einer ungeplanten Aufgabe weg', () => {
    const ics = assignIcs(task({ startMs: null, endMs: null }), NOW)

    expect(ics).not.toContain('DTSTART')
    expect(ics).not.toContain('DUE')
  })

  it.each([
    ['daily', 'RRULE:FREQ=DAILY'],
    ['weekly', 'RRULE:FREQ=WEEKLY'],
    ['biweekly', 'RRULE:FREQ=WEEKLY;INTERVAL=2'],
    ['monthly', 'RRULE:FREQ=MONTHLY'],
    ['yearly', 'RRULE:FREQ=YEARLY'],
  ] as const)('schreibt die Wiederholung «%s»', (repeat, rule) => {
    expect(lines(assignIcs(task({ repeat, isSeries: true }), NOW))).toContain(rule)
  })

  it('schreibt das Ende der Wiederholung: bis zum Schluss des letzten Tages', () => {
    const ics = assignIcs(task({ repeat: 'weekly', repeatUntilMs: at(28) }), NOW)

    expect(lines(ics)).toContain(`RRULE:FREQ=WEEKLY;UNTIL=${utc(at(29) - 1000)}`)
  })

  it('schreibt das Ende bei ganztägigen Aufgaben als Datum', () => {
    const ics = assignIcs(
      task({
        isAllDay: true,
        startMs: at(14),
        endMs: at(15),
        repeat: 'daily',
        repeatUntilMs: at(28),
      }),
      NOW,
    )

    expect(lines(ics)).toContain('RRULE:FREQ=DAILY;UNTIL=20270128')
  })

  it('schreibt keine Regel, wenn sie sich nicht einfach sagen lässt', () => {
    expect(assignIcs(task({ repeat: 'custom', isSeries: true }), NOW)).not.toContain('RRULE')
  })

  it('schreibt die eigene Notiz, maskiert und umbrochen', () => {
    const note = `Erste Zeile; mit Komma, und\nzweiter Zeile. ${'ä'.repeat(60)}`
    const ics = assignIcs(task({ descriptionText: note }), NOW)

    expect(ics).toContain('DESCRIPTION:Erste Zeile\\; mit Komma\\, und\\nzweiter Zeile. ')
    expect(lines(ics).every((line) => new TextEncoder().encode(line).length <= 75)).toBe(true)
    expect(ics.replace(/\r\n /g, '')).toContain('ä'.repeat(60))
  })

  it('lässt Auszug, Mailverweis, Erinnerung, Ort, Eingeladene und eigene Angaben weg', () => {
    const full = task({
      location: 'Seestrasse 12',
      reminders: [{ minutesBefore: 30 } as Item['reminders'][number]],
      mail: {
        messageId: 'offerte-17@example.com',
        excerpt: {
          from: 'Petra Keller <petra@example.com>',
          sentMs: at(11),
          subject: 'Offerte',
          text: 'Geheimer Auszug',
          attachments: [],
        },
      },
      waiting: { to: ['rita@example.org'], sinceMs: NOW, form: 'ics' },
    })

    const ics = assignIcs(full, NOW)

    expect(ics).not.toMatch(/X-LINUS|VALARM|Geheimer|offerte-17|LOCATION|ATTENDEE|rita@/)
  })

  it('macht aus Steuerzeichen im Titel keine eigene Zeile', () => {
    const ics = assignIcs(task({ title: 'Titel\r\nBEGIN:VEVENT' }), NOW)

    expect(lines(ics).filter((line) => line.startsWith('BEGIN:'))).toEqual([
      'BEGIN:VCALENDAR',
      'BEGIN:VTODO',
    ])
  })
})

describe('Der Anhang der Mail (V171)', () => {
  const to = ['Erika Muster <erika@example.org>']

  it('ist in der lesbaren Form die Aufgabe im Kalenderformat', () => {
    expect(assignAttachment(task(), { to, form: 'ics' }, NOW, t)).toEqual({
      name: 'Aufgabe.ics',
      type: 'text/calendar',
      content: assignIcs(task(), NOW),
    })
  })

  it('ist im Outlook-Format die Datei winmail.dat mit der Aufgabenanfrage', () => {
    const file = assignAttachment(task(), { to, form: 'outlook' }, NOW, t)

    expect(file).toMatchObject({ name: 'winmail.dat', type: 'application/ms-tnef' })
    const read = readTnef(file.content as Uint8Array)
    expect(read?.messageClass).toBe('IPM.TaskRequest')
    expect(read?.attachments[0]?.embedded?.messageClass).toBe('IPM.Task')
  })
})

describe('«wartet auf …» (V172)', () => {
  const waiting: Waiting = {
    to: ['Petra Keller <petra@example.com>', 'rita@example.org'],
    sinceMs: at(14, 10, 5),
    form: 'ics',
  }

  it('nennt Namen, sonst die Adresse', () => {
    expect(waitingNames(waiting)).toBe('Petra Keller, rita@example.org')
    expect(waitingShort(waiting, t)).toBe('wartet auf Petra Keller, rita@example.org')
  })

  it('sagt im Feld, seit wann', () => {
    expect(waitingSince({ ...waiting, to: ['Petra Keller <petra@example.com>'] }, t)).toBe(
      'Wartet auf Petra Keller seit Do. 14. Januar.',
    )
  })

  it('gilt nur für eine offene Aufgabe', () => {
    expect(isWaiting(task({ waiting }))).toBe(true)
    expect(isWaiting(task({ waiting, isCompleted: true }))).toBe(false)
    expect(isWaiting(task())).toBe(false)
  })

  it('endet mit dem Abhaken mit; bei einer Serie bleibt es für die weiteren Vorkommen', () => {
    const waitingTask = task({ waiting })

    expect(endsWaiting(waitingTask, { isCompleted: true })).toEqual({
      isCompleted: true,
      waiting: null,
    })
    expect(endsWaiting(waitingTask, { title: 'Neu' })).toEqual({ title: 'Neu' })
    expect(endsWaiting(task(), { isCompleted: true })).toEqual({ isCompleted: true })
    expect(endsWaiting({ ...waitingTask, isCompleted: true }, { isCompleted: false })).toEqual({
      isCompleted: false,
    })
    const occurrence = task({ waiting, isSeries: true, recurrenceId: 'r1' })
    expect(endsWaiting(occurrence, { isCompleted: true })).toEqual({ isCompleted: true })
  })

  it('sagt, welche Wiederholung in welcher Form verloren geht', () => {
    expect(lostRepeat(task(), 'ics', t)).toBeNull()
    expect(lostRepeat(task({ repeat: 'weekly' }), 'ics', t)).toBeNull()
    expect(lostRepeat(task({ repeat: 'custom' }), 'ics', t)).toBe(
      'Die Wiederholung dieser Aufgabe hat eine eigene Regel; sie steht nicht in der Datei.',
    )
    expect(lostRepeat(task(), 'outlook', t)).toBeNull()
    expect(lostRepeat(task({ repeat: 'weekly' }), 'outlook', t)).toBe(
      'Die Wiederholung steht nicht in der Aufgabenanfrage.',
    )
  })

  it('übersteht das Speichern als eine Zeile ohne Sonderzeichen', () => {
    const stored = encodeWaiting(waiting)

    expect(stored).toMatch(/^[A-Za-z0-9%._~!'()*-]+$/)
    expect(decodeWaiting(stored)).toEqual(waiting)
    expect(encodeWaiting(null)).toBe('')
  })

  it.each([
    [''],
    ['kein JSON'],
    [encodeURIComponent('{"to":"x","sinceMs":1,"form":"ics"}')],
    [encodeURIComponent('{"to":[],"sinceMs":1,"form":"ics"}')],
    [encodeURIComponent('{"to":["a@b.example"],"sinceMs":"1","form":"ics"}')],
    [encodeURIComponent('{"to":["a@b.example"],"sinceMs":1,"form":"fax"}')],
    ['%E0%A4%A'],
  ])('liest Unlesbares (%s) als «wartet nicht»', (stored) => {
    expect(decodeWaiting(stored)).toBeNull()
  })
})
