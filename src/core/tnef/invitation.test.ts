import { describe, expect, it } from 'vitest'
import {
  APPOINTMENT,
  ATT,
  fileAttachment,
  globalObjectId,
  MEETING,
  named,
  PT,
  packedRtf,
  prop,
  type TnefProp,
  tnefFile,
} from '../../../tests/support/tnef'
import { type MailFacts, type TnefInvitation, tnefIcs, tnefInvitation } from './invitation'

const REQUEST = 'IPM.Microsoft Schedule.MtgReq'
const start = new Date(Date.UTC(2027, 3, 13, 8, 0))
const end = new Date(Date.UTC(2027, 3, 13, 9, 30))
const sent = new Date(Date.UTC(2027, 3, 1, 7, 15))

const mail: MailFacts = {
  subject: 'Betreff der Mail',
  sender: 'Rita Absender <rita.absender@example.com>',
  recipients: ['Ben Muster <ben.muster@example.com>', 'carla@example.com'],
  dateMs: Date.UTC(2027, 3, 1, 7, 20),
}

/** Was Outlook einer Einladung mitgibt */
const meeting = (extra: TnefProp[] = []): TnefProp[] => [
  prop(PT.unicode, 0x0037, 'Workshop'),
  prop(PT.time, 0x0039, sent),
  prop(PT.unicode, 0x0042, 'Rita Beispiel'),
  prop(PT.unicode, 0x5d02, 'rita@example.com'),
  prop(PT.unicode, 0x1000, 'Bitte vorbereiten.'),
  named(APPOINTMENT, PT.time, 0x820d, start),
  named(APPOINTMENT, PT.time, 0x820e, end),
  named(APPOINTMENT, PT.unicode, 0x8208, 'Raum 4'),
  named(APPOINTMENT, PT.long, 0x8201, 2),
  named(MEETING, PT.binary, 0x0003, globalObjectId({ uid: 'workshop-1@example.com' })),
  ...extra,
]
const recipients = [
  [
    prop(PT.unicode, 0x3001, 'Ben Muster'),
    prop(PT.unicode, 0x39fe, 'ben.muster@example.com'),
    prop(PT.long, 0x0c15, 1),
  ],
  [
    prop(PT.unicode, 0x3001, 'Anna Beispiel'),
    prop(PT.unicode, 0x39fe, 'anna@example.com'),
    prop(PT.long, 0x0c15, 2),
  ],
]

function read(parts: Parameters<typeof tnefFile>[0], facts = mail): TnefInvitation {
  const result = tnefInvitation(tnefFile(parts), facts)
  if (result.kind !== 'invitation') throw new Error(`Keine Einladung: ${result.kind}`)
  return result.invitation
}

describe('Einladung aus winmail.dat (V149)', () => {
  it('liest alle Angaben einer Einladung', () => {
    expect(read({ messageClass: REQUEST, props: meeting(), recipients })).toEqual({
      method: 'REQUEST',
      answer: null,
      uid: 'workshop-1@example.com',
      sequence: 2,
      title: 'Workshop',
      startMs: start.getTime(),
      endMs: end.getTime(),
      isAllDay: false,
      location: 'Raum 4',
      text: 'Bitte vorbereiten.',
      organizer: { name: 'Rita Beispiel', email: 'rita@example.com' },
      attendees: [
        { name: 'Ben Muster', email: 'ben.muster@example.com', isOptional: false },
        { name: 'Anna Beispiel', email: 'anna@example.com', isOptional: true },
      ],
      stampMs: sent.getTime(),
      isRecurring: false,
    })
  })

  it.each([
    ['IPM.Microsoft Schedule.MtgReq', 'REQUEST', null],
    ['IPM.Schedule.Meeting.Request', 'REQUEST', null],
    ['ipm.microsoft schedule.mtgcncl', 'CANCEL', null],
    ['IPM.Schedule.Meeting.Canceled', 'CANCEL', null],
    ['IPM.Microsoft Schedule.MtgRespP', 'REPLY', 'ACCEPTED'],
    ['IPM.Schedule.Meeting.Resp.Pos', 'REPLY', 'ACCEPTED'],
    ['IPM.Microsoft Schedule.MtgRespN', 'REPLY', 'DECLINED'],
    ['IPM.Schedule.Meeting.Resp.Neg', 'REPLY', 'DECLINED'],
    ['IPM.Microsoft Schedule.MtgRespA', 'REPLY', 'TENTATIVE'],
    ['IPM.Schedule.Meeting.Resp.Tent', 'REPLY', 'TENTATIVE'],
  ] as const)('erkennt die Art «%s»', (messageClass, method, answer) => {
    expect(read({ messageClass, props: meeting() })).toMatchObject({ method, answer })
  })

  it('nimmt die Art auch aus den Angaben, wenn die Zeile fehlt', () => {
    const props = [prop(PT.unicode, 0x001a, 'IPM.Schedule.Meeting.Request'), ...meeting()]

    expect(read({ props }).method).toBe('REQUEST')
  })

  it('findet in einem winmail.dat ohne Einladung keine und nennt die Dateien darin', () => {
    const note = tnefFile({ messageClass: 'IPM.Note', props: [prop(PT.unicode, 0x0037, 'Hallo')] })
    const files = tnefFile({ messageClass: 'IPM.Note', extra: fileAttachment('Bilanz.pdf') })

    expect(tnefInvitation(note, mail)).toEqual({ kind: 'none', files: [] })
    expect(tnefInvitation(tnefFile({}), mail)).toEqual({ kind: 'none', files: [] })
    expect(tnefInvitation(files, mail)).toEqual({ kind: 'none', files: ['Bilanz.pdf'] })
  })

  it('nimmt Beginn und Ende sonst aus den allgemeinen Angaben oder der Dauer', () => {
    const base = meeting().filter((each) => each.guid !== APPOINTMENT)
    const general = read({
      messageClass: REQUEST,
      props: [...base, prop(PT.time, 0x0060, start), prop(PT.time, 0x0061, end)],
    })
    const withDuration = read({
      messageClass: REQUEST,
      props: [
        ...base,
        named(APPOINTMENT, PT.time, 0x820d, start),
        named(APPOINTMENT, PT.long, 0x8213, 45),
      ],
    })

    expect(general).toMatchObject({ startMs: start.getTime(), endMs: end.getTime(), location: '' })
    expect(withDuration.endMs).toBe(start.getTime() + 45 * 60_000)
  })

  it('erkennt einen ganztägigen Termin', () => {
    const props = meeting([named(APPOINTMENT, PT.flag, 0x8215, true)])

    expect(read({ messageClass: REQUEST, props }).isAllDay).toBe(true)
  })

  it('merkt, ob sich der Termin wiederholt', () => {
    const cases = [
      [named(APPOINTMENT, PT.flag, 0x8223, true)],
      [named(MEETING, PT.flag, 0x0005, true)],
      [named(APPOINTMENT, PT.long, 0x8231, 2)],
      [named(APPOINTMENT, PT.binary, 0x8216, Uint8Array.of(4, 0x30, 4, 0x30))],
    ]

    for (const extra of cases) {
      expect(read({ messageClass: REQUEST, props: meeting(extra) }).isRecurring).toBe(true)
    }
    expect(
      read({ messageClass: REQUEST, props: meeting([named(APPOINTMENT, PT.long, 0x8231, 0)]) })
        .isRecurring,
    ).toBe(false)
  })
})

describe('Organisator und Eingeladene (V149)', () => {
  const without = (...ids: number[]) => meeting().filter((each) => !ids.includes(each.id))

  it('nimmt den Absender der Mail, wenn die Datei keine Adresse des Organisators hat', () => {
    const invitation = read({ messageClass: REQUEST, props: without(0x5d02) })

    // Der Name aus der Datei bleibt; die Adresse kommt aus der Mail
    expect(invitation.organizer).toEqual({
      name: 'Rita Beispiel',
      email: 'rita.absender@example.com',
    })
    expect(read({ messageClass: REQUEST, props: without(0x5d02, 0x0042) }).organizer).toEqual({
      name: 'Rita Absender',
      email: 'rita.absender@example.com',
    })
  })

  it('nimmt keine Adresse, die keine Mailadresse ist (Verzeichnis von Exchange)', () => {
    const props = [
      ...without(0x5d02),
      prop(PT.unicode, 0x0064, 'EX'),
      prop(PT.unicode, 0x0065, '/O=FIRMA/OU=GRUPPE/CN=RECIPIENTS/CN=RITA'),
    ]

    expect(read({ messageClass: REQUEST, props }).organizer?.email).toBe(
      'rita.absender@example.com',
    )
  })

  it('kennt die weiteren Stellen, an denen die Adresse des Organisators stehen kann', () => {
    const base = without(0x5d02)
    const smtp = [prop(PT.unicode, 0x0064, 'SMTP'), prop(PT.unicode, 0x0065, 'r1@example.com')]
    const sender = [prop(PT.unicode, 0x5d01, 'r2@example.com')]

    expect(read({ messageClass: REQUEST, props: [...base, ...smtp] }).organizer?.email).toBe(
      'r1@example.com',
    )
    expect(read({ messageClass: REQUEST, props: [...base, ...sender] }).organizer?.email).toBe(
      'r2@example.com',
    )
  })

  it('nimmt die Empfänger der Mail, wenn die Datei keine Eingeladenen nennt', () => {
    expect(read({ messageClass: REQUEST, props: meeting() }).attendees).toEqual([
      { name: 'Ben Muster', email: 'ben.muster@example.com', isOptional: false },
      { name: '', email: 'carla@example.com', isOptional: false },
    ])
  })

  it('übergeht Eingeladene ohne Mailadresse und Räume', () => {
    const table = [
      ...recipients,
      [prop(PT.unicode, 0x3001, 'Ohne Adresse'), prop(PT.unicode, 0x3003, '/O=FIRMA/CN=X')],
      [
        prop(PT.unicode, 0x3001, 'Sitzungszimmer'),
        prop(PT.unicode, 0x39fe, 'zimmer@example.com'),
        prop(PT.long, 0x0c15, 3),
      ],
      [prop(PT.unicode, 0x3001, 'Dora'), prop(PT.unicode, 0x3003, 'Dora@Example.com')],
    ]

    expect(
      read({ messageClass: REQUEST, props: meeting(), recipients: table }).attendees.map(
        (each) => each.email,
      ),
    ).toEqual(['ben.muster@example.com', 'anna@example.com', 'dora@example.com'])
  })

  it('führt bei einer Antwort den Absender als den, der geantwortet hat', () => {
    const reply = read({ messageClass: 'IPM.Microsoft Schedule.MtgRespP', props: meeting() })

    expect(reply.attendees).toEqual([
      { name: 'Rita Beispiel', email: 'rita@example.com', isOptional: false },
    ])
    // Organisator ist, wer die Antwort bekommt
    expect(reply.organizer).toEqual({ name: 'Ben Muster', email: 'ben.muster@example.com' })
  })
})

describe('Text, Kennung und Stand (V149)', () => {
  const without = (...ids: number[]) => meeting().filter((each) => !ids.includes(each.id))

  it('nimmt ohne Textfassung den formatierten Text, ohne Formatierung', () => {
    const rtf = "{\\rtf1\\ansi\\ansicpg1252{\\fonttbl{\\f0 Arial;}}Gr\\'fcezi\\par Bis bald}"
    const props = [...without(0x1000), prop(PT.binary, 0x1009, packedRtf(rtf))]

    expect(read({ messageClass: REQUEST, props }).text).toBe('Grüezi\nBis bald')
    expect(read({ messageClass: REQUEST, props: without(0x1000) }).text).toBe('')
  })

  it('nimmt den Betreff ohne Vorsatz', () => {
    const props = [
      ...without(0x0037),
      prop(PT.unicode, 0x0037, 'Abgesagt: Workshop'),
      prop(PT.unicode, 0x003d, 'Abgesagt: '),
    ]

    expect(read({ messageClass: 'IPM.Microsoft Schedule.MtgCncl', props }).title).toBe('Workshop')
    expect(read({ messageClass: REQUEST, props: without(0x0037) }).title).toBe('Betreff der Mail')
  })

  it('bildet die Kennung von Outlook so, dass Outlook die Antwort zuordnet', () => {
    const own = globalObjectId({ instance: { year: 2027, month: 4, day: 13 } })
    const props = [...meeting().filter((each) => each.guid !== MEETING)]
    const invitation = read({
      messageClass: REQUEST,
      props: [...props, named(MEETING, PT.binary, 0x0003, own)],
    })

    // Alle Bytes als Hexzahl, der Tag des einzelnen Vorkommens auf null gesetzt
    expect(invitation.uid).toBe(
      '040000008200E00074C5B7101A82E00800000000785634120000DB0100000000000000000800000011223344' +
        '55667788',
    )
  })

  it('nimmt sonst die bereinigte Kennung oder bildet eine, die gleich bleibt', () => {
    const base = meeting().filter((each) => each.guid !== MEETING)
    const clean = read({
      messageClass: REQUEST,
      props: [...base, named(MEETING, PT.binary, 0x0023, globalObjectId({ uid: 'sauber' }))],
    })
    const none = () => read({ messageClass: REQUEST, props: base }).uid

    expect(clean.uid).toBe('sauber')
    expect(none()).toMatch(/^winmail-\d+-\d+@linus-kalender$/)
    expect(none()).toBe(none())
  })

  it('nimmt als Stand das Sendedatum, sonst das Datum der Mail', () => {
    expect(read({ messageClass: REQUEST, props: without(0x0039) }).stampMs).toBe(mail.dateMs)
  })
})

describe('Unlesbares winmail.dat (V150)', () => {
  const whole = tnefFile({ messageClass: REQUEST, props: meeting(), recipients })

  it('meldet, was kein winmail.dat ist', () => {
    expect(tnefInvitation(new TextEncoder().encode('irgendwas'), mail)).toEqual({
      kind: 'unreadable',
    })
  })

  it('meldet eine Einladung ohne Beginn', () => {
    const props = meeting().filter((each) => each.id !== 0x820d)

    expect(tnefInvitation(tnefFile({ messageClass: REQUEST, props }), mail)).toEqual({
      kind: 'unreadable',
    })
  })

  it('meldet eine Datei, die vor der Art der Nachricht abbricht', () => {
    expect(tnefInvitation(whole.slice(0, 20), mail)).toEqual({ kind: 'unreadable' })
  })

  it('liest eine Einladung, der nur der Schluss fehlt', () => {
    const cut = tnefFile({
      messageClass: REQUEST,
      props: meeting(),
      extra: [{ id: ATT.body, data: new Uint8Array(500) }],
    })

    expect(tnefInvitation(cut.slice(0, cut.length - 300), mail).kind).toBe('invitation')
  })

  it('endet bei jedem Inhalt, ohne zu werfen', () => {
    let seed = 4711
    const random = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fff_ffff
      return seed
    }
    for (let round = 0; round < 400; round += 1) {
      const noisy = whole.slice()
      for (let change = 0; change < 1 + (round % 8); change += 1) {
        noisy[6 + (random() % (noisy.length - 6))] = random() & 0xff
      }
      expect(() => {
        const result = tnefInvitation(noisy, mail)
        if (result.kind === 'invitation') tnefIcs(result.invitation)
      }).not.toThrow()
    }
  })
})

describe('Einladung aus winmail.dat als Kalendertext', () => {
  const invitation = (fields: Partial<TnefInvitation> = {}): TnefInvitation => ({
    ...read({ messageClass: REQUEST, props: meeting(), recipients }),
    ...fields,
  })

  it('schreibt die Einladung so, dass sie denselben Weg geht wie jede andere (V146)', () => {
    expect(tnefIcs(invitation()).split('\r\n')).toEqual([
      'BEGIN:VCALENDAR',
      'PRODID:-//Linus-Kalender//winmail.dat//DE',
      'VERSION:2.0',
      'METHOD:REQUEST',
      'BEGIN:VEVENT',
      'UID:workshop-1@example.com',
      'SEQUENCE:2',
      'DTSTAMP:20270401T071500Z',
      'DTSTART:20270413T080000Z',
      'DTEND:20270413T093000Z',
      'SUMMARY:Workshop',
      'LOCATION:Raum 4',
      'DESCRIPTION:Bitte vorbereiten.',
      'ORGANIZER;CN="Rita Beispiel":mailto:rita@example.com',
      'ATTENDEE;CN="Ben Muster";ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=',
      ' TRUE:mailto:ben.muster@example.com',
      'ATTENDEE;CN="Anna Beispiel";ROLE=OPT-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RS',
      ' VP=TRUE:mailto:anna@example.com',
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ])
  })

  it('schreibt denselben Text, so oft man fragt', () => {
    expect(tnefIcs(invitation())).toBe(tnefIcs(invitation()))
  })

  it('schreibt Absage und Antwort', () => {
    const cancel = tnefIcs(invitation({ method: 'CANCEL' }))
    const reply = tnefIcs(
      invitation({
        method: 'REPLY',
        answer: 'TENTATIVE',
        organizer: { name: 'Ben Muster', email: 'ben.muster@example.com' },
        attendees: [{ name: 'Rita Beispiel', email: 'rita@example.com', isOptional: false }],
      }),
    )

    expect(cancel).toContain('METHOD:CANCEL\r\n')
    expect(cancel).toContain('STATUS:CANCELLED\r\n')
    expect(reply).toContain('METHOD:REPLY\r\n')
    expect(reply).toContain('ORGANIZER;CN="Ben Muster":mailto:ben.muster@example.com\r\n')
    expect(reply).toContain(
      'ATTENDEE;CN="Rita Beispiel";ROLE=REQ-PARTICIPANT;PARTSTAT=TENTATIVE;RSVP=\r\n FALSE:mailto:rita@example.com\r\n',
    )
    expect(reply).not.toContain('STATUS:')
  })

  it('schreibt einen ganztägigen Termin mit Tagen, auch wenn der Absender anderswo sitzt', () => {
    // Mitternacht eine Stunde weiter östlich: hier 23:00 am Vortag
    const fromEast = new Date(2027, 3, 12, 23, 0).getTime()
    const ics = tnefIcs(
      invitation({
        isAllDay: true,
        startMs: fromEast,
        endMs: fromEast + 2 * 86_400_000,
      }),
    )

    expect(ics).toContain('DTSTART;VALUE=DATE:20270413\r\n')
    expect(ics).toContain('DTEND;VALUE=DATE:20270415\r\n')
  })

  it('gibt einem ganztägigen Termin mindestens einen Tag', () => {
    const midnight = new Date(2027, 3, 13).getTime()
    const ics = tnefIcs(invitation({ isAllDay: true, startMs: midnight, endMs: midnight }))

    expect(ics).toContain('DTSTART;VALUE=DATE:20270413\r\n')
    expect(ics).toContain('DTEND;VALUE=DATE:20270414\r\n')
  })

  it('maskiert Text und lässt nichts aus der Datei eine eigene Zeile beginnen', () => {
    const ics = tnefIcs(
      invitation({
        title: 'Plan; A, B \\ C',
        text: 'Zeile 1\r\nZeile 2\nEND:VEVENT',
        location: 'Raum\r\nATTENDEE:mailto:fremd@example.com',
        uid: 'a\r\nMETHOD:CANCEL',
        organizer: { name: 'Rita "die\r\nErste"; Beispiel', email: 'rita@example.com' },
      }),
    )
    const lines = ics.split('\r\n')

    expect(lines).toContain('SUMMARY:Plan\\; A\\, B \\\\ C')
    expect(lines).toContain('DESCRIPTION:Zeile 1\\nZeile 2\\nEND:VEVENT')
    expect(lines).toContain('LOCATION:Raum\\nATTENDEE:mailto:fremd@example.com')
    expect(lines).toContain('UID:a\\nMETHOD:CANCEL')
    expect(lines).toContain('ORGANIZER;CN="Rita die Erste; Beispiel":mailto:rita@example.com')
    expect(lines.filter((line) => line.startsWith('METHOD:'))).toEqual(['METHOD:REQUEST'])
    expect(lines.filter((line) => line.startsWith('END:VEVENT'))).toHaveLength(1)
  })

  it('bricht lange Zeilen um, ohne ein Zeichen zu zerteilen', () => {
    const ics = tnefIcs(invitation({ title: `${'ä'.repeat(70)}😀${'b'.repeat(80)}` }))
    const lines = ics.split('\r\n')

    expect(lines.every((line) => [...line].length <= 73)).toBe(true)
    expect(ics.replaceAll('\r\n ', '')).toContain(`SUMMARY:${'ä'.repeat(70)}😀${'b'.repeat(80)}`)
  })
})
