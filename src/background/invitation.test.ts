import { describe, expect, it } from 'vitest'
import { calendar, item } from '../../tests/support/items'
import { t } from '../../tests/support/texts'
import type { Invitation } from '../core/invitation/types'
import { DEFAULT_SETTINGS } from '../core/settings/settings'
import { answerCard, findIcs, type InvitationApi, registerCardScript } from './invitation'

const ICS = 'BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nEND:VCALENDAR'
const at = (hour: number) => new Date(2027, 3, 13, hour).getTime()
const MAIL = {
  id: 7,
  headerMessageId: 'einladung@example.com',
  author: 'Rita Beispiel <rita@example.com>',
  subject: 'Workshop',
}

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

    expect(await findIcs(api, 7)).toBe(ICS)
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

    expect(await findIcs(api, 7)).toBe(ICS)
    expect(called('attachmentText')).toEqual([['attachmentText', 7, '1.3']])
  })

  it('erkennt den Anhang auch an seiner Art', async () => {
    const { api } = fakeApi({
      inline: [],
      files: [{ name: 'termin', contentType: 'text/calendar', partName: '1.2', size: 9 }],
    })

    expect(await findIcs(api, 7)).toBe(ICS)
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

    expect(await findIcs(exported.api, 7)).toBeNull()
    expect(await findIcs(plain.api, 7)).toBeNull()
    expect(await findIcs(fake.api, 7)).toBeNull()
    expect(await findIcs(huge.api, 7)).toBeNull()
    expect(huge.called('attachmentText')).toEqual([])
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
    const none = { card: null, problem: '' }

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

    expect(reply).toEqual({ card: null, problem: '' })
    expect(called('applyInvitation')).toEqual([])
  })
})
