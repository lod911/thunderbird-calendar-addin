// K6.1: Schnellaktionen im Rechtsklick-Menü einer Mail, im echten Thunderbird. Alles erfunden; es
// wird nichts gesendet und nichts empfangen.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CalendarItems, Item } from '../../src/core/calendar/types'
import { quickDay, quickLabel, ruleOfDay } from '../../src/core/quick/quick'
import { atMinutes, startOfDay } from '../../src/core/time/days'
import { addDays } from '../../src/core/time/week'
import { t } from '../support/texts'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId: string

const now = Date.now()
const today = startOfDay(now)
const MAIL = {
  messageId: 'uebergabe-17@example.com',
  subject: 'Übergabe Umbau',
  from: 'Petra Keller <petra.keller@example.com>',
  date: new Date(today - 2 * 3_600_000),
  body: ['Guten Tag Herr Muster', '', 'Wann passt Ihnen die Übergabe?', '', 'Petra Keller'].join(
    '\r\n',
  ),
}
/** Diese Mail nennt einen Tag in drei Tagen, um 14 Uhr */
const later = new Date(addDays(today, 3))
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
const SECOND = {
  messageId: 'kauf-18@example.com',
  subject: 'Kauf & Verkauf',
  from: 'Rita Beispiel <rita@example.com>',
  date: new Date(today - 3 * 3_600_000),
  body: `Passt Ihnen der ${later.getDate()}. ${GERMAN_MONTHS[later.getMonth()]} ${later.getFullYear()} um 14 Uhr?`,
}
const TITLE = 'Schnellaktionen für «Übergabe Umbau»'
const FIXED = [
  'Aufgabe: nächster Tag, 08:00',
  'Aufgabe: Freitag, 08:00',
  'Aufgabe: nächste Woche, 08:00',
  '—',
  'Aufgabe …',
  'Termin …',
]
const RECENT = quickLabel(
  {
    type: 'task',
    rule: ruleOfDay(later.getTime(), now) ?? 'days3',
    minute: 14 * 60,
    calendarId: null,
  },
  [],
  t,
)

const tasks = async (): Promise<Item[]> =>
  (await client.api<CalendarItems[]>('getTasks("all")')).flatMap((result) => result.items)
const windowOpen = () => client.waitFor('Fenster bei der Mail', () => client.isMailWindowOpen())
const windowClosed = (timeoutMs?: number) =>
  client.waitFor(
    'Fenster bei der Mail geschlossen',
    async () => !(await client.isMailWindowOpen()),
    timeoutMs,
  )
const toast = () =>
  client.inMailWindow(async () => (await client.waitForElements('.toast .msg'))[0])

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  calendarId = await client.createCalendar('Arbeit', '#1f6feb')
  await client.addMail(MAIL)
  await client.addMail(SECOND)
  await client.showMail(MAIL.subject)
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Schnellaktionen im Rechtsklick-Menü einer Mail (V162)', () => {
  it('nennt in der Nachrichtenliste den Betreff und bietet drei Aufgaben, «Aufgabe …» und «Termin …»', async () => {
    const menu = await client.quickMenu('list', { title: TITLE })

    expect(menu).toMatchObject({ title: TITLE, rows: FIXED, disabled: [] })
  })

  it('zeigt das Menü auch auf dem Text der gezeigten Mail', async () => {
    const menu = await client.quickMenu('page', { title: TITLE })

    expect(menu).toMatchObject({ title: TITLE, rows: FIXED, disabled: [] })
  })

  it('heisst «Linus-Kalender» und steht zuoberst, gleich unter der Zeile mit den Symbolen (K8.7)', async () => {
    const TOP = { label: 'Linus-Kalender', top: ['Linus-Kalender'] }

    expect(await client.quickMenu('list', { title: TITLE })).toMatchObject(TOP)
    // In der gezeigten Mail erscheint das Menü erst, wenn das Hintergrundskript geantwortet hat
    expect(await client.quickMenu('page', { title: TITLE })).toMatchObject(TOP)
  })

  it('lässt es weg, wenn mehrere Mails gewählt sind', async () => {
    await client.selectMails([MAIL.subject, SECOND.subject])

    expect(await client.quickMenu('list')).toBeNull()

    await client.showMail(MAIL.subject)
  })

  it('beschriftet das Menü auch, nachdem das Hintergrundskript geschlafen hat', async () => {
    await client.terminateBackground()

    const menu = await client.quickMenu('list', { title: TITLE })

    expect(menu?.rows).toEqual(FIXED)
  })
})

describe('Schnellaktion ausführen (V163, V164)', () => {
  it('legt mit einem Klick die Aufgabe an und meldet es in einem kleinen Fenster', async () => {
    await client.quickMenu('list', { title: TITLE, choose: 'Aufgabe: nächster Tag, 08:00' })

    await windowOpen()
    expect(await toast()).toMatch(/^Aufgabe erstellt: .+, 08:00$/)
    expect(await client.inMailWindow(() => client.texts('.toast button'))).toEqual([
      'Rückgängig',
      'Bearbeiten',
    ])
    expect(await client.inMailWindow(() => client.texts('.panel'))).toEqual([])
    expect(await client.mailWindowHeight()).toBeLessThan(260)
    await client.screenshotMailWindow('schnellaktion-meldung.png')

    const saved = (await client.inMailWindow(tasks)).filter(
      (task) => task.title === 'Übergabe Umbau',
    )
    expect(saved).toHaveLength(1)
    const start = atMinutes(quickDay('next', now), 8 * 60)
    expect(saved[0]).toMatchObject({
      calendarId,
      type: 'task',
      startMs: start,
      endMs: start + 30 * 60_000,
      isAllDay: false,
    })
    const stored = (await client.storedIcs(calendarId, saved[0]?.id ?? '')) ?? ''
    expect(stored).toContain('X-LINUS-MAIL-ID:uebergabe-17@example.com')
    expect(stored.replace(/\r\n /g, '')).toContain('Wann passt Ihnen die Übergabe?')
    expect(stored).toContain('TRIGGER:-PT30M')
  })

  it('schliesst das Fenster nach sieben Sekunden von selbst', async () => {
    await windowClosed(12_000)

    // Die Mail bleibt gezeigt, der Kalender-Tab kommt nicht nach vorn
    expect(await client.isCalendarTabShown()).toBe(false)
  })

  it('nimmt die Aufgabe mit «Rückgängig» zurück', async () => {
    await client.quickMenu('list', { title: TITLE, choose: 'Aufgabe: Freitag, 08:00' })
    await windowOpen()
    await toast()
    const before = (await client.inMailWindow(tasks)).length

    await client.inMailWindow(() => client.click('.toast [data-act="undo"]'))

    await windowClosed()
    await client.openCalendarTab()
    expect(await tasks()).toHaveLength(before - 1)
    await client.showMail(MAIL.subject)
  })

  it('zeigt mit «Bearbeiten» im selben Fenster das Feld zum Eintrag', async () => {
    await client.setDark(true)
    await client.quickMenu('list', { title: TITLE, choose: 'Aufgabe: nächste Woche, 08:00' })
    await windowOpen()
    await toast()
    await client.screenshotMailWindow('schnellaktion-meldung-dunkel.png')

    await client.inMailWindow(() => client.click('.toast [data-act="more"]'))

    await client.inMailWindow(() => client.waitForElements('.panel'))
    await client.waitFor('Fenster hoch', async () => (await client.mailWindowHeight()) > 600)
    expect(await client.inMailWindow(() => client.values('.panel [data-f="title"]'))).toEqual([
      'Übergabe Umbau',
    ])
    expect(await client.inMailWindow(() => client.values('.panel [data-f="startTime"]'))).toEqual([
      '08:00',
    ])
    // Das Feld füllt das Fenster in der ganzen Breite
    const layout = await client.inMailWindow(() =>
      client.page<{ width: number; parts: [string, number, number][] }>(
        `const round = (value) => Math.round(value);
         return {
           width: content.innerWidth,
           parts: [...content.document.querySelector('.mailwin .body').children].map((part) => {
             const box = part.getBoundingClientRect();
             return [part.className, round(box.left), round(box.width)];
           }),
         };`,
      ),
    )
    expect(layout.parts).toEqual([['panel', 0, layout.width]])
    await client.screenshotMailWindow('schnellaktion-bearbeiten-dunkel.png')

    await client.inMailWindow(() => client.click('.panel [data-act="cancel"]'))

    await windowClosed()
    await client.setDark(false)
  })

  it('öffnet für «Termin …» das Fenster mit dem Feld', async () => {
    await client.quickMenu('list', { title: TITLE, choose: 'Termin …' })

    await windowOpen()
    await client.inMailWindow(async () => {
      await client.waitForElements('.panel')
      expect(await client.values('.panel [data-f="title"]')).toEqual(['Übergabe Umbau'])
      expect(await client.texts('.panel .ph .seg [aria-pressed="true"]')).toEqual(['Termin'])
      await client.click('.panel [data-act="cancel"]')
    })
    await windowClosed()
  })
})

describe('«Zuletzt verwendet» (V165)', () => {
  it('merkt, was aus einer Mail über das Feld gespeichert wurde, und bietet es im Menü an', async () => {
    await client.showMail(SECOND.subject)
    await client.chooseMailAction('Aufgabe')
    await client.inMailWindow(async () => {
      await client.waitForElements('.panel')
      expect(await client.values('.panel [data-f="startTime"]')).toEqual(['14:00'])
      await client.click('.panel [data-act="save"]')
      await client.waitForElements('.toast .msg')
    })
    await windowClosed(12_000)
    await client.showMail(MAIL.subject)

    const menu = await client.quickMenu('list', { title: TITLE })

    expect(menu?.rows).toEqual([...FIXED, '—', 'Zuletzt verwendet', RECENT])
    expect(menu?.disabled).toEqual(['Zuletzt verwendet'])
  })

  it('legt aus der gemerkten Zeile eine Aufgabe zur gemerkten Zeit an', async () => {
    await client.quickMenu('list', { title: TITLE, choose: RECENT })

    await windowOpen()
    expect(await toast()).toMatch(/^Aufgabe erstellt: .+, 14:00$/)
    const start = atMinutes(later.getTime(), 14 * 60)
    const saved = (await client.inMailWindow(tasks)).filter(
      (task) => task.title === 'Übergabe Umbau' && task.startMs === start,
    )
    expect(saved).toHaveLength(1)
    await client.inMailWindow(() => client.click('.toast [data-act="undo"]'))
    await windowClosed()
  })

  it('schreibt ein Und-Zeichen im Betreff so, wie es dasteht', async () => {
    await client.showMail(SECOND.subject)

    const menu = await client.quickMenu('list', {
      title: 'Schnellaktionen für «Kauf & Verkauf»',
    })

    expect(menu?.title).toBe('Schnellaktionen für «Kauf & Verkauf»')
  })
})
