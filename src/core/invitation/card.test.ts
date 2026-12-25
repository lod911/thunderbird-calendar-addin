import { describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { t } from '../../../tests/support/texts'
import type { Item } from '../calendar/types'
import { type CardInput, cardView } from './card'
import type { Invitation } from './types'

const at = (hour: number) => new Date(2027, 3, 13, 0, hour * 60).getTime()
const event = (title: string, from: number, to: number, fields: Partial<Item> = {}) =>
  item({ title, startMs: at(from), endMs: at(to), ...fields })

const anna = { name: 'Anna Beispiel', email: 'anna@example.com' }

function invitation(fields: Partial<Invitation> = {}): Invitation {
  return {
    method: 'request',
    state: 'new',
    item: event('Workshop', 10, 11, { id: 'workshop', calendarId: '', location: 'Raum 4' }),
    organizer: anna,
    isInvited: true,
    replier: null,
    existing: null,
    selfNotifying: [],
    ...fields,
  }
}

const calendars = [
  calendar({ id: 'work', name: 'Arbeit', color: '#0969da' }),
  calendar({ id: 'home', name: 'Privat', color: '#1a7f37' }),
  calendar({ id: 'feed', name: 'Feiertage', isReadOnly: true }),
]

function view(fields: Partial<CardInput> = {}) {
  return cardView(
    {
      invitation: invitation(),
      author: 'Anna Beispiel <anna@example.com>',
      calendars,
      dayItems: [],
      defaultCalendarId: 'home',
      isSent: false,
      ...fields,
    },
    t,
  )
}

describe('Kopf der Einladungskarte', () => {
  it('nennt Titel, Zeit, Ort und den Organisator', () => {
    expect(view()).toMatchObject({
      title: 'Workshop',
      when: 'Di. 13. April 2027, 10:00–11:00',
      place: 'Raum 4',
      sender: 'Anna Beispiel',
    })
  })

  it('nimmt ohne Namen die Adresse und ohne Organisator den Absender der Mail', () => {
    expect(
      view({ invitation: invitation({ organizer: { name: '', email: 'a@example.com' } }) }).sender,
    ).toBe('a@example.com')
    expect(view({ invitation: invitation({ organizer: null }) }).sender).toBe('Anna Beispiel')
  })

  it('sagt bei einer Serie, wie sie sich wiederholt', () => {
    const series = event('Workshop', 10, 11, { isSeries: true, repeat: 'weekly' })

    expect(view({ invitation: invitation({ item: series }) }).notes).toEqual([
      'Wiederholt sich: Wöchentlich',
    ])
    expect(view().notes).toEqual([])
  })

  it('sagt, wenn die Einladung aus winmail.dat stammt (V43)', () => {
    expect(view().source).toBeNull()
    expect(view({ winmail: { isRecurring: false } })).toMatchObject({
      source: {
        text: 'Aus winmail.dat gelesen (Einladung im Outlook-Format).',
        strong: 'winmail.dat',
      },
      notes: [],
    })
  })

  it('sagt bei winmail.dat mit Wiederholung, dass nur der erste Termin kommt (V149)', () => {
    expect(view({ winmail: { isRecurring: true } }).notes).toEqual([
      'Diese Einladung wiederholt sich. Linus-Kalender trägt nur den ersten Termin ein.',
    ])
  })
})

describe('Tagesstreifen (07:00 bis 20:00)', () => {
  it('zeigt die Termine des Tags in der Farbe ihres Kalenders und den Rahmen der Einladung', () => {
    const { day } = view({ dayItems: [event('Standup', 13, 14, { calendarId: 'work' })] })

    expect(day).toEqual({
      label: 'Dein Di. 13. April',
      blocks: [
        {
          title: 'Standup',
          tip: 'Standup 13:00–14:00',
          color: '#0969da',
          leftPct: 46.15,
          widthPct: 7.69,
        },
      ],
      frame: { leftPct: 23.08, widthPct: 7.69 },
      isBad: false,
    })
  })

  it('schneidet am Rand ab und lässt weg, was ganz ausserhalb liegt', () => {
    const { day } = view({
      dayItems: [event('Früh', 6, 8), event('Nacht', 21, 22), event('Spät', 19, 21)],
    })

    expect(day?.blocks.map((block) => [block.title, block.leftPct, block.widthPct])).toEqual([
      ['Früh', 0, 7.69],
      ['Spät', 92.31, 7.69],
    ])
  })

  it('zeigt weder Ganztägiges noch Aufgaben noch den Termin der Einladung selbst', () => {
    const { day } = view({
      dayItems: [
        event('Ferien', 0, 24, { isAllDay: true }),
        event('Abgeben', 9, 9, { type: 'task' }),
        event('Workshop', 10, 11, { id: 'workshop' }),
      ],
    })

    expect(day?.blocks).toEqual([])
  })

  it('zieht bei einer ganztägigen Einladung den Rahmen über die ganze Breite (V148)', () => {
    const allDay = event('Retraite', 0, 24, { isAllDay: true })

    expect(
      view({ invitation: invitation({ item: allDay }), dayItems: [event('Standup', 13, 14)] }).day,
    ).toMatchObject({
      label: 'Dein Di. 13. April',
      blocks: [{ title: 'Standup' }],
      frame: { leftPct: 0, widthPct: 100 },
      isBad: false,
    })
  })

  it('hat ohne Rahmen im Streifen (Termin am späten Abend) nur die Blöcke', () => {
    const late = event('Apéro', 21, 22)

    expect(view({ invitation: invitation({ item: late }) }).day?.frame).toBeNull()
  })
})

describe('Urteil unter dem Streifen', () => {
  it('sagt «frei», wenn sich nichts überschneidet', () => {
    const card = view({ dayItems: [event('Standup', 13, 14), event('Davor', 9, 10)] })

    expect(card.verdict).toEqual({
      isBad: false,
      text: 'Du bist zu dieser Zeit frei.',
      aside: '',
    })
    expect(card.day?.isBad).toBe(false)
  })

  it('nennt, womit sich die Einladung überschneidet', () => {
    const card = view({
      dayItems: [event('Standup', 10, 10.5), event('Review', 9, 12), event('Danach', 11, 12)],
    })

    expect(card.verdict).toEqual({
      isBad: true,
      text: 'Überschneidet sich mit: Standup (10:00–10:30), Review (09:00–12:00)',
      aside: '',
    })
    expect(card.day?.isBad).toBe(true)
  })

  it('zählt nicht, was keine Zeit belegt (frei markiert, abgesagt)', () => {
    const card = view({
      dayItems: [
        event('Frei markiert', 10, 11, { isFree: true }),
        event('Abgesagt', 10, 11, { isCancelled: true }),
      ],
    })

    expect(card.verdict?.isBad).toBe(false)
    expect(card.day?.blocks).toHaveLength(2)
  })

  it('nennt Ganztägiges daneben', () => {
    const card = view({
      dayItems: [
        event('Ferien', 0, 24, { isAllDay: true }),
        event('Messe', 0, 24, { isAllDay: true }),
      ],
    })

    expect(card.verdict).toEqual({
      isBad: false,
      text: 'Du bist zu dieser Zeit frei.',
      aside: 'ganztägig: Ferien, Messe',
    })
  })

  it('zählt bei einer ganztägigen Einladung auf, was an dem Tag schon steht', () => {
    const allDay = invitation({ item: event('Retraite', 0, 24, { isAllDay: true }) })

    expect(view({ invitation: allDay }).verdict).toEqual({
      isBad: false,
      text: 'Du hast an diesem Tag noch nichts.',
      aside: '',
    })
    expect(
      view({
        invitation: allDay,
        dayItems: [event('Standup', 13, 14), event('Ferien', 0, 24, { isAllDay: true })],
      }).verdict,
    ).toEqual({
      isBad: false,
      text: 'An diesem Tag: Standup (13:00–14:00), Ferien',
      aside: '',
    })
  })
})

describe('Antworten (V146, V147)', () => {
  it('bietet bei einer neuen Einladung die beschreibbaren Kalender an, vorgewählt der Standard', () => {
    expect(view().body).toEqual({
      mode: 'answer',
      answered: '',
      note: '',
      form: {
        calendars: [
          {
            id: 'work',
            name: 'Arbeit',
            color: '#0969da',
            route: 'Die Antwort geht per Mail an Anna Beispiel.',
          },
          {
            id: 'home',
            name: 'Privat',
            color: '#1a7f37',
            route: 'Die Antwort geht per Mail an Anna Beispiel.',
          },
        ],
        calendarId: 'home',
        isLocked: false,
      },
    })
  })

  it('sagt, wenn der Server des Kalenders die Antwort verschickt', () => {
    const { body } = view({ invitation: invitation({ selfNotifying: ['work'] }) })

    expect(body.mode === 'answer' && body.form.calendars.map((choice) => choice.route)).toEqual([
      'Die Antwort geht über den Server von «Arbeit» an Anna Beispiel.',
      'Die Antwort geht per Mail an Anna Beispiel.',
    ])
  })

  it('lässt den Kalender, wo der Termin schon steht', () => {
    const open = invitation({
      state: 'open',
      existing: { calendarId: 'work', ownStatus: 'pending' },
    })
    const { body } = view({ invitation: open })

    expect(body).toMatchObject({
      mode: 'answer',
      answered: '',
      note: '',
      form: { calendarId: 'work', isLocked: true },
    })
  })

  it('weist bei einer geänderten Einladung auf den Termin im Kalender hin', () => {
    const update = invitation({
      state: 'update',
      existing: { calendarId: 'work', ownStatus: 'accepted' },
    })

    expect(view({ invitation: update }).body).toMatchObject({
      mode: 'answer',
      answered: '',
      note: 'Diese Einladung ändert einen Termin, der schon in «Arbeit» steht.',
      form: { calendarId: 'work', isLocked: true },
    })
  })

  it.each([
    ['accepted', 'Zugesagt · eingetragen in «Arbeit»'],
    ['tentative', 'Vorläufig zugesagt · eingetragen in «Arbeit»'],
    ['declined', 'Abgesagt'],
  ] as const)('zeigt die gegebene Antwort «%s» aus dem Kalender', (ownStatus, text) => {
    const answered = invitation({ state: 'answered', existing: { calendarId: 'work', ownStatus } })

    expect(view({ invitation: answered }).body).toMatchObject({
      mode: 'answer',
      answered: text,
      form: { calendarId: 'work', isLocked: true },
    })
  })

  it('sagt gleich nach dem Antworten, an wen die Antwort ging', () => {
    const answered = invitation({
      state: 'answered',
      existing: { calendarId: 'work', ownStatus: 'accepted' },
    })

    expect(view({ invitation: answered, isSent: true }).body).toMatchObject({
      answered: 'Zugesagt · eingetragen in «Arbeit» · Antwort an Anna Beispiel gesendet',
    })
  })

  it('bietet einem, der nicht eingeladen ist, nur das Eintragen an', () => {
    expect(view({ invitation: invitation({ isInvited: false }) }).body).toMatchObject({
      mode: 'save',
      hint: 'Du stehst nicht auf der Liste der Eingeladenen; es geht keine Antwort hinaus.',
      form: { calendarId: 'home', isLocked: false },
    })
  })

  it('nimmt einen veröffentlichten Termin nur zum Eintragen, mit Streifen und Urteil', () => {
    const card = view({ invitation: invitation({ method: 'publish' }) })

    expect(card.body).toMatchObject({
      mode: 'save',
      hint: 'Zu diesem Termin erwartet niemand eine Antwort.',
      form: { calendarId: 'home', isLocked: false },
    })
    expect(card.verdict?.text).toBe('Du bist zu dieser Zeit frei.')
    expect(
      view({
        invitation: invitation({
          method: 'publish',
          state: 'answered',
          existing: { calendarId: 'work', ownStatus: 'accepted' },
        }),
      }).body,
    ).toEqual({ mode: 'note', text: 'Der Termin steht in «Arbeit».' })
  })

  it('sagt, wo der eingetragene Termin steht, wenn es nichts zu antworten gibt', () => {
    const saved = invitation({
      state: 'answered',
      isInvited: false,
      existing: { calendarId: 'home', ownStatus: null },
    })

    expect(view({ invitation: saved }).body).toEqual({
      mode: 'note',
      text: 'Der Termin steht in «Privat».',
    })
  })

  it('bietet das Eintragen nicht nochmals an, wenn der Termin schon im Kalender steht', () => {
    // Thunderbird nennt die eingetragene Kopie «offen», weil niemand geantwortet hat
    const saved = invitation({
      state: 'open',
      isInvited: false,
      existing: { calendarId: 'home', ownStatus: null },
    })

    expect(view({ invitation: saved }).body).toEqual({
      mode: 'note',
      text: 'Der Termin steht in «Privat».',
    })
  })

  it('bietet bei einer überholten Einladung nichts an', () => {
    const outdated = invitation({
      state: 'outdated',
      existing: { calendarId: 'work', ownStatus: 'accepted' },
    })

    expect(view({ invitation: outdated }).body).toEqual({
      mode: 'note',
      text: 'Diese Einladung ist überholt; im Kalender steht eine neuere Fassung.',
    })
  })

  it('sagt, wenn kein Kalender die Einladung aufnehmen kann', () => {
    const none = view({
      invitation: invitation({ state: 'noCalendar' }),
      calendars: [calendar({ id: 'feed', isReadOnly: true })],
      defaultCalendarId: null,
    })
    const text = 'Es gibt keinen Kalender, in den sich die Einladung eintragen lässt.'

    expect(none.body).toEqual({ mode: 'note', text })
    expect(view({ calendars: [], defaultCalendarId: null }).body).toEqual({ mode: 'note', text })
  })
})

describe('Absage und Antwort eines Eingeladenen', () => {
  const cancel = (state: Invitation['state']) =>
    view({ invitation: invitation({ method: 'cancel', state }) })

  it('bietet bei einer Absage an, den Termin zu entfernen', () => {
    expect(cancel('pending').body).toEqual({
      mode: 'apply',
      text: 'Der Termin wurde abgesagt.',
      action: 'Aus dem Kalender entfernen',
    })
    expect(cancel('done').body).toEqual({
      mode: 'note',
      text: 'Der Termin wurde abgesagt. In deinem Kalender steht er nicht.',
    })
  })

  it('zeigt bei Absage und Antwort weder Streifen noch Urteil', () => {
    expect(cancel('pending')).toMatchObject({ day: null, verdict: null })
  })

  const reply = (state: Invitation['state'], status: 'accepted' | 'tentative' | 'declined') =>
    view({
      invitation: invitation({
        method: 'reply',
        state,
        replier: { name: 'Carla Muster', email: 'carla@example.com', status },
      }),
    }).body

  it('sagt, wer wie geantwortet hat, und bietet an, es zu vermerken', () => {
    expect(reply('pending', 'accepted')).toEqual({
      mode: 'apply',
      text: 'Carla Muster hat zugesagt.',
      action: 'Im Termin vermerken',
    })
    expect(reply('pending', 'tentative')).toMatchObject({
      text: 'Carla Muster hat vorläufig zugesagt.',
    })
    expect(reply('pending', 'declined')).toMatchObject({ text: 'Carla Muster hat abgesagt.' })
  })

  it('sagt, wenn die Antwort schon vermerkt ist oder der Termin fehlt', () => {
    expect(reply('done', 'accepted')).toEqual({
      mode: 'note',
      text: 'Carla Muster hat zugesagt. Im Termin ist das vermerkt.',
    })
    expect(reply('missing', 'declined')).toEqual({
      mode: 'note',
      text: 'Carla Muster hat abgesagt. Der Termin dazu steht in keinem deiner Kalender.',
    })
  })

  it('sagt bei allem anderen, dass Linus-Kalender es noch nicht verarbeitet', () => {
    const other = view({ invitation: invitation({ method: 'other', state: 'unsupported' }) })

    expect(other.body).toEqual({
      mode: 'note',
      text: 'Diese Art von Einladung verarbeitet Linus-Kalender noch nicht.',
    })
    expect(other.day).toBeNull()
  })
})
