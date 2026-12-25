// K4.4: der Bereich Heute im echten Thunderbird (V41, V78, V140). Alles erfunden; es wird
// nichts gesendet.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CalendarItems, Item } from '../../src/core/calendar/types'
import { atMinutes, startOfDay } from '../../src/core/time/days'
import { addDays } from '../../src/core/time/week'
import { ics, icsEvent, icsTask } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId: string

const today = startOfDay(Date.now())
const tomorrow = addDays(today, 1)
const overdueDay = addDays(today, -3)
const MAIL = {
  messageId: 'rechnung-14@example.com',
  subject: 'Rechnung Service',
  from: 'Garage Huber <info@garage-huber.example>',
  date: new Date(overdueDay + 10 * 3_600_000),
  body: 'Guten Tag\r\n\r\nIm Anhang die Rechnung.\r\n',
}
const EXCERPT = {
  from: MAIL.from,
  sentMs: MAIL.date.getTime(),
  subject: MAIL.subject,
  text: 'Guten Tag\n\nIm Anhang die Rechnung.',
  attachments: ['Rechnung-2027-014.pdf'],
}

const headings = () => client.texts('.hl h3')
const rowTitles = () => client.texts('.hrow .ttl')
const stored = async (id: string): Promise<Item | undefined> =>
  (await client.api<CalendarItems[]>(`getItems(${addDays(today, -7)}, ${addDays(today, 7)})`))
    .flatMap((result) => result.items)
    .find((entry) => entry.id === id)

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  calendarId = await client.createCalendar('Arbeit', '#1f6feb')
  await client.addMail(MAIL)
  await client.addIcs(
    calendarId,
    ics(
      icsTask({
        uid: 'garage',
        title: 'Rechnung Garage bezahlen',
        startMs: atMinutes(overdueDay, 10 * 60),
        endMs: atMinutes(overdueDay, 10 * 60 + 30),
        extra: [
          'DESCRIPTION:Betrag prüfen',
          `X-LINUS-MAIL-ID:${MAIL.messageId}`,
          `X-LINUS-MAIL-EXCERPT:${encodeURIComponent(JSON.stringify(EXCERPT))}`,
        ],
      }),
      icsTask({
        uid: 'belege',
        title: 'Belege einreichen',
        startMs: today,
        endMs: tomorrow,
        isAllDay: true,
      }),
      icsTask({ uid: 'ungeplant', title: 'Irgendwann' }),
      icsEvent({ uid: 'messe', title: 'Messe', startMs: today, endMs: tomorrow, isAllDay: true }),
      icsEvent({
        uid: 'sitzung',
        title: 'Sitzung',
        startMs: atMinutes(today, 12 * 60),
        endMs: atMinutes(today, 13 * 60),
      }),
      icsEvent({
        uid: 'morgen',
        title: 'Morgen',
        startMs: atMinutes(tomorrow, 9 * 60),
        endMs: atMinutes(tomorrow, 10 * 60),
      }),
    ),
  )
  await client.openCalendarTab()
  await client.waitForElements('.tb')
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Bereich Heute im echten Thunderbird', () => {
  it('die Aufgabenliste rechts im Bereich Planen führt das Überfällige zuoberst (K9.3)', async () => {
    await client.waitForElements('.tasks [data-section="overdue"] .card')
    expect(await client.texts('.tasks [data-section] h3')).toEqual([
      'Überfällig',
      'Im gezeigten Zeitraum',
      'Ungeplante Aufgaben',
    ])
    expect(await client.texts('.tasks [data-section="overdue"] .card .bt')).toEqual([
      'Rechnung Garage bezahlen',
    ])
    await client.screenshot('aufgabenliste-ueberfaellig.png')
  })

  it('zeigt nach dem Wechsel die Gruppen des heutigen Tages', async () => {
    await client.click('.tb .seg [data-area="today"]')

    await client.waitForElements('.hrow', 4)
    expect((await client.texts('.tb .ttl .long'))[0]).toMatch(/^Heute · \S+ \d+\. \S+ \d{4}$/)
    expect(await headings()).toEqual(['Überfällig · 1', 'Aufgaben heute · 1', 'Termine heute · 2'])
    expect(await rowTitles()).toEqual([
      'Rechnung Garage bezahlen',
      'Belege einreichen',
      'Messe',
      'Sitzung',
    ])
    expect((await client.texts('.hd .emp'))[0]).toContain('Wähle links einen Eintrag.')
    await client.screenshot('heute-liste.png')
  })

  it('zeigt zum gewählten Eintrag Zeit, Knöpfe, Notiz und Original-Mail', async () => {
    await client.click('.hrow[data-id="garage"] [data-act="select"]')

    await client.waitForElements('.hd h2')
    expect(await client.texts('.hd .kind')).toEqual(['Aufgabe · Arbeit'])
    expect((await client.texts('.hd .when'))[0]).toMatch(/, 10:00 · überfällig$/)
    expect(await client.texts('.hd > .acts button')).toEqual([
      'Erledigt',
      'Nächster Tag, 08:00',
      'In 3 Tagen, 08:00',
      'Nächste Woche, 08:00',
      'Bearbeiten',
    ])
    expect(await client.texts('.hd h3')).toEqual(['Notiz', 'Original-Mail'])
    expect(await client.texts('.hd [data-part="note"]')).toEqual(['Betrag prüfen'])
    expect(await client.texts('.hd [data-part="mail"] b')).toEqual(['Rechnung Service'])
    expect((await client.texts('.hd [data-part="mail"] .from'))[0]).toMatch(/^Garage Huber · /)
    const attachments = await client.texts('.hd [data-part="mail"] [data-note="attachments"]')
    expect(attachments.map((text) => text.trim())).toEqual(['Rechnung-2027-014.pdf'])
    await client.screenshot('heute-eintrag.png')
    await client.setDark(true)
    await client.screenshot('heute-eintrag-dunkel.png')
    await client.setDark(false)
  })

  it('ohne Mailkonto mit Absenderadresse öffnet sich nichts, und es steht da, warum (V142)', async () => {
    await client.click('.hd [data-act="mail-forward"]')

    await client.waitForElements('.hd [data-note="mail-problem"]')
    expect(await client.texts('.hd [data-note="mail-problem"]')).toEqual([
      'Zum Weiterleiten braucht es ein Mailkonto mit Absenderadresse.',
    ])
    expect(await client.composeWindows()).toEqual([])
  })

  it('«Antworten» und «Weiterleiten» öffnen Thunderbirds Fenster zum Verfassen', async () => {
    await client.addMailAccount()

    await client.click('.hd [data-act="mail-reply"]')
    const reply = await client.waitFor('Antwort offen', async () => {
      const open = await client.composeWindows()
      return open.length === 1 && open[0]?.subject ? open : null
    })
    expect(reply[0]?.subject).toBe('Re: Rechnung Service')
    await client.closeComposeWindows()
    await client.waitFor('Fenster zu', async () => (await client.composeWindows()).length === 0)

    await client.click('.hd [data-act="mail-forward"]')
    const forward = await client.waitFor('Weiterleitung offen', async () => {
      const open = await client.composeWindows()
      return open.length === 1 && open[0]?.subject ? open : null
    })
    expect(forward[0]?.subject).toBe('Fwd: Rechnung Service')
    await client.closeComposeWindows()
    await client.waitFor('Fenster zu', async () => (await client.composeWindows()).length === 0)
    expect(await client.texts('.hd [data-note="mail-gone"]')).toEqual([])
  })

  it('«Mail öffnen» zeigt die Mail in einem eigenen Tab; der Bereich Heute bleibt, wie er war', async () => {
    expect(await client.messageTabCount()).toBe(0)

    await client.click('.hd [data-act="mail-open"]')

    await client.waitFor('Mail-Tab offen', async () => (await client.messageTabCount()) === 1)
    await client.openCalendarTab()
    expect(await client.texts('.hd h2')).toEqual(['Rechnung Garage bezahlen'])
  })

  it('hakt über das Kästchen ab: Die Aufgabe steht unter «Heute erledigt»', async () => {
    await client.click('.hrow[data-id="belege"] [data-act="toggle"]')

    await client.waitFor('erledigt', async () => (await headings()).includes('Heute erledigt · 1'))
    expect(await headings()).toEqual(['Überfällig · 1', 'Termine heute · 2', 'Heute erledigt · 1'])
    const done = await client.api<CalendarItems[]>(`getDoneTasks(${today})`)
    expect(done.flatMap((result) => result.items)).toMatchObject([
      { id: 'belege', isCompleted: true },
    ])
    expect(done.flatMap((result) => result.items)[0]?.completedMs).toBeGreaterThan(today)
  })

  it('zeigt die erledigte Aufgabe nach dem Schliessen und Öffnen des Tabs wieder', async () => {
    await client.closeCalendarTab()
    await client.openCalendarTab()
    await client.click('.tb .seg [data-area="today"]')

    await client.waitForElements('.hrow', 4)
    expect(await headings()).toEqual(['Überfällig · 1', 'Termine heute · 2', 'Heute erledigt · 1'])
  })

  it('«Nächster Tag, 08:00» verlegt die überfällige Aufgabe auf morgen', async () => {
    await client.click('.hrow[data-id="garage"] [data-act="select"]')
    await client.waitForElements('.hd h2')

    await client.click('.hd [data-act="shift-next"]')

    await client.waitFor(
      'verlegt',
      async () => !(await rowTitles()).includes('Rechnung Garage bezahlen'),
    )
    expect(await stored('garage')).toMatchObject({
      startMs: atMinutes(tomorrow, 8 * 60),
      endMs: atMinutes(tomorrow, 8 * 60 + 30),
    })
    expect(await headings()).toEqual(['Termine heute · 2', 'Heute erledigt · 1'])
    expect((await client.texts('.hd .emp'))[0]).toContain('Wähle links einen Eintrag.')
  })

  it('zeigt einen Termin ohne «Erledigt», ohne Notiz und ohne Mail', async () => {
    await client.click('.hrow[data-id="sitzung"] [data-act="select"]')

    await client.waitForElements('.hd h2')
    expect(await client.texts('.hd .kind')).toEqual(['Termin · Arbeit'])
    expect((await client.texts('.hd .when'))[0]).toMatch(/, 12:00–13:00$/)
    expect((await client.texts('.hd > .acts button'))[0]).toBe('Nächster Tag, 08:00')
    expect(await client.texts('.hd h3')).toEqual([])
  })
})
