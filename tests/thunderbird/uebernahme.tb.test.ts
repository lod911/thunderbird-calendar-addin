// K7.1: Das Experiment `oldCalendar` ersetzt Thunderbirds Kalender und gibt ihn spurlos zurück
// (V49, V175 bis V179). Geprüft wird hier die Schnittstelle selbst; wohin die Wünsche führen,
// prüft `uebernahme-wege.tb.test.ts`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ics } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId = ''

interface SelfCheck {
  thunderbird: string
  checks: { name: string; isFound: boolean }[]
}
interface TakeOverResult {
  isTakenOver: boolean
  missing: string[]
}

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
/** Was Thunderbird vom alten Kalender zeigt; der Tagesplan steht nur im Mail-Tab */
const OLD_BUTTONS = ['#calendarButton', '#tasksButton']
const PREFS = ['calendar.alarms.show', 'calendar.itip.showImipBar']

// Geschaltet wird wie vom User: über die Einstellung; der Hintergrund übernimmt oder gibt zurück
const takeOver = () => client.setTakeover(true)
const release = () => client.setTakeover(false)
const shown = (selectors: string[]) => client.shownInMainWindows(selectors)
const prefs = () => client.boolPrefs(PREFS)
const requests = () => client.oldRequests()
const lastRequest = async () => (await requests()).at(-1)
async function expectRequest(what: string, expected: object): Promise<void> {
  await client.waitFor(what, async () => (await requests()).length > 0)
  expect(await lastRequest()).toMatchObject(expected)
}

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  calendarId = await client.createCalendar('Arbeit', '#1f6feb')
  await client.addIcs(calendarId, ics(MEETING))
  await client.addMail(MAIL)
  await client.openCalendarTab()
  // Die Prüfung beginnt mit dem alten Kalender: «Alles Alte wieder einblenden»
  await client.setTakeover(false)
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Selbstprüfung (V49)', () => {
  it('findet in diesem Thunderbird jede Stelle, an der die Übernahme hängt', async () => {
    const result = await client.old<SelfCheck>('selfCheck()')

    expect(result.thunderbird).toBe(thunderbird.version)
    expect(result.checks.filter((check) => !check.isFound)).toEqual([])
    expect(result.checks.map((check) => check.name)).toEqual([
      'tabmail.openTab',
      'tab:calendar',
      'tab:tasks',
      'openEventDialog',
      'calendarExtract.extractFromEmail',
      '#calendarButton',
      '#tasksButton',
      '#spacesPopupButtonCalendar',
      '#spacesPopupButtonTasks',
      '#today-pane-panel',
      '#today-splitter',
      '#calendar-status-todaypane-button',
      'pref:calendar.alarms.show',
      'pref:calendar.itip.showImipBar',
      'alarm-service',
    ])
  })

  it('lässt vor der Übernahme alles Alte, wie es ist', async () => {
    expect(await client.old<boolean>('isTakenOver()')).toBe(false)
    expect(await shown(OLD_BUTTONS)).toEqual([[true, true]])
    expect(await prefs()).toEqual([
      { value: true, isSetByUser: false },
      { value: true, isSetByUser: false },
    ])
  })
})

describe('Übernahme (V175, V176)', () => {
  it('schliesst die offenen alten Tabs, blendet Thunderbirds Knöpfe aus und lässt den eigenen', async () => {
    await client.openOldTab('calendar')
    await client.openOldTab('tasks')
    expect(await client.oldTabs()).toEqual(['calendar', 'tasks'])
    await client.openCalendarTab()
    await client.watchOldRequests()

    await takeOver()

    expect(await client.old<boolean>('isTakenOver()')).toBe(true)
    expect(await client.oldTabs()).toEqual([])
    expect(await shown(OLD_BUTTONS)).toEqual([[false, false]])
    expect(await client.spaceButtonTitle()).toBe('Linus-Kalender')
    expect(await client.isCalendarTabShown()).toBe(true)
    // An die Stelle der alten Tabs tritt der Kalender-Tab; sie lagen im Hintergrund
    await expectRequest('Wunsch statt der alten Tabs', { kind: 'calendarTab', isBackground: true })
    expect(await requests()).toHaveLength(1)
  })

  it('blendet den Tagesplan im Mail-Tab aus, samt seinem Knopf in der Statusleiste', async () => {
    await client.showMail(MAIL.subject)

    expect(
      await shown(['#today-pane-panel', '#today-splitter', '#calendar-status-todaypane-button']),
    ).toEqual([[false, false, false]])

    await client.openCalendarTab()
  })

  it('stellt Erinnerungsdialog und Einladungsleiste nur für die Sitzung ab (V178)', async () => {
    // Nichts davon steht im Profil: Nach einem Absturz oder dem Entfernen gilt wieder der Standard
    expect(await prefs()).toEqual([
      { value: false, isSetByUser: false },
      { value: false, isSetByUser: false },
    ])
    expect(await client.savedPrefsFile()).not.toMatch(/calendar\.alarms\.show|showImipBar/)
  })

  it('stellt zurück, was die Einladungsleiste wieder einschaltet (V49)', async () => {
    await client.chrome(`Services.prefs.setBoolPref('calendar.itip.showImipBar', true);`)

    await client.waitFor('wieder abgestellt', async () => (await prefs())[1]?.value === false)
    expect((await prefs())[1]).toEqual({ value: false, isSetByUser: false })
  })

  it('ist ein zweites Mal aufgerufen dasselbe', async () => {
    expect(await client.old<TakeOverResult>('takeOver()')).toEqual({
      isTakenOver: true,
      missing: [],
      total: 15,
    })
    expect(await shown(OLD_BUTTONS)).toEqual([[false, false]])
  })
})

describe('Was den alten Kalender öffnen will, wird gemeldet (V175)', () => {
  it('meldet den alten Kalender-Tab und öffnet ihn nicht', async () => {
    await client.watchOldRequests()

    await client.openOldTab('calendar')

    await expectRequest('Wunsch Kalender-Tab', { kind: 'calendarTab' })
    expect(await client.oldTabs()).toEqual([])
  })

  it('meldet den alten Aufgaben-Tab und öffnet ihn nicht', async () => {
    await client.watchOldRequests()

    await client.openOldTab('tasks')

    await expectRequest('Wunsch Aufgaben-Tab', { kind: 'tasksTab' })
    expect(await client.oldTabs()).toEqual([])
  })

  it('meldet «Neuer Termin» und «Neue Aufgabe» und öffnet Thunderbirds Fenster nicht', async () => {
    // Der Befehl hinter Ctrl+I, dem Menü «Termine und Aufgaben» und dem Anwendungsmenü
    await client.watchOldRequests()
    await client.chrome(
      `Services.wm.getMostRecentWindow('mail:3pane').goDoCommand('calendar_new_event_command');`,
    )
    await expectRequest('Wunsch neuer Termin', { kind: 'newItem', type: 'event' })

    // … und hinter Ctrl+D
    await client.watchOldRequests()
    await client.chrome(
      `Services.wm.getMostRecentWindow('mail:3pane').goDoCommand('calendar_new_todo_command');`,
    )
    await expectRequest('Wunsch neue Aufgabe', { kind: 'newItem', type: 'task' })

    expect(await client.oldItemWindows()).toBe(0)
  })

  it('meldet das Öffnen eines Eintrags mit seiner Kennung', async () => {
    await client.watchOldRequests()

    await client.chrome(
      `const { cal } = ChromeUtils.importESModule('resource:///modules/calendar/calUtils.sys.mjs');
       const calendar = cal.manager.getCalendarById(arguments[0]);
       const item = await calendar.getItem('sitzung');
       Services.wm.getMostRecentWindow('mail:3pane').modifyEventWithDialog(item, true);`,
      [calendarId],
    )

    await expectRequest('Wunsch Eintrag öffnen', {
      kind: 'openItem',
      type: 'event',
      calendarId,
      id: 'sitzung',
      recurrenceId: null,
      startMs: today + 10 * 3_600_000,
    })
    expect(await client.oldItemWindows()).toBe(0)
  })

  it('meldet «Umwandeln in» mit der Nummer der Mail und der gewählten Art', async () => {
    const messageId = await client.messageNumber(MAIL.messageId)
    for (const [isEvent, type] of [
      [true, 'event'],
      [false, 'task'],
    ] as const) {
      await client.watchOldRequests()

      await client.convertMail(MAIL.messageId, isEvent)

      await expectRequest(`Wunsch aus der Mail (${type})`, { kind: 'fromMail', type, messageId })
    }
    expect(await client.oldItemWindows()).toBe(0)
    // Der Hintergrund hat dafür das Fenster bei der Mail geöffnet; das prüft die andere Datei
    await client.waitFor('Fenster bei der Mail', () => client.isMailWindowOpen())
    await client.closePopups('?mail=')
  })

  it('behandelt ein zweites Hauptfenster gleich', async () => {
    await client.openOldTab('calendar')
    await client.waitFor('Wunsch aus dem ersten Fenster', async () => (await requests()).length > 0)
    const first = (await lastRequest())?.windowId
    // Solange das zweite Fenster vorn ist, erreicht die Prüfung die Seite des Kalender-Tabs nicht
    await client.watchOldRequests()
    await client.openSecondMainWindow()
    try {
      expect(await shown(OLD_BUTTONS)).toEqual([
        [false, false],
        [false, false],
      ])

      await client.openOldTab('tasks', 'second')

      expect(await client.oldTabs('second')).toEqual([])
    } finally {
      await client.closeSecondMainWindow()
    }
    await expectRequest('Wunsch aus dem zweiten Fenster', { kind: 'tasksTab' })
    const second = (await lastRequest())?.windowId
    expect(typeof first).toBe('number')
    expect(typeof second).toBe('number')
    expect(second).not.toBe(first)
  })

  it('hält ein geschlossenes Fenster nicht im Speicher (V195)', async () => {
    await client.openSecondMainWindow()
    await client.chrome(
      `const wins = [...Services.wm.getEnumerator('mail:3pane')];
       wins[0].linusTestClosed = Cu.getWeakReference(wins[1]);`,
    )

    await client.closeSecondMainWindow()

    const isFreed = () =>
      client.chrome<boolean>(
        `Cu.forceGC();
         Cu.forceCC();
         await new Promise((resolve) => Cu.schedulePreciseShrinkingGC(resolve));
         return Services.wm.getMostRecentWindow('mail:3pane').linusTestClosed.get() === null;`,
      )
    await client.waitFor('Fenster freigegeben', isFreed, 30_000)
  })
})

describe('Rücknahme (V178)', () => {
  it('bringt alles zurück, ohne Neustart, sobald die Einstellung es verlangt', async () => {
    await release()

    expect(await client.old<boolean>('isTakenOver()')).toBe(false)
    expect(await shown(OLD_BUTTONS)).toEqual([[true, true]])
    expect(await prefs()).toEqual([
      { value: true, isSetByUser: false },
      { value: true, isSetByUser: false },
    ])

    await client.openOldTab('calendar')
    expect(await client.oldTabs()).toEqual(['calendar'])
    await client.closeOldTabs()
    await client.openCalendarTab()
  })

  it('lässt, was der User selbst abgestellt hatte, wie es war', async () => {
    await client.chrome(`Services.prefs.setBoolPref('calendar.itip.showImipBar', false);`)

    await takeOver()
    expect((await prefs())[1]).toEqual({ value: false, isSetByUser: true })
    await release()

    expect(await prefs()).toEqual([
      { value: true, isSetByUser: false },
      { value: false, isSetByUser: true },
    ])
    await client.chrome(`Services.prefs.clearUserPref('calendar.itip.showImipBar');`)
  })

  it('bringt alles zurück, wenn das Add-in abgeschaltet wird, und übernimmt nach dem Einschalten wieder', async () => {
    await takeOver()
    expect(await shown(OLD_BUTTONS)).toEqual([[false, false]])

    await client.setAddonEnabled(false)

    expect(await shown(OLD_BUTTONS)).toEqual([[true, true]])
    expect(await prefs()).toEqual([
      { value: true, isSetByUser: false },
      { value: true, isSetByUser: false },
    ])
    await client.openOldTab('calendar')
    expect(await client.oldTabs()).toEqual(['calendar'])
    await client.closeOldTabs()

    await client.setAddonEnabled(true)

    // Die Einstellung steht noch auf «übernehmen»: Der Hintergrund richtet es beim Start ein
    await client.waitFor('wieder übernommen', async () =>
      (await shown(OLD_BUTTONS)).flat().every((isShown) => !isShown),
    )
    await client.openCalendarTab()
    expect(await client.old<boolean>('isTakenOver()')).toBe(true)
    expect(await prefs()).toEqual([
      { value: false, isSetByUser: false },
      { value: false, isSetByUser: false },
    ])
  })
})
