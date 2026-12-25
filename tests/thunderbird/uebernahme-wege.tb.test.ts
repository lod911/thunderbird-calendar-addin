// K7.2: Jeder Wunsch an Thunderbirds eigenen Kalender landet am richtigen Ort in Linus-Kalender
// (V50, V180). Die Wünsche entstehen hier auf dem Weg, den Thunderbirds Knöpfe, Menüs und
// Tastenkürzel nehmen.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ics } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId = ''

const today = new Date().setHours(0, 0, 0, 0)
const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '')
const MEETING = `BEGIN:VEVENT
UID:sitzung
DTSTAMP:20270101T080000Z
SUMMARY:Sitzung
DTSTART:${stamp(today + 10 * 3_600_000)}
DTEND:${stamp(today + 11 * 3_600_000)}
END:VEVENT`
const MAIL = {
  messageId: 'umbau-7@example.com',
  subject: 'Umbau',
  from: 'Petra Keller <petra.keller@example.com>',
  date: new Date(today - 2 * 3_600_000),
  body: 'Guten Tag\r\n\r\nPasst Ihnen Freitag?\r\n',
}
const PRESSED_TYPE = '.panel .ph .seg [aria-pressed="true"]'

const command = (name: string) =>
  client.chrome(`Services.wm.getMostRecentWindow('mail:3pane').goDoCommand(arguments[0]);`, [name])
const tabShown = () => client.waitFor('Kalender-Tab vorn', () => client.isCalendarTabShown())
const area = () =>
  client.page<string | null>(
    `return content.document.querySelector('main.area')?.getAttribute('data-area') ?? null;`,
  )
async function closePanel(): Promise<void> {
  if ((await client.texts('.panel')).length > 0) await client.click('.panel [data-act="cancel"]')
  await client.waitFor('Feld zu', async () => (await client.texts('.panel')).length === 0)
}

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  calendarId = await client.createCalendar('Arbeit', '#1f6feb')
  await client.addIcs(calendarId, ics(MEETING))
  await client.addMail(MAIL)
  await client.openCalendarTab()
  await client.setTakeover(true)
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Wünsche an den alten Kalender landen in Linus-Kalender (V180)', () => {
  it('führt vom Mail-Tab aus statt in Thunderbirds Kalender in den Kalender-Tab', async () => {
    await client.showMail(MAIL.subject)
    expect(await client.isCalendarTabShown()).toBe(false)

    await client.openOldTab('calendar')

    await tabShown()
    expect(await client.oldTabs()).toEqual([])
    expect(await client.calendarTabCount()).toBe(1)
  })

  it('führt statt in Thunderbirds Aufgaben in den Bereich Planen mit der Aufgabenliste', async () => {
    await client.click('button[data-area="today"]')
    await client.waitFor('Bereich Heute', async () => (await area()) === 'today')
    await client.showMail(MAIL.subject)

    await client.openOldTab('tasks')

    await tabShown()
    await client.waitFor('Bereich Planen', async () => (await area()) === 'plan')
    expect(await client.texts('.side')).toHaveLength(1)
    expect(await client.oldTabs()).toEqual([])
  })

  it.each([
    ['calendar_new_event_command', 'Termin'],
    ['calendar_new_todo_command', 'Aufgabe'],
  ])('öffnet für Thunderbirds Befehl «%s» das seitliche Feld: %s', async (name, type) => {
    await client.showMail(MAIL.subject)

    await command(name)

    await tabShown()
    expect(await client.waitForElements(PRESSED_TYPE)).toEqual([type])
    expect(await client.oldItemWindows()).toBe(0)
    await closePanel()
  })

  it('zeigt einen Eintrag, den Thunderbird öffnen wollte: gewählt, mit offenem Feld', async () => {
    await client.showMail(MAIL.subject)

    await client.chrome(
      `const { cal } = ChromeUtils.importESModule('resource:///modules/calendar/calUtils.sys.mjs');
       const item = await cal.manager.getCalendarById(arguments[0]).getItem('sitzung');
       Services.wm.getMostRecentWindow('mail:3pane').modifyEventWithDialog(item, true);`,
      [calendarId],
    )

    await tabShown()
    await client.waitForElements('.panel [data-f="title"]')
    expect(await client.values('.panel [data-f="title"]')).toEqual(['Sitzung'])
    expect(await client.texts('[data-item="sitzung"].sel')).toHaveLength(1)
    expect(await client.oldItemWindows()).toBe(0)
    await closePanel()
  })

  it.each([
    [true, 'Termin'],
    [false, 'Aufgabe'],
  ])('öffnet für «Umwandeln in» das Fenster bei der Mail (Termin: %s)', async (isEvent, type) => {
    await client.showMail(MAIL.subject)

    await client.convertMail(MAIL.messageId, isEvent)

    await client.waitFor('Fenster bei der Mail', () => client.isMailWindowOpen())
    await client.inMailWindow(async () => {
      await client.waitForElements('.panel [data-f="title"]')
      expect(await client.values('.panel [data-f="title"]')).toEqual(['Umbau'])
      expect(await client.texts(PRESSED_TYPE)).toEqual([type])
    })
    expect(await client.oldItemWindows()).toBe(0)
    await client.closePopups('?mail=')
    await client.waitFor('Fenster zu', async () => !(await client.isMailWindowOpen()))
  })

  it('weckt für einen Wunsch den schlafenden Hintergrund; die Übernahme bleibt', async () => {
    await client.showMail(MAIL.subject)
    await client.terminateBackground()
    expect(await client.isBackgroundRunning()).toBe(false)

    await client.openOldTab('calendar')

    await tabShown()
    expect(await client.old<boolean>('isTakenOver()')).toBe(true)
    expect(await client.shownInMainWindows(['#calendarButton'])).toEqual([[false]])
  })

  it('öffnet den Kalender-Tab im Fenster, aus dem der Wunsch kam', async () => {
    await client.openSecondMainWindow()
    try {
      expect(await client.calendarTabsIn('second')).toBe(0)

      await client.openOldTab('calendar', 'second')

      await client.waitFor(
        'Kalender-Tab im zweiten Fenster',
        async () => (await client.calendarTabsIn('second')) === 1,
      )
      expect(await client.oldTabs('second')).toEqual([])
    } finally {
      await client.closeSecondMainWindow()
    }
    expect(await client.calendarTabCount()).toBe(1)
  })
})

describe('Ein alter Tab, den Thunderbird beim Start wiederherstellt (V179)', () => {
  it('bekommt als Ersatz den Kalender-Tab im Hintergrund, wenn das Fenster noch keinen hat', async () => {
    await client.closeCalendarTab()
    await client.showMail(MAIL.subject)

    // So ruft Thunderbird beim Wiederherstellen eines Tabs, der im Hintergrund lag
    await client.chrome(
      `Services.wm.getMostRecentWindow('mail:3pane').document.getElementById('tabmail')
         .openTab('calendar', { background: true });`,
    )

    await client.waitFor('Kalender-Tab offen', async () => (await client.calendarTabCount()) === 1)
    expect(await client.oldTabs()).toEqual([])
    // Die Mail bleibt vorn
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(await client.isCalendarTabShown()).toBe(false)
  })

  it('öffnet keinen zweiten, wenn das Fenster schon einen Kalender-Tab hat', async () => {
    await client.chrome(
      `Services.wm.getMostRecentWindow('mail:3pane').document.getElementById('tabmail')
         .openTab('tasks', { background: true });`,
    )

    await new Promise((resolve) => setTimeout(resolve, 800))
    expect(await client.calendarTabCount()).toBe(1)
    expect(await client.isCalendarTabShown()).toBe(false)
  })
})
