// K5.2: die Einladung aus `winmail.dat` (V43, V149, V150), im echten Thunderbird.
// Die Dateien sind erfunden und nach der Formatbeschreibung gebaut (V19); keine stammt aus
// Outlook. Keine Mail verlässt den Rechner: Was Thunderbird senden wollte, wird abgefangen.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ics, icsEvent } from '../support/ics'
import { bytesAttachment } from '../support/mail-source'
import {
  APPOINTMENT,
  fileAttachment,
  globalObjectId,
  MEETING,
  named,
  PT,
  packedRtf,
  prop,
  type TnefProp,
  tnefFile,
} from '../support/tnef'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId = ''

/** Dienstag, 13. April 2027 */
const at = (hour: number, minute = 0) => new Date(2027, 3, 13, hour, minute)
const RTF =
  "{\\rtf1\\ansi\\ansicpg1252{\\fonttbl{\\f0 Arial;}}\\f0 Bitte Unterlagen mitbringen.\\par Gr\\'fcsse, Thomas}"
/** Die Kennung, wie Outlook sie schreibt: alle Bytes als Hexzahl */
const UID =
  '040000008200E00074C5B7101A82E00800000000785634120000DB010000000000000000080000001122334455667788'

const meeting = (title: string, extra: TnefProp[] = []) =>
  tnefFile({
    messageClass: 'IPM.Microsoft Schedule.MtgReq',
    props: [
      prop(PT.unicode, 0x0037, title),
      prop(PT.time, 0x0039, new Date(Date.UTC(2027, 3, 1, 7, 15))),
      prop(PT.unicode, 0x0042, 'Thomas Beispiel'),
      prop(PT.unicode, 0x5d02, 'thomas@example.com'),
      prop(PT.binary, 0x1009, packedRtf(RTF)),
      named(APPOINTMENT, PT.time, 0x820d, at(10)),
      named(APPOINTMENT, PT.time, 0x820e, at(11, 30)),
      named(APPOINTMENT, PT.unicode, 0x8208, 'Sitzungszimmer 2'),
      ...extra,
    ],
    recipients: [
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
    ],
  })

let counter = 0
async function deliver(subject: string, winmail: Uint8Array): Promise<void> {
  counter += 1
  await client.addMail({
    messageId: `winmail-${counter}@example.com`,
    subject,
    from: 'Thomas Beispiel <thomas@example.com>',
    date: new Date(Date.now() - 3_600_000 + counter * 1000),
    body: 'Diese Mail kommt aus Outlook; die Einladung steckt im Anhang.',
    attachments: [bytesAttachment('winmail.dat', 'application/ms-tnef', winmail)],
  })
}

const said = () => client.cardTexts('.state .said')
async function show(subject: string) {
  await client.showMail(subject)
  await client.waitForCard()
}

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  calendarId = await client.createCalendar('Arbeit', '#1f6feb')
  await client.catchInvitations()
  await client.addIcs(
    calendarId,
    ics(
      icsEvent({
        uid: 'standup',
        title: 'Standup',
        startMs: at(13).getTime(),
        endMs: at(14).getTime(),
      }),
    ),
  )
  await deliver(
    'Kick-off',
    meeting('Kick-off', [named(MEETING, PT.binary, 0x0003, globalObjectId())]),
  )
  await deliver(
    'Jour fixe',
    meeting('Jour fixe', [
      named(MEETING, PT.binary, 0x0003, globalObjectId({ uid: 'jour-fixe@example.com' })),
      named(APPOINTMENT, PT.flag, 0x8223, true),
    ]),
  )
  await deliver('Kaputt', new TextEncoder().encode('Das ist kein winmail.dat, nur so benannt.'))
  await deliver(
    'Nur formatiert',
    tnefFile({ messageClass: 'IPM.Note', props: [prop(PT.unicode, 0x0037, 'Nur formatiert')] }),
  )
  await deliver(
    'Unterlagen',
    tnefFile({
      messageClass: 'IPM.Microsoft Mail.Note',
      props: [prop(PT.unicode, 0x0037, 'Unterlagen')],
      extra: [
        ...fileAttachment('Protokoll 2026.pdf', { short: 'PROTOK~1.PDF' }),
        ...fileAttachment('Bilanz.pdf'),
        ...fileAttachment('Traktanden.pdf'),
        ...fileAttachment('logo.png', { hidden: true }),
      ],
    }),
  )
  await client.openCalendarTab()
  await client.waitForElements('.tb')
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Einladung aus winmail.dat (V43, V149)', () => {
  it('zeigt dieselbe Karte, mit dem Vermerk zur Herkunft', async () => {
    await show('Kick-off')

    expect(await client.cardTexts('h3')).toEqual(['Kick-off'])
    expect(await client.cardTexts('.when span')).toEqual([
      'Di. 13. April 2027, 10:00–11:30',
      'Sitzungszimmer 2',
      'Thomas Beispiel',
    ])
    expect(await client.cardTexts('.note')).toEqual([
      'Aus winmail.dat gelesen (Einladung im Outlook-Format).',
    ])
    expect(await client.cardTexts('.note b')).toEqual(['winmail.dat'])
    expect(await client.cardTexts('.strip .sb')).toEqual(['Standup'])
    expect(await client.cardTexts('.verdict')).toEqual(['Du bist zu dieser Zeit frei.'])
    expect(await client.cardTexts('.actions button')).toEqual([
      'Zusagen',
      'Vorläufig',
      'Absagen',
      'Andere Zeit vorschlagen',
    ])
    await client.screenshot('winmail.png')
  })

  it('sagt zu: trägt ein und antwortet mit der Kennung von Outlook', async () => {
    await client.sentInvitations()

    await client.cardChoose('Arbeit')
    await client.cardPress('accepted')

    expect(await said()).toEqual([
      'Zugesagt · eingetragen in «Arbeit» · Antwort an Thomas Beispiel gesendet',
    ])
    expect(await client.sentInvitations()).toMatchObject([
      { method: 'REPLY', to: ['mailto:thomas@example.com'], uid: UID, statuses: ['ACCEPTED'] },
    ])
    const stored = (await client.storedIcs(calendarId, UID)) ?? ''
    // Der formatierte Text der Datei, ohne Formatierung; die zweite Eingeladene als freiwillig
    expect(stored.replaceAll('\r\n ', '')).toContain(
      'Bitte Unterlagen mitbringen.\\nGrüsse\\, Thomas',
    )
    expect(stored.replaceAll('\r\n ', '')).toMatch(/ROLE=OPT-PARTICIPANT[^\r\n]*anna@example\.com/)
  })

  it('zeigt beim nächsten Öffnen den Stand aus dem Kalender, nicht eine Änderung', async () => {
    await client.showMail('Nur formatiert')
    await show('Kick-off')

    expect(await said()).toEqual(['Zugesagt · eingetragen in «Arbeit»'])
    expect(await client.cardTexts('.told')).toEqual([])
  })

  it('sagt bei einer Wiederholung, dass nur der erste Termin eingetragen wird', async () => {
    await show('Jour fixe')

    expect(await client.cardTexts('.note')).toEqual([
      'Aus winmail.dat gelesen (Einladung im Outlook-Format).',
      'Diese Einladung wiederholt sich. Linus-Kalender trägt nur den ersten Termin ein.',
    ])
    await client.screenshot('winmail-wiederholung.png')
  })
})

describe('winmail.dat ohne Einladung (K8.10)', () => {
  const quietLine = async () => {
    await client.waitFor('Zeile zu winmail.dat', async () => (await client.cardTexts('.quiet'))[0])
    return client.cardTexts('.quiet')
  }

  it('sagt, dass nur die Gestaltung des Texts darin steckt', async () => {
    await client.showMail('Nur formatiert')

    expect(await quietLine()).toEqual([
      'winmail.dat enthält keine Einladung und keine Dateien, nur die Gestaltung des Texts aus Outlook.',
    ])
    expect(await client.cardTexts('.inv')).toEqual([])
    expect(await client.cardTexts('button')).toEqual([])
  })

  it('nennt die Dateien, die Outlook hineingepackt hat', async () => {
    await client.showMail('Unterlagen')

    expect(await quietLine()).toEqual([
      'winmail.dat enthält keine Einladung, aber 3 Dateien: «Protokoll 2026.pdf», «Bilanz.pdf», «Traktanden.pdf». Thunderbird kann sie nicht öffnen. Bitte den Absender, sie als gewöhnliche Anhänge zu schicken (in Outlook: Format «HTML» statt «Rich-Text»).',
    ])
    expect(await client.cardTexts('.inv')).toEqual([])
    expect(await client.cardTexts('button')).toEqual([])
    expect(await client.cardTexts('[role="alert"]')).toEqual([])
    await client.screenshot('winmail-dateien.png')
  })
})

describe('Unlesbares winmail.dat (V150)', () => {
  it('zeigt statt der Karte eine ruhige Zeile', async () => {
    await client.showMail('Kaputt')
    await client.waitFor('Zeile zu winmail.dat', async () => (await client.cardTexts('.quiet'))[0])

    expect(await client.cardTexts('.quiet')).toEqual([
      'winmail.dat liess sich nicht lesen. Ist es eine Einladung, trägst du sie über «Aufgabe / Termin» von Hand ein.',
    ])
    expect(await client.cardTexts('.inv')).toEqual([])
    expect(await client.cardTexts('button')).toEqual([])
    expect(await client.cardTexts('[role="alert"]')).toEqual([])
    await client.screenshot('winmail-unlesbar.png')
  })

  it('bleibt auch im dunklen Thunderbird ruhig', async () => {
    await client.setDark(true)
    try {
      await client.screenshot('winmail-unlesbar-dunkel.png')
    } finally {
      await client.setDark(false)
    }
  })
})
