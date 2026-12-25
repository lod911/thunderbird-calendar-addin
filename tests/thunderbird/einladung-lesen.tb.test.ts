// K5.1: Einladungen aus Mails lesen und beantworten, mit Thunderbirds eigener Mechanik (V146,
// V147). Keine Mail verlässt den Rechner: Was Thunderbird senden wollte, wird abgefangen.
// Alles erfunden. Das Testkonto des Profils ist ben.muster@example.com.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CalendarItems, Item } from '../../src/core/calendar/types'
import type { AnswerResult, Invitation } from '../../src/core/invitation/types'
import { ics, icsMessage } from '../support/ics'
import type { TestMail } from '../support/mail-source'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId: string
let otherId: string

const utc = (day: number, hour: number, minute = 0) => Date.UTC(2027, 3, day, hour, minute)
const RITA = 'ORGANIZER;CN=Rita Beispiel:mailto:rita@example.com'
const BEN = (status: string) =>
  `ATTENDEE;CN=Ben Muster;PARTSTAT=${status};RSVP=TRUE:mailto:ben.muster@example.com`
const ANNA = 'ATTENDEE;CN=Anna Beispiel;PARTSTAT=ACCEPTED:mailto:anna@example.com'

interface EventLines {
  uid: string
  title?: string
  sequence?: number
  day?: number
  hour?: number
  lines: string[]
}
const event = ({ uid, title = uid, sequence = 0, day = 14, hour = 11, lines }: EventLines) =>
  `BEGIN:VEVENT
   UID:${uid}
   SUMMARY:${title}
   DTSTAMP:2027010${5 + sequence}T080000Z
   SEQUENCE:${sequence}
   DTSTART:202704${day}T${hour}3000Z
   DTEND:202704${day}T${hour + 1}3000Z
   ${lines.join('\n')}
   END:VEVENT`

let counter = 0
/** Legt die Mail mit dieser Einladung ab und liefert, womit das Experiment sie wiederfindet */
async function deliveredText(
  method: string,
  text: string,
  from = 'Rita Beispiel <rita@example.com>',
) {
  counter += 1
  const mail: TestMail = {
    messageId: `einladung-${counter}@example.com`,
    subject: `Einladung ${counter}`,
    from,
    date: new Date(Date.now() - 3_600_000),
    body: 'Siehe Einladung.',
    calendar: { method, ics: text },
  }
  await client.addMail(mail)
  const number = await client.messageNumber(mail.messageId)
  const args = `${number}, ${JSON.stringify(text)}`
  return {
    number,
    read: () => client.api<Invitation>(`readInvitation(${args})`),
    answer: (answer: string, calendar = calendarId) =>
      client.api<AnswerResult>(`answerInvitation(${args}, '${answer}', '${calendar}')`),
    apply: () => client.api<null>(`applyInvitation(${args})`),
    save: (calendar = calendarId) => client.api<null>(`saveInvitation(${args}, '${calendar}')`),
  }
}
const delivered = (method: string, ...events: EventLines[]) =>
  deliveredText(method, icsMessage(method, ...events.map(event)))
const stored = async (id: string): Promise<Item | undefined> =>
  (await client.api<CalendarItems[]>(`getItems(${utc(1, 0)}, ${utc(30, 0)})`))
    .flatMap((result) => result.items)
    .find((entry) => entry.id === id)

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  calendarId = await client.createCalendar('Arbeit', '#1f6feb')
  otherId = await client.createCalendar('Privat', '#bf3989')
  await client.catchInvitations()
  await client.openCalendarTab()
  await client.waitForElements('.tb')
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Einladung lesen (V146, V147)', () => {
  it('liest eine neue Einladung: Termin, Organisator, noch in keinem Kalender', async () => {
    const mail = await delivered('REQUEST', {
      uid: 'neu',
      title: 'Workshop',
      lines: ['LOCATION:Sitzungszimmer 2', RITA, BEN('NEEDS-ACTION'), ANNA],
    })

    const invitation = await mail.read()

    expect(invitation).toMatchObject({
      method: 'request',
      state: 'new',
      isInvited: true,
      existing: null,
      organizer: { name: 'Rita Beispiel', email: 'rita@example.com' },
      replier: null,
    })
    expect(invitation.item).toMatchObject({
      id: 'neu',
      title: 'Workshop',
      startMs: utc(14, 11, 30),
      endMs: utc(14, 12, 30),
      isAllDay: false,
      location: 'Sitzungszimmer 2',
      isSeries: false,
    })
    expect(await stored('neu')).toBeUndefined()
  })

  it('erkennt eine Serie und eine ganztägige Einladung', async () => {
    const series = await delivered('REQUEST', {
      uid: 'serie',
      lines: [RITA, BEN('NEEDS-ACTION'), 'RRULE:FREQ=WEEKLY;COUNT=4'],
    })
    expect((await series.read()).item.isSeries).toBe(true)

    const allDay = await deliveredText(
      'REQUEST',
      icsMessage(
        'REQUEST',
        `BEGIN:VEVENT
         UID:ganztag
         SUMMARY:Retraite
         DTSTAMP:20270105T080000Z
         DTSTART;VALUE=DATE:20270420
         DTEND;VALUE=DATE:20270422
         ${RITA}
         ${BEN('NEEDS-ACTION')}
         END:VEVENT`,
      ),
    )
    expect((await allDay.read()).item).toMatchObject({
      isAllDay: true,
      startMs: new Date(2027, 3, 20).getTime(),
      endMs: new Date(2027, 3, 22).getTime(),
    })
  })

  it('merkt, wenn der User nicht unter den Eingeladenen steht (weitergeleitet)', async () => {
    const mail = await delivered('REQUEST', { uid: 'fremd', lines: [RITA, ANNA] })

    expect(await mail.read()).toMatchObject({ method: 'request', state: 'new', isInvited: false })
  })

  it('nennt alles andere «nicht unterstützt»', async () => {
    const mail = await delivered('COUNTER', { uid: 'gegen', lines: [RITA, BEN('TENTATIVE')] })

    expect(await mail.read()).toMatchObject({ method: 'other', state: 'unsupported' })
  })

  it('wirft bei Text, der keine Einladung ist, mit verständlichem Grund', async () => {
    const mail = await delivered('REQUEST', { uid: 'x', lines: [RITA, BEN('NEEDS-ACTION')] })

    await expect(client.api(`readInvitation(${mail.number}, 'kein Kalender')`)).rejects.toThrow(
      /keine Einladung/,
    )
  })
})

describe('Einladung beantworten (V146, V147)', () => {
  it('trägt beim Zusagen ein und schickt die Antwort an den Organisator', async () => {
    const mail = await delivered('REQUEST', {
      uid: 'zusage',
      lines: [RITA, BEN('NEEDS-ACTION'), ANNA],
    })
    await client.sentInvitations()

    expect(await mail.answer('accepted')).toEqual({ isSent: true })

    expect(await stored('zusage')).toMatchObject({ calendarId, ownStatus: 'accepted' })
    const sent = await client.sentInvitations()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ method: 'REPLY', to: ['mailto:rita@example.com'] })
    expect(sent[0]?.statuses).toEqual(['ACCEPTED'])
    expect(await mail.read()).toMatchObject({
      state: 'answered',
      existing: { calendarId, ownStatus: 'accepted' },
    })
  })

  it('trägt in den gewählten Kalender ein', async () => {
    const mail = await delivered('REQUEST', { uid: 'privat', lines: [RITA, BEN('NEEDS-ACTION')] })

    await mail.answer('tentative', otherId)

    expect(await stored('privat')).toMatchObject({ calendarId: otherId, ownStatus: 'tentative' })
  })

  it('ändert eine gegebene Antwort und sagt es dem Organisator', async () => {
    const mail = await delivered('REQUEST', { uid: 'wechsel', lines: [RITA, BEN('NEEDS-ACTION')] })
    await mail.answer('accepted')
    await client.sentInvitations()

    expect(await mail.answer('declined')).toEqual({ isSent: true })

    expect(await mail.read()).toMatchObject({
      state: 'answered',
      existing: { calendarId, ownStatus: 'declined' },
    })
    expect((await client.sentInvitations()).map((reply) => reply.statuses)).toEqual([['DECLINED']])
  })

  it('zeigt eine geänderte Einladung als Änderung und übernimmt sie mit der Antwort', async () => {
    const first = await delivered('REQUEST', {
      uid: 'neu-zeit',
      lines: [RITA, BEN('NEEDS-ACTION')],
    })
    await first.answer('accepted')
    const second = await delivered('REQUEST', {
      uid: 'neu-zeit',
      sequence: 1,
      hour: 13,
      lines: [RITA, BEN('NEEDS-ACTION')],
    })

    expect(await second.read()).toMatchObject({
      state: 'update',
      existing: { calendarId, ownStatus: 'accepted' },
    })
    await second.answer('accepted')

    expect(await stored('neu-zeit')).toMatchObject({
      startMs: utc(14, 13, 30),
      ownStatus: 'accepted',
    })
    expect((await first.read()).state).toBe('outdated')
    expect((await second.read()).state).toBe('answered')
  })

  it('sieht, was schon unbeantwortet im Kalender steht (vom Server eingetragen)', async () => {
    const lines = [RITA, BEN('NEEDS-ACTION')]
    await client.addIcs(otherId, ics(event({ uid: 'offen', lines })))
    const mail = await delivered('REQUEST', { uid: 'offen', lines })

    expect(await mail.read()).toMatchObject({
      state: 'open',
      existing: { calendarId: otherId, ownStatus: 'pending' },
    })
    await mail.answer('accepted', calendarId)

    expect(await stored('offen')).toMatchObject({ calendarId: otherId, ownStatus: 'accepted' })
  })

  it('lässt den Kalender, wie er war, wenn sich die Antwort nicht senden lässt', async () => {
    const mail = await delivered('REQUEST', { uid: 'stumm', lines: [RITA, BEN('NEEDS-ACTION')] })
    await client.refuseInvitations()

    const result = await mail.answer('accepted')

    expect(result.isSent).toBe(false)
    expect(result.reason).toBeTruthy()
    expect(await stored('stumm')).toBeUndefined()
    expect((await mail.read()).state).toBe('new')
    await client.catchInvitations()
  })

  it('trägt eine weitergeleitete Einladung ohne Antwort ein', async () => {
    const mail = await delivered('REQUEST', { uid: 'kopie', lines: [RITA, ANNA] })
    await client.sentInvitations()

    await mail.save()

    expect(await stored('kopie')).toMatchObject({ calendarId, title: 'kopie' })
    expect(await client.sentInvitations()).toEqual([])
  })

  it('nimmt einen veröffentlichten Termin (PUBLISH) nur zum Eintragen', async () => {
    const mail = await delivered('PUBLISH', { uid: 'publik', lines: [RITA] })

    expect(await mail.read()).toMatchObject({ method: 'publish', state: 'new' })
    await mail.save(otherId)

    expect(await stored('publik')).toMatchObject({ calendarId: otherId })
    expect(await mail.read()).toMatchObject({ method: 'publish', state: 'answered' })
  })
})

describe('Absage und Antwort eines Eingeladenen (V146)', () => {
  it('entfernt einen abgesagten Termin erst auf Wunsch', async () => {
    const lines = [RITA, BEN('NEEDS-ACTION')]
    const request = await delivered('REQUEST', { uid: 'faellt-aus', lines })
    await request.answer('accepted')
    const cancel = await delivered('CANCEL', {
      uid: 'faellt-aus',
      sequence: 1,
      lines: [...lines, 'STATUS:CANCELLED'],
    })

    expect(await cancel.read()).toMatchObject({
      method: 'cancel',
      state: 'pending',
      existing: { calendarId },
    })
    expect(await stored('faellt-aus')).toBeDefined()

    await cancel.apply()

    expect(await stored('faellt-aus')).toBeUndefined()
    expect(await cancel.read()).toMatchObject({ method: 'cancel', state: 'done', existing: null })
  })

  it('vermerkt die Antwort eines Eingeladenen im eigenen Termin', async () => {
    const own = [
      'ORGANIZER;CN=Ben Muster:mailto:ben.muster@example.com',
      'ATTENDEE;CN=Anna Beispiel;PARTSTAT=NEEDS-ACTION:mailto:anna@example.com',
    ]
    await client.addIcs(calendarId, ics(event({ uid: 'eigen', lines: own })))
    // Die Antwort trägt dieselbe Folgenummer und einen späteren Zeitstempel
    const answered = event({
      uid: 'eigen',
      sequence: 1,
      lines: [own[0] ?? '', 'ATTENDEE;CN=Anna Beispiel;PARTSTAT=ACCEPTED:mailto:anna@example.com'],
    }).replace('SEQUENCE:1', 'SEQUENCE:0')
    const reply = await deliveredText(
      'REPLY',
      icsMessage('REPLY', answered),
      'Anna Beispiel <anna@example.com>',
    )

    expect(await reply.read()).toMatchObject({
      method: 'reply',
      state: 'pending',
      replier: { name: 'Anna Beispiel', email: 'anna@example.com', status: 'accepted' },
    })

    await reply.apply()

    expect((await stored('eigen'))?.attendees).toEqual([
      { name: 'Anna Beispiel', email: 'anna@example.com', status: 'accepted' },
    ])
    expect((await reply.read()).state).toBe('done')
  })

  it('sagt, wenn der Termin zur Antwort in keinem Kalender steht', async () => {
    const mail = await delivered('REPLY', {
      uid: 'unbekannt',
      lines: ['ORGANIZER:mailto:ben.muster@example.com', ANNA],
    })

    expect(await mail.read()).toMatchObject({ method: 'reply', state: 'missing', existing: null })
  })
})
