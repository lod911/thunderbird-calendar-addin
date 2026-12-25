import { describe, expect, it } from 'vitest'
import { calendar, item } from '../../tests/support/items'
import { t } from '../../tests/support/texts'
import {
  APPOINTMENT,
  fileAttachment,
  globalObjectId,
  MEETING,
  named,
  PT,
  prop,
  type TnefProp,
  tnefFile,
} from '../../tests/support/tnef'
import type { Invitation } from '../core/invitation/types'
import { DEFAULT_SETTINGS } from '../core/settings/settings'
import { answerCard, findSource, type InvitationApi, registerCardScript } from './invitation'

const ICS = 'BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nEND:VCALENDAR'
const at = (hour: number) => new Date(2027, 3, 13, hour).getTime()
const MAIL = {
  id: 7,
  headerMessageId: 'einladung@example.com',
  author: 'Rita Beispiel <rita@example.com>',
  subject: 'Workshop',
  recipients: ['Ben Muster <ben.muster@example.com>'],
  ccList: ['carla@example.com'],
  date: new Date(Date.UTC(2027, 3, 1, 7, 20)),
}
const WINMAIL = { name: 'winmail.dat', contentType: 'application/ms-tnef', partName: '1.2' }

/** Ein erfundenes `winmail.dat` mit einer Einladung von 10 bis 11 Uhr */
const winmailBytes = (extra: TnefProp[] = []) =>
  tnefFile({
    messageClass: 'IPM.Microsoft Schedule.MtgReq',
    props: [
      prop(PT.unicode, 0x0037, 'Workshop'),
      prop(PT.time, 0x0039, new Date(Date.UTC(2027, 3, 1, 7, 15))),
      named(APPOINTMENT, PT.time, 0x820d, new Date(at(10))),
      named(APPOINTMENT, PT.time, 0x820e, new Date(at(11))),
      named(MEETING, PT.binary, 0x0003, globalObjectId({ uid: 'workshop-1@example.com' })),
      ...extra,
    ],
  })

function invitation(fields: Partial<Invitation> = {}): Invitation {
  return {
    method: 'request',
    state: 'new',
    item: item({
      id: 'workshop',
      calendarId: '',
      title: 'Workshop',
      startMs: at(10),
      endMs: at(11),
    }),
    organizer: { name: 'Rita Beispiel', email: 'rita@example.com' },
    isInvited: true,
    replier: null,
    existing: null,
    selfNotifying: [],
    ...fields,
  }
}

interface Fake {
  mail?: typeof MAIL | null
  inline?: { contentType: string; content: string }[]
  files?: { name: string; contentType: string; partName: string; size: number }[]
  fileText?: string
  fileBytes?: Uint8Array
  /** Je Teil der Mail ein eigener Inhalt; sonst gilt `fileBytes` */
  bytesByPart?: Record<string, Uint8Array>
  read?: Invitation | Error
  answer?: { isSent: boolean; reason?: string } | Error
}

function fakeApi(fake: Fake = {}) {
  const log: unknown[][] = []
  const failing = <T>(value: T | Error): T => {
    if (value instanceof Error) throw value
    return value
  }
  const api: InvitationApi = {
    displayedMail: async (tabId) => {
      log.push(['displayedMail', tabId])
      return fake.mail === undefined ? MAIL : fake.mail
    },
    inlineParts: async () => fake.inline ?? [{ contentType: 'text/calendar', content: ICS }],
    attachments: async () => fake.files ?? [],
    attachmentText: async (messageId, partName) => {
      log.push(['attachmentText', messageId, partName])
      return fake.fileText ?? ICS
    },
    attachmentBytes: async (messageId, partName) => {
      log.push(['attachmentBytes', messageId, partName])
      return fake.bytesByPart?.[partName] ?? fake.fileBytes ?? new Uint8Array()
    },
    readInvitation: async (messageId, ics) => {
      log.push(['readInvitation', messageId, ics])
      return failing(fake.read ?? invitation())
    },
    answerInvitation: async (...args) => {
      log.push(['answerInvitation', ...args])
      return failing(fake.answer ?? { isSent: true })
    },
    applyInvitation: async (...args) => void log.push(['applyInvitation', ...args]),
    saveInvitation: async (...args) => void log.push(['saveInvitation', ...args]),
    listCalendars: async () => [
      calendar({ id: 'work', name: 'Arbeit' }),
      calendar({ id: 'home', name: 'Privat' }),
    ],
    getItems: async (startMs, endMs) => {
      log.push(['getItems', startMs, endMs])
      return [
        {
          calendarId: 'work',
          durationMs: 1,
          error: null,
          items: [item({ title: 'Standup', startMs: at(10), endMs: at(10) + 1_800_000 })],
        },
        {
          calendarId: 'home',
          durationMs: 1,
          error: null,
          items: [item({ calendarId: 'home', title: 'Zahnarzt', startMs: at(10), endMs: at(11) })],
        },
      ]
    },
    loadSettings: async () => ({
      ...DEFAULT_SETTINGS,
      calendarsInherited: true,
      hiddenCalendarIds: ['home'],
      defaultCalendarId: 'home',
    }),
    requestFind: async (wish) => void log.push(['requestFind', wish]),
    t,
  }
  const called = (name: string) => log.filter(([first]) => first === name)
  return { api, log, called }
}

/** Die Kalenderdaten, die zur Mail gefunden werden */
async function icsOf(api: InvitationApi): Promise<string | null> {
  const source = await findSource(api, MAIL)
  return source?.kind === 'invitation' ? source.ics : null
}

describe('Skript der Karte anmelden (V145)', () => {
  const script = { id: 'linus-kalender-karte', js: ['card.js'], runAt: 'document_end' }

  it('meldet das Skript für jede gezeigte Mail an', async () => {
    const calls: unknown[][] = []

    await registerCardScript({
      unregisterScripts: async (filter) => {
        calls.push(['unregister', filter])
        throw new Error('The messageDisplayScript with id "linus-kalender-karte" does not exist.')
      },
      registerScripts: async (scripts) => void calls.push(['register', scripts]),
    })

    expect(calls).toEqual([
      ['unregister', { ids: ['linus-kalender-karte'] }],
      ['register', [script]],
    ])
  })

  it('löst nach einem Neustart des Hintergrundskripts die alte Anmeldung ab', async () => {
    const registered = new Set(['linus-kalender-karte'])

    await registerCardScript({
      unregisterScripts: async ({ ids }) => {
        for (const id of ids) registered.delete(id)
      },
      registerScripts: async (scripts) => {
        for (const { id } of scripts) {
          if (registered.has(id)) throw new Error('already registered')
          registered.add(id)
        }
      },
    })

    expect([...registered]).toEqual(['linus-kalender-karte'])
  })
})

describe('Einladung in der Mail finden (V146)', () => {
  it('nimmt den Kalenderteil, den Thunderbird im Text der Mail führt', async () => {
    const { api } = fakeApi({
      inline: [
        { contentType: 'text/plain', content: 'Siehe Einladung.' },
        { contentType: 'text/calendar; method=REQUEST', content: ICS },
      ],
    })

    expect(await icsOf(api)).toBe(ICS)
  })

  it('nimmt sonst einen Anhang mit Kalenderdaten', async () => {
    const { api, called } = fakeApi({
      inline: [{ contentType: 'text/plain', content: 'Siehe Anhang.' }],
      files: [
        { name: 'bild.png', contentType: 'image/png', partName: '1.2', size: 900 },
        {
          name: 'Einladung.ICS',
          contentType: 'application/octet-stream',
          partName: '1.3',
          size: 9,
        },
      ],
    })

    expect(await icsOf(api)).toBe(ICS)
    expect(called('attachmentText')).toEqual([['attachmentText', 7, '1.3']])
  })

  it('erkennt den Anhang auch an seiner Art', async () => {
    const { api } = fakeApi({
      inline: [],
      files: [{ name: 'termin', contentType: 'text/calendar', partName: '1.2', size: 9 }],
    })

    expect(await icsOf(api)).toBe(ICS)
  })

  it('liefert nichts, wenn die Mail keine Kalenderdaten hat', async () => {
    const plain = fakeApi({ inline: [{ contentType: 'text/plain', content: 'Hallo' }] })
    const fake = fakeApi({
      inline: [],
      files: [{ name: 'x.ics', contentType: 'text/calendar', partName: '1.2', size: 9 }],
      fileText: 'kein Kalender',
    })
    const huge = fakeApi({
      inline: [],
      files: [{ name: 'x.ics', contentType: 'text/calendar', partName: '1.2', size: 5_000_000 }],
    })

    // Ein Anhang ohne Methode ist ein Termin zum Weitergeben, keine Einladung (V146)
    const exported = fakeApi({
      inline: [],
      files: [{ name: 'x.ics', contentType: 'text/calendar', partName: '1.2', size: 9 }],
      fileText: 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nEND:VEVENT\r\nEND:VCALENDAR',
    })

    expect(await findSource(exported.api, MAIL)).toBeNull()
    expect(await findSource(plain.api, MAIL)).toBeNull()
    expect(await findSource(fake.api, MAIL)).toBeNull()
    expect(await findSource(huge.api, MAIL)).toBeNull()
    expect(huge.called('attachmentText')).toEqual([])
  })
})

describe('Einladung in winmail.dat (V43, V149, V150)', () => {
  const winmail = (fields: Partial<Fake> & { size?: number; name?: string; type?: string } = {}) =>
    fakeApi({
      inline: [],
      files: [
        {
          ...WINMAIL,
          name: fields.name ?? WINMAIL.name,
          contentType: fields.type ?? WINMAIL.contentType,
          size: fields.size ?? 900,
        },
      ],
      fileBytes: winmailBytes(),
      ...fields,
    })

  it('liest die Einladung aus dem Anhang und schreibt sie als Kalenderdaten', async () => {
    const { api, called } = winmail()

    const source = await findSource(api, MAIL)

    expect(called('attachmentBytes')).toEqual([['attachmentBytes', 7, '1.2']])
    expect(source).toMatchObject({ kind: 'invitation', winmail: { isRecurring: false } })
    // Umbrochene Zeilen wieder zusammengesetzt
    const lines = (source?.kind === 'invitation' ? source.ics : '')
      .replaceAll('\r\n ', '')
      .split('\r\n')
    expect(lines).toContain('METHOD:REQUEST')
    expect(lines).toContain('UID:workshop-1@example.com')
    expect(lines).toContain('DTSTAMP:20270401T071500Z')
    // Lücken der Datei füllt die Mail: Organisatorin und Eingeladene (V149)
    expect(
      lines.filter((line) => line.includes('mailto:')).map((line) => line.split(':')[0]),
    ).toEqual([
      'ORGANIZER;CN="Rita Beispiel"',
      'ATTENDEE;CN="Ben Muster";ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE',
      'ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE',
    ])
    expect(lines.at(-4)).toMatch(/mailto:carla@example\.com$/)
  })

  it('erkennt den Anhang am Namen oder an der Art', async () => {
    const byName = winmail({ name: 'WINMAIL.DAT', type: 'application/octet-stream' })
    const byType = winmail({ name: 'anhang.bin', type: 'application/vnd.ms-tnef' })
    const other = winmail({ name: 'daten.dat', type: 'application/octet-stream' })

    expect((await findSource(byName.api, MAIL))?.kind).toBe('invitation')
    expect((await findSource(byType.api, MAIL))?.kind).toBe('invitation')
    expect(await findSource(other.api, MAIL)).toBeNull()
    expect(other.called('attachmentBytes')).toEqual([])
  })

  it('zieht den Kalenderteil der Mail dem winmail.dat vor', async () => {
    const { api, called } = winmail({ inline: [{ contentType: 'text/calendar', content: ICS }] })

    expect(await findSource(api, MAIL)).toEqual({ kind: 'invitation', ics: ICS, winmail: null })
    expect(called('attachmentBytes')).toEqual([])
  })

  it('merkt eine Wiederholung', async () => {
    const { api } = winmail({
      fileBytes: winmailBytes([named(APPOINTMENT, PT.flag, 0x8223, true)]),
    })

    expect(await findSource(api, MAIL)).toMatchObject({ winmail: { isRecurring: true } })
  })

  it('sagt bei einem winmail.dat ohne Einladung, was darin steckt (K8.10)', async () => {
    const note = winmail({ fileBytes: tnefFile({ messageClass: 'IPM.Note' }) })
    const files = winmail({
      fileBytes: tnefFile({
        messageClass: 'IPM.Microsoft Mail.Note',
        extra: [...fileAttachment('Protokoll.pdf'), ...fileAttachment('Bilanz.pdf')],
      }),
    })

    expect(await findSource(note.api, MAIL)).toEqual({ kind: 'plain', files: [] })
    expect(await answerCard(note.api, { type: 'card' }, 3)).toEqual({
      card: null,
      problem: '',
      notice:
        'winmail.dat enthält keine Einladung und keine Dateien, nur die Gestaltung des Texts aus Outlook.',
    })
    expect(await findSource(files.api, MAIL)).toEqual({
      kind: 'plain',
      files: ['Protokoll.pdf', 'Bilanz.pdf'],
    })
    expect(await answerCard(files.api, { type: 'card' }, 3)).toEqual({
      card: null,
      problem: '',
      notice:
        'winmail.dat enthält keine Einladung, aber 2 Dateien: «Protokoll.pdf», «Bilanz.pdf». Thunderbird kann sie nicht öffnen. Bitte den Absender, sie als gewöhnliche Anhänge zu schicken (in Outlook: Format «HTML» statt «Rich-Text»).',
    })
    // Ein Wunsch der Karte zu einer solchen Mail führt nichts aus
    expect(await answerCard(files.api, { type: 'cardApply', messageId: 7 }, 3)).toEqual({
      card: null,
      problem: '',
      notice: '',
    })
  })

  it('lädt kein übergrosses winmail.dat und schweigt dazu', async () => {
    const huge = winmail({ size: 5_000_001 })

    expect(await findSource(huge.api, MAIL)).toBeNull()
    expect(huge.called('attachmentBytes')).toEqual([])
  })

  it('zieht eine Einladung im zweiten winmail.dat dem Hinweis zum ersten vor', async () => {
    const both = winmail({
      files: [
        { ...WINMAIL, partName: '1.2', size: 900 },
        { ...WINMAIL, partName: '1.3', size: 900 },
      ],
      bytesByPart: {
        '1.2': tnefFile({ messageClass: 'IPM.Note', extra: fileAttachment('a.pdf') }),
        '1.3': winmailBytes(),
      },
    })

    expect(await findSource(both.api, MAIL)).toMatchObject({ kind: 'invitation' })
  })

  it('zeigt die Karte mit dem Vermerk zur Herkunft', async () => {
    const { api, called } = winmail({
      fileBytes: winmailBytes([named(APPOINTMENT, PT.flag, 0x8223, true)]),
    })

    const reply = await answerCard(api, { type: 'card' }, 3)

    expect(reply).toMatchObject({
      notice: '',
      card: {
        view: {
          source: { text: 'Aus winmail.dat gelesen (Einladung im Outlook-Format).' },
          notes: [
            'Diese Einladung wiederholt sich. Linus-Kalender trägt nur den ersten Termin ein.',
          ],
        },
      },
    })
    const [, , ics] = called('readInvitation')[0] ?? []
    expect(ics).toContain('UID:workshop-1@example.com')
  })

  it('antwortet mit denselben Kalenderdaten, die die Karte gezeigt hat', async () => {
    const { api, called } = winmail()

    await answerCard(api, { type: 'card' }, 3)
    await answerCard(
      api,
      { type: 'cardAnswer', messageId: 7, answer: 'accepted', calendarId: 'work' },
      3,
    )

    const shown = called('readInvitation')[0]?.[2]
    expect(called('answerInvitation')).toEqual([['answerInvitation', 7, shown, 'accepted', 'work']])
  })

  it('sagt bei einer unlesbaren Datei ruhig, was zu tun ist (V150)', async () => {
    const { api, called } = winmail({ fileBytes: new TextEncoder().encode('kaputt') })

    expect(await findSource(api, MAIL)).toEqual({ kind: 'unreadable' })
    expect(await answerCard(api, { type: 'card' }, 3)).toEqual({
      card: null,
      problem: '',
      notice:
        'winmail.dat liess sich nicht lesen. Ist es eine Einladung, trägst du sie über «Termin / Aufgabe» von Hand ein.',
    })
    // Ein Wunsch der Karte zu einer solchen Mail führt nichts aus
    expect(await answerCard(api, { type: 'cardApply', messageId: 7 }, 3)).toEqual({
      card: null,
      problem: '',
      notice: '',
    })
    expect(called('applyInvitation')).toEqual([])
  })
})

describe('Karte zur gezeigten Mail', () => {
  it('überhört, was kein Wunsch der Karte ist', () => {
    const { api, log } = fakeApi()

    expect(answerCard(api, { type: 'showItem' }, 3)).toBeUndefined()
    expect(log).toEqual([])
  })

  it('liefert die Karte zur Mail des Tabs, mit dem Tag aus den sichtbaren Kalendern', async () => {
    const { api, called } = fakeApi()

    const reply = await answerCard(api, { type: 'card' }, 3)

    expect(called('displayedMail')).toEqual([['displayedMail', 3]])
    expect(called('readInvitation')).toEqual([['readInvitation', 7, ICS]])
    expect(called('getItems')).toEqual([
      ['getItems', new Date(2027, 3, 13).getTime(), new Date(2027, 3, 14).getTime()],
    ])
    expect(reply).toMatchObject({
      problem: '',
      card: {
        messageId: 7,
        labels: { accept: 'Zusagen' },
        view: {
          title: 'Workshop',
          sender: 'Rita Beispiel',
          verdict: { isBad: true, text: 'Überschneidet sich mit: Standup (10:00–10:30)' },
          body: { mode: 'answer', form: { calendarId: 'home' } },
        },
      },
    })
  })

  it('hat keine Karte ohne Tab, ohne Mail, ohne Kalenderdaten und bei unlesbaren Daten', async () => {
    const none = { card: null, problem: '', notice: '' }

    expect(await answerCard(fakeApi().api, { type: 'card' }, undefined)).toEqual(none)
    expect(await answerCard(fakeApi({ mail: null }).api, { type: 'card' }, 3)).toEqual(none)
    expect(await answerCard(fakeApi({ inline: [] }).api, { type: 'card' }, 3)).toEqual(none)
    expect(
      await answerCard(fakeApi({ read: new Error('keine Einladung') }).api, { type: 'card' }, 3),
    ).toEqual(none)
  })
})

describe('Wünsche der Karte', () => {
  const answered = invitation({
    state: 'answered',
    existing: { calendarId: 'work', ownStatus: 'accepted' },
  })

  it('antwortet und zeigt danach, an wen die Antwort ging', async () => {
    const { api, called } = fakeApi({ read: answered })

    const reply = await answerCard(
      api,
      { type: 'cardAnswer', messageId: 7, answer: 'accepted', calendarId: 'work' },
      3,
    )

    expect(called('answerInvitation')).toEqual([['answerInvitation', 7, ICS, 'accepted', 'work']])
    expect(reply).toMatchObject({
      problem: '',
      card: {
        view: {
          body: {
            answered: 'Zugesagt · eingetragen in «Arbeit» · Antwort an Rita Beispiel gesendet',
          },
        },
      },
    })
  })

  it('sagt, wenn sich die Antwort nicht senden liess', async () => {
    const { api } = fakeApi({ answer: { isSent: false, reason: 'Kein Mailkonto.' } })

    const reply = await answerCard(
      api,
      { type: 'cardAnswer', messageId: 7, answer: 'declined', calendarId: 'work' },
      3,
    )

    expect(reply).toMatchObject({
      problem: 'Die Antwort liess sich nicht senden. (Kein Mailkonto.)',
      card: { view: { body: { mode: 'answer', answered: '' } } },
    })
  })

  it('meldet einen Fehler als Satz und zeigt die Karte weiter', async () => {
    const { api } = fakeApi({ answer: new Error('Der Kalender ist schreibgeschützt.') })

    const reply = await answerCard(
      api,
      { type: 'cardAnswer', messageId: 7, answer: 'accepted', calendarId: 'work' },
      3,
    )

    expect(reply).toMatchObject({
      problem: 'Das hat nicht geklappt. (Der Kalender ist schreibgeschützt.)',
      card: { messageId: 7 },
    })
  })

  it('trägt ein, ohne zu antworten, und trägt Absage oder Antwort nach', async () => {
    const { api, called } = fakeApi()

    await answerCard(api, { type: 'cardSave', messageId: 7, calendarId: 'home' }, 3)
    await answerCard(api, { type: 'cardApply', messageId: 7 }, 3)

    expect(called('saveInvitation')).toEqual([['saveInvitation', 7, ICS, 'home']])
    expect(called('applyInvitation')).toEqual([['applyInvitation', 7, ICS]])
    expect(called('answerInvitation')).toEqual([])
  })

  it('öffnet «Zeit finden» in der Woche des Termins, mit Bezug zur Mail (V155)', async () => {
    const { api, called } = fakeApi()

    const reply = await answerCard(api, { type: 'cardFindTime', messageId: 7 }, 3)

    expect(called('requestFind')).toEqual([
      [
        'requestFind',
        {
          startMs: at(10),
          durationMinutes: 60,
          reply: {
            messageId: 'einladung@example.com',
            sender: 'Rita Beispiel',
            subject: 'Workshop',
          },
        },
      ],
    ])
    expect(reply?.card?.messageId).toBe(7)
  })

  it('tut nichts, wenn der Tab inzwischen eine andere Mail zeigt', async () => {
    const { api, called } = fakeApi()

    const reply = await answerCard(api, { type: 'cardApply', messageId: 8 }, 3)

    expect(reply).toEqual({ card: null, problem: '', notice: '' })
    expect(called('applyInvitation')).toEqual([])
  })
})
