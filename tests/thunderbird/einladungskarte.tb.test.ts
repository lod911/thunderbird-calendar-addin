// K5.1: die Einladungskarte in der gezeigten Mail (V145 bis V148), im echten Thunderbird.
// Keine Mail verlässt den Rechner: Was Thunderbird senden wollte, wird abgefangen.
// Alles erfunden. Das Testkonto des Profils ist ben.muster@example.com.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ics, icsEvent, icsLocal, icsMessage } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { ARTIFACTS_DIR, type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient

/** Dienstag, 13. April 2027 */
const at = (hour: number, minute = 0) => new Date(2027, 3, 13, hour, minute).getTime()
const RITA = 'ORGANIZER;CN=Rita Beispiel:mailto:rita@example.com'
const BEN = 'ATTENDEE;CN=Ben Muster;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:ben.muster@example.com'
const ANNA = 'ATTENDEE;CN=Anna Beispiel;PARTSTAT=ACCEPTED:mailto:anna@example.com'

interface Invite {
  uid: string
  title: string
  from: number
  to: number
  lines?: string[]
  sequence?: number
}
const event = ({ uid, title, from, to, lines = [RITA, BEN], sequence = 0 }: Invite) =>
  `BEGIN:VEVENT
   UID:${uid}
   SUMMARY:${title}
   DTSTAMP:2027010${5 + sequence}T080000Z
   SEQUENCE:${sequence}
   DTSTART:${icsLocal(at(0, from * 60))}
   DTEND:${icsLocal(at(0, to * 60))}
   ${lines.join('\n')}
   END:VEVENT`

let counter = 0
async function deliver(subject: string, method: string | null, invite?: Invite): Promise<string> {
  counter += 1
  const messageId = `karte-${counter}@example.com`
  await client.addMail({
    messageId,
    subject,
    from: 'Rita Beispiel <rita@example.com>',
    date: new Date(Date.now() - 3_600_000 + counter * 1000),
    body: 'Hallo Ben\n\nDie Einzelheiten stehen in der Einladung.\n\nGruss, Rita',
    ...(method && invite ? { calendar: { method, ics: icsMessage(method, event(invite)) } } : {}),
  })
  return messageId
}

const WORKSHOP = {
  uid: 'workshop',
  title: 'Workshop',
  from: 10,
  to: 11,
  lines: [RITA, BEN, 'LOCATION:Raum 4'],
}
const REVIEW = { uid: 'review', title: 'Review', from: 13.5, to: 14.5 }
const PLANUNG = { uid: 'planung', title: 'Planung', from: 16, to: 17 }
let workshopId = ''

const said = () => client.cardTexts('.state .said')
const buttons = () => client.cardTexts('.actions button')
async function show(subject: string) {
  await client.showMail(subject)
  await client.waitForCard()
}

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  const calendarId = await client.createCalendar('Arbeit', '#1f6feb')
  await client.createCalendar('Privat', '#bf3989')
  await client.catchInvitations()
  await client.addIcs(
    calendarId,
    ics(icsEvent({ uid: 'standup', title: 'Standup', startMs: at(13), endMs: at(14) })),
  )
  workshopId = await deliver('Workshop', 'REQUEST', WORKSHOP)
  await deliver('Ohne Einladung', null)
  await deliver('Review', 'REQUEST', REVIEW)
  await deliver('Fremd', 'REQUEST', {
    uid: 'fremd',
    title: 'Fremd',
    from: 8,
    to: 9,
    lines: [RITA, ANNA],
  })
  await deliver('Planung', 'REQUEST', PLANUNG)
  await deliver('Abgesagt: Planung', 'CANCEL', {
    ...PLANUNG,
    sequence: 1,
    lines: [RITA, BEN, 'STATUS:CANCELLED'],
  })
  await client.openCalendarTab()
  await client.waitForElements('.tb')
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Einladungskarte in der Mail (V145, V148)', () => {
  it('steht zuoberst in der Mail, mit Termin, Tagesstreifen und Urteil', async () => {
    await show('Workshop')

    expect(await client.cardTexts('h3')).toEqual(['Workshop'])
    expect(await client.cardTexts('.when span')).toEqual([
      'Di. 13. April 2027, 10:00–11:00',
      'Raum 4',
      'Rita Beispiel',
    ])
    expect(await client.cardTexts('.daylabel')).toEqual(['Dein Di. 13. April'])
    expect(await client.cardTexts('.strip .sb')).toEqual(['Standup'])
    expect(await client.cardTexts('.verdict')).toEqual(['Du bist zu dieser Zeit frei.'])
    expect(await buttons()).toEqual(['Zusagen', 'Vorläufig', 'Absagen', 'Andere Zeit vorschlagen'])
    expect(await client.cardTexts('.route')).toEqual([
      'Die Antwort geht per Mail an Rita Beispiel.',
    ])
    expect(await client.cardFacts()).toMatchObject({
      isFirst: true,
      background: 'rgb(255, 255, 255)',
      color: 'rgb(31, 35, 40)',
    })
    await client.screenshot('einladungskarte.png')
  })

  it('bringt im dunklen Thunderbird die dunklen Farben mit', async () => {
    await client.setDark(true)
    try {
      expect(await client.cardFacts()).toMatchObject({
        background: 'rgb(34, 39, 46)',
        color: 'rgb(230, 237, 243)',
      })
      await client.screenshot('einladungskarte-dunkel.png')
    } finally {
      await client.setDark(false)
    }
  })

  it('zeigt bei einer Mail ohne Einladung keine Karte', async () => {
    await client.showMail('Ohne Einladung')
    await new Promise((resolve) => setTimeout(resolve, 1500))

    expect(await client.hasCard()).toBe(false)
  })

  it('nennt, womit sich die Einladung überschneidet, und färbt den Rahmen', async () => {
    await show('Review')

    expect(await client.cardTexts('.verdict')).toEqual([
      'Überschneidet sich mit: Standup (13:00–14:00)',
    ])
    expect((await client.cardFacts())?.frame).toBe('rgb(207, 34, 46)')
    await client.screenshot('einladungskarte-ueberschneidung.png')
  })
})

describe('Antworten auf der Karte (V146, V147)', () => {
  it('sagt zu: trägt in den gewählten Kalender ein und schickt die Antwort', async () => {
    await show('Workshop')
    await client.sentInvitations()

    await client.cardChoose('Privat')
    await client.cardPress('accepted')

    expect(await said()).toEqual([
      'Zugesagt · eingetragen in «Privat» · Antwort an Rita Beispiel gesendet',
    ])
    expect(await client.sentInvitations()).toMatchObject([
      { method: 'REPLY', to: ['mailto:rita@example.com'], statuses: ['ACCEPTED'] },
    ])
    await client.screenshot('einladungskarte-zugesagt.png')
  })

  it('zeigt beim nächsten Öffnen den Stand aus dem Kalender', async () => {
    await client.showMail('Ohne Einladung')
    await show('Workshop')

    expect(await said()).toEqual(['Zugesagt · eingetragen in «Privat»'])
    expect(await client.cardTexts('.state button')).toEqual(['Antwort ändern'])
  })

  it('ändert die Antwort und sagt es dem Organisator', async () => {
    await client.cardPress('change')
    expect(await buttons()).toHaveLength(4)

    await client.cardPress('declined')

    expect(await said()).toEqual(['Abgesagt · Antwort an Rita Beispiel gesendet'])
    expect(await client.sentInvitations()).toMatchObject([
      { method: 'REPLY', statuses: ['DECLINED'] },
    ])
  })

  it('sagt, wenn sich die Antwort nicht senden lässt, und lässt den Kalender, wie er war', async () => {
    await client.refuseInvitations()
    try {
      await show('Review')
      await client.cardPress('tentative')

      expect(await client.cardTexts('.problem')).toEqual([
        'Die Antwort liess sich nicht senden. (Thunderbird hat die Mail nicht angenommen.)',
      ])
      expect(await buttons()).toHaveLength(4)
      await client.showMail('Ohne Einladung')
      await show('Review')
      expect(await said()).toEqual([])
      expect(await buttons()).toHaveLength(4)
    } finally {
      await client.catchInvitations()
    }
  })

  it('trägt für einen, der nicht eingeladen ist, nur ein', async () => {
    await show('Fremd')
    expect(await buttons()).toEqual(['In den Kalender eintragen'])
    expect(await client.cardTexts('.route')).toEqual([
      'Du stehst nicht auf der Liste der Eingeladenen; es geht keine Antwort hinaus.',
    ])

    await client.cardPress('save')

    expect(await client.cardTexts('.told')).toEqual(['Der Termin steht in «Arbeit».'])
    expect(await client.sentInvitations()).toEqual([])
  })

  it('entfernt einen abgesagten Termin erst auf Wunsch', async () => {
    await show('Planung')
    await client.cardPress('accepted')
    await show('Abgesagt: Planung')

    expect(await client.cardTexts('.told')).toEqual(['Der Termin wurde abgesagt.'])
    expect(await buttons()).toEqual(['Aus dem Kalender entfernen'])
    expect(await client.cardTexts('.strip')).toEqual([])

    await client.cardPress('apply')

    expect(await client.cardTexts('.told')).toEqual([
      'Der Termin wurde abgesagt. In deinem Kalender steht er nicht.',
    ])
    expect(await buttons()).toEqual([])
  })

  it('öffnet über «Andere Zeit vorschlagen» den Bereich Zeit finden mit Bezug zur Mail (V155)', async () => {
    await show('Review')
    await client.sentInvitations()

    await client.cardPress('find-time')

    await client.waitFor('Kalender-Tab vorn', () => client.isCalendarTabShown())
    expect(await client.waitForElements('.zs .bez')).toEqual([
      expect.stringContaining('Antwort an Rita Beispiel'),
    ])
    expect(await client.sentInvitations()).toEqual([])
  })
})

describe('Karte in Tab und Fenster, und nach dem Schlafen des Hintergrundskripts (V145)', () => {
  it('erscheint auch im Tab einer Mail', async () => {
    await client.openCalendarTab()
    await client.openMailIn(workshopId, 'tab')
    try {
      await client.waitForCard('tab')
      expect(await client.messageTabCount()).toBe(1)
      expect(await client.cardTexts('h3', 'tab')).toEqual(['Workshop'])
    } finally {
      await client.closeMailViews()
    }
  })

  it('erscheint auch im eigenen Fenster einer Mail', async () => {
    await client.openCalendarTab()
    await client.openMailIn(workshopId, 'window')
    try {
      await client.waitForCard('window')
      expect(await client.cardTexts('h3', 'window')).toEqual(['Workshop'])
    } finally {
      await client.closeMailViews()
    }
  })

  it('erscheint auch, wenn das Hintergrundskript geschlafen hat', async () => {
    await client.showMail('Ohne Einladung')
    await client.terminateBackground()
    expect(await client.isBackgroundRunning()).toBe(false)

    await show('Review')

    expect(await client.cardTexts('h3')).toEqual(['Review'])
    await client.showMail('Ohne Einladung')
    await show('Workshop')
    expect(await client.cardTexts('h3')).toEqual(['Workshop'])
  })

  it('braucht vom Laden der Mail bis zur Karte unter einer halben Sekunde', async () => {
    const measured: number[] = []
    for (const subject of ['Review', 'Workshop', 'Review', 'Workshop', 'Review', 'Workshop']) {
      await show(subject)
      measured.push((await client.cardFacts())?.ms ?? -1)
    }
    const sorted = [...measured].sort((a, b) => a - b)
    const median = sorted[Math.floor(sorted.length / 2)] ?? -1
    const file = path.join(ARTIFACTS_DIR, 'karte.json')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify({ measured, median, max: sorted.at(-1) }, null, 2))

    expect(Math.min(...measured)).toBeGreaterThanOrEqual(0)
    expect(median).toBeLessThan(500)
  })
})
