// K4.2: Aufgabe und Termin aus der Mail, im echten Thunderbird. Alles erfunden; es wird nichts
// gesendet und nichts empfangen.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CalendarItems, Item } from '../../src/core/calendar/types'
import { atMinutes, startOfDay } from '../../src/core/time/days'
import { addDays } from '../../src/core/time/week'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId: string

const today = startOfDay(Date.now())
/** Die Mail nennt ein festes Datum mit Uhrzeit, drei Wochen nach heute */
const meetingDay = addDays(today, 21)
const meeting = new Date(meetingDay)
const GERMAN_MONTHS = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
]
const dateInText = `${meeting.getDate()}. ${GERMAN_MONTHS[meeting.getMonth()]} ${meeting.getFullYear()}`
const BODY = [
  'Guten Tag Herr Muster',
  '',
  `Passt Ihnen der ${dateInText} um 10 Uhr an der Seestrasse 12 für die Übergabe?`,
  '',
  'Freundliche Grüsse',
  'Petra Keller',
].join('\r\n')
const MAIL = {
  messageId: 'uebergabe-17@example.com',
  subject: 'Übergabe Umbau',
  from: 'Petra Keller <petra.keller@example.com>',
  date: new Date(today - 2 * 3_600_000),
  body: BODY,
}

const panel = (name: string) => `.panel [data-f="${name}"]`
const tasks = async (): Promise<Item[]> =>
  (await client.api<CalendarItems[]>('getTasks("all")')).flatMap((result) => result.items)
const events = async (): Promise<Item[]> =>
  (await client.api<CalendarItems[]>(`getItems(${meetingDay}, ${addDays(meetingDay, 1)})`)).flatMap(
    (result) => result.items,
  )
const windowClosed = () =>
  client.waitFor('Fenster bei der Mail geschlossen', async () => !(await client.isMailWindowOpen()))

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  calendarId = await client.createCalendar('Arbeit', '#1f6feb')
  await client.addMail(MAIL)
  await client.showMail(MAIL.subject)
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Aufgabe und Termin aus der Mail im echten Thunderbird', () => {
  it('zeigt bei der Mail den Knopf «Termin / Aufgabe» mit den zwei Zeilen und «Befehle …»', async () => {
    const { label, items } = await client.mailAction()
    expect(label.trimEnd()).toBe('Termin / Aufgabe')
    expect(items).toEqual(['Termin', 'Aufgabe', 'Befehle …'])
  })

  // Unter Windows lag der Pfeil des Menüs auf den letzten Buchstaben der Beschriftung
  it('lässt zwischen der Beschriftung und dem Pfeil des Menüs Platz (K9.9)', async () => {
    const layout = await client.mailActionLayout()
    expect(layout.tooltip).toBe('Termin / Aufgabe')
    expect(layout.label).toBe('Termin / Aufgabe\u2003')
    // Thunderbird 162 zeichnet den Pfeil in die letzten 18 Pixel; davor bleibt eine Lücke
    expect(layout.roomPx).toBeGreaterThanOrEqual(30)
  })

  it('öffnet für «Termin» ein kleines Fenster mit dem vorausgefüllten Feld', async () => {
    await client.chooseMailAction('Termin')

    await client.inMailWindow(async () => {
      await client.waitForElements('.panel')
      expect(await client.values(panel('title'))).toEqual(['Übergabe Umbau'])
      expect(await client.texts('.panel .ph .seg [aria-pressed="true"]')).toEqual(['Termin'])
      expect(await client.texts('.panel [data-part="finds"] .lb')).toEqual([
        'Im Mailtext gefunden (Vorschlag, bitte prüfen)',
      ])
      expect(await client.texts('.panel .find[aria-pressed="true"] .muted')).toEqual([
        '· Datum und Zeit vollständig',
      ])
      expect(await client.texts('.panel .find mark')).toEqual([`${dateInText} um 10 Uhr`])
      expect(await client.values(panel('startTime'))).toEqual(['10:00'])
      expect(await client.values(panel('endTime'))).toEqual(['11:00'])
      expect(await client.values(panel('location'))).toEqual(['Seestrasse 12'])
      expect(await client.texts('.panel .exc .xh b')).toEqual(['Übergabe Umbau'])
      expect((await client.texts('.panel .exc .xq'))[0]).toContain(
        'an der Seestrasse 12 für die Übergabe?',
      )
      expect((await client.texts('.panel .exc .xq'))[0]).toContain('Freundliche Grüsse')
    })
    // Die Mail bleibt daneben lesbar: Das Hauptfenster zeigt weiter den Mail-Tab
    expect(await client.isCalendarTabShown()).toBe(false)
    expect(await client.mailWindowWidth()).toBeLessThan(600)
    await client.screenshotMailWindow('mail-fenster-termin.png')
  })

  it('wächst für das Overlay «Wann?» und schrumpft danach wieder', async () => {
    await client.inMailWindow(() => client.click(panel('start')))
    await client.waitFor('Fenster breit', async () => (await client.mailWindowWidth()) > 1000)
    await client.inMailWindow(() => client.waitForElements('.pick'))
    await client.screenshotMailWindow('mail-fenster-wann.png')

    expect(await client.inMailWindow(() => client.click('.pick [data-pick="cancel"]'))).toBe(true)

    await client.waitFor(
      'Fenster wieder schmal',
      async () => (await client.mailWindowWidth()) < 600,
    )
    expect(await client.inMailWindow(() => client.values(panel('title')))).toEqual([
      'Übergabe Umbau',
    ])
  })

  it('speichert den Termin mit Mailverweis und Auszug, lesbar auch für andere Programme', async () => {
    await client.inMailWindow(() => client.click('.panel [data-act="save"]'))

    const saved = await client.waitFor('Termin gespeichert', async () =>
      (await client.inMailWindow(events)).find((entry) => entry.title === 'Übergabe Umbau'),
    )
    expect(saved).toMatchObject({
      type: 'event',
      startMs: atMinutes(meetingDay, 10 * 60),
      endMs: atMinutes(meetingDay, 11 * 60),
      location: 'Seestrasse 12',
    })
    const stored = (await client.storedIcs(calendarId, saved.id)) ?? ''
    expect(stored).toContain('X-LINUS-MAIL-ID:uebergabe-17@example.com')
    expect(stored).toMatch(/X-LINUS-MAIL-EXCERPT:%7B%22from%22/)
    // Die Beschreibung trägt den Auszug als Text
    const description = stored.replace(/\r\n /g, '')
    expect(description).toMatch(
      /DESCRIPTION:--- Auszug der Mail ---\\nÜbergabe Umbau\\nPetra Keller/,
    )
    expect(description).toContain('an der Seestrasse 12 für die Übergabe?')
  })

  it('meldet im Fenster mit «Rückgängig» und «Im Kalender zeigen»', async () => {
    await client.inMailWindow(async () => {
      expect((await client.waitForElements('.toast .msg'))[0]).toMatch(
        /^Termin gespeichert in «Arbeit»: .+, 10:00–11:00$/,
      )
      expect(await client.texts('.toast button')).toEqual(['Rückgängig', 'Im Kalender zeigen'])
      expect(await client.texts('.panel')).toEqual([])
    })
    await client.screenshotMailWindow('mail-fenster-gespeichert.png')
  })

  it('zeigt den Eintrag auf Wunsch im Kalender: seine Woche, gewählt; das Fenster schliesst', async () => {
    await client.inMailWindow(() => client.click('.toast [data-act="more"]'))

    await windowClosed()
    await client.waitFor('Kalender-Tab vorn', () => client.isCalendarTabShown())
    const chosen = await client.waitForElements('.blk.sel')
    expect(chosen[0]).toContain('Übergabe Umbau')
    await client.screenshot('mail-im-kalender-gezeigt.png')
  })

  it('zeigt beim Bearbeiten die Notiz für sich und den Auszug darunter', async () => {
    await client.press('.blk.sel')
    await client.waitForElements('.panel')

    expect(await client.texts('.panel label[for="lk-description"]')).toEqual(['Eigene Notiz'])
    expect(await client.texts('.panel .exc summary b')).toEqual(['Auszug der Mail'])
    expect((await client.texts('.panel .exc .xq'))[0]).toContain('Freundliche Grüsse')
    // Der Auszug steht nicht in der Notiz
    expect((await client.texts('.panel .note'))[0] ?? '').not.toContain('Auszug der Mail')
    await client.show('.panel .exc')
    await client.screenshot('mail-eintrag-im-feld.png')
  })

  it('öffnet die Mail über ihre Kennung in einem eigenen Tab', async () => {
    expect(await client.messageTabCount()).toBe(0)

    await client.click('.panel [data-act="mail-open"]')

    await client.waitFor('Mail-Tab offen', async () => (await client.messageTabCount()) === 1)
  })

  it('zeigt die Mail in ihrem Ordner, auch nachdem sie verschoben wurde', async () => {
    await client.moveMail(MAIL.subject, 'Abgelegt')
    await client.openCalendarTab()
    await client.waitForElements('.panel [data-act="mail-show"]')
    const tabsBefore = await client.messageTabCount()

    await client.click('.panel [data-act="mail-show"]')

    await client.waitFor(
      'Mail in ihrem Ordner gewählt und daneben gezeigt',
      async () => (await client.selectedMail())?.shown === MAIL.subject,
    )
    expect(await client.selectedMail()).toEqual({
      folder: 'Abgelegt',
      subject: MAIL.subject,
      shown: MAIL.subject,
    })
    // Kein weiterer Tab mit der Mail: Sie steht in der Liste ihres Ordners
    expect(await client.messageTabCount()).toBe(tabsBefore)

    await client.moveMail(MAIL.subject, 'Post')
    await client.openCalendarTab()
  })

  it('öffnet für «Aufgabe» das Fenster im dunklen Farbschema und schliesst es mit «Abbrechen»', async () => {
    await client.setDark(true)
    await client.showMail(MAIL.subject)
    await client.chooseMailAction('Aufgabe')

    await client.inMailWindow(async () => {
      await client.waitForElements('.panel')
      expect(await client.texts('.panel .ph .seg [aria-pressed="true"]')).toEqual(['Aufgabe'])
      expect(await client.values(panel('startTime'))).toEqual(['10:00'])
    })
    await client.screenshotMailWindow('mail-fenster-aufgabe-dunkel.png')

    await client.inMailWindow(() => client.click('.panel [data-act="cancel"]'))

    await windowClosed()
    await client.setDark(false)
    expect((await tasksInTab()).filter((task) => task.title === 'Übergabe Umbau')).toEqual([])
  })

  it('sagt «Mail nicht mehr vorhanden», wenn sie nirgends mehr liegt', async () => {
    await client.showMail(MAIL.subject)
    await client.deleteShownMail()
    await client.openCalendarTab()
    await client.waitForElements('.panel [data-act="mail-open"]')

    await client.click('.panel [data-act="mail-open"]')

    expect(await client.waitForElements('.panel [data-note="mail-gone"]')).toEqual([
      'Mail nicht mehr vorhanden',
    ])
  })
})

/** Die Aufgaben, gelesen über den Kalender-Tab */
async function tasksInTab(): Promise<Item[]> {
  await client.openCalendarTab()
  return tasks()
}
