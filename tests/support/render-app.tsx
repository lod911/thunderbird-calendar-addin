// Stellt den Kalender-Tab mit einer Attrappe von calendarData in den Browser der Tests.
import { render } from 'preact'
import { type ReminderWorkApi, settleReminder } from '../../src/background/reminder-work'
import type {
  AboutServices,
  MailServices,
  MailWindowServices,
  ReminderServices,
  ShowArea,
  ShowRequest,
  SiblingServices,
} from '../../src/calendar/app-context'
import { CalendarApp } from '../../src/calendar/CalendarApp'
import { CommandWindow, MailWindow, NoticeWindow } from '../../src/calendar/mail/MailWindow'
import { ReminderWindow } from '../../src/calendar/reminder/ReminderWindow'
import { SettingsPage } from '../../src/calendar/settings/SettingsPage'
import { TasksApp } from '../../src/calendar/tasks/TasksApp'
import type { AssignRequest } from '../../src/core/assign/assign'
import type { SetupCommand } from '../../src/core/calendar/setup-menu'
import type { Calendar, Item, ItemType } from '../../src/core/calendar/types'
import type { ChangelogEntry } from '../../src/core/changelog/changelog'
import type { LinusTab, MailAction } from '../../src/core/commands/commands'
import { parseSiblingCommands } from '../../src/core/commands/conversation'
import type { MenuRequest, TabCommand, TabCommandRun } from '../../src/core/commands/request'
import type { FindRequest } from '../../src/core/find-time/request'
import type { MailTable } from '../../src/core/find-time/table'
import type { MailSource } from '../../src/core/mail/excerpt'
import { MAIL_DONE, MAIL_GONE, type MailOutcome } from '../../src/core/mail/outcome'
import type { NoticeRequest } from '../../src/core/mail/request'
import type { OtherTabServices } from '../../src/core/panel/other-tab'
import type { Place } from '../../src/core/places/places'
import type { QuickAction, RecentQuick } from '../../src/core/quick/quick'
import type { ReminderFailure, ReminderWork } from '../../src/core/reminder/work'
import {
  LINUS_MAIL_ID,
  parseSiblingSettings,
  type SettingSection,
  SIBLINGS,
} from '../../src/core/settings/conversation'
import { DEFAULT_SETTINGS, type Settings } from '../../src/core/settings/settings'
import { CalendarStore } from '../../src/core/store/calendar-store'
import type { TakeoverState } from '../../src/core/takeover/state'
import { startView, type TaskView } from '../../src/core/tasks/task-view'
import { parseSiblingAbout } from '../../src/linus-common/about'
import { withRecentCommand } from '../../src/linus-common/commands'
import type {
  QuickActionMenu,
  QuickActionRun,
  QuickActionRunAnswer,
} from '../../src/linus-common/quick-action-commands'
import type { QuickActionsState } from '../../src/linus-common/quick-actions'
import { installFakeMessenger } from './fake-messenger'
import { type FakeSource, fakeSource } from './fake-source'
import { calendar } from './items'

/** «Heute» in den Tests der Oberfläche: Dienstag, 12. Januar 2027, 09:40 */
export const NOW = new Date(2027, 0, 12, 9, 40).getTime()
export const at = (day: number, hour = 0, minute = 0) =>
  new Date(2027, 0, day, hour, minute).getTime()

export interface RenderedApp {
  root: HTMLElement
  source: FakeSource
  store: CalendarStore
  about: FakeAbout
  mail: FakeMail
  win: FakeMailWindow
  reminders: FakeReminders
  /** Was im Dialog «Einstellungen» bei einem anderen Linus-Add-in geändert worden wäre */
  siblingChanges: [addonId: string, key: string, value: string | boolean][]
  /** Die Befehle, die an ein anderes Linus-Add-in gingen (K12.14) */
  siblingRuns: [addonId: string, id: string][]
  /** Die Quick Actions, die Linus-Mail ausführen sollte */
  quickActionRuns: QuickActionRun[]
  /** Was sich das Befehlsmenü als zuletzt verwendet gemerkt hat, der jüngste zuerst */
  recentCommands: string[]
  /** Was das Feld «Ort» im Netz gefragt hat (K10.4) */
  placeQueries: string[]
  /** «Im Kalender zeigen» aus dem Fenster bei der Mail kommt im Kalender-Tab an */
  show(item: Item, area?: ShowArea, isOpen?: boolean): Promise<void>
  /** «Andere Zeit vorschlagen» aus einer Einladung kommt im Kalender-Tab an */
  findFor(request: Omit<FindRequest, 'at'>): Promise<void>
  /** Ein Befehl aus dem Mail-Tab oder das Kürzel kommt im Kalender-Tab an */
  command(run: TabCommandRun): Promise<void>
  /** Der Hintergrund meldet, ob die Übernahme von Thunderbirds Kalender gilt */
  setTakeover(state: TakeoverState | null): Promise<void>
  /** Was die Seite in Thunderbirds eigenen Fenstern einrichten wollte */
  setUps: SetupCommand[]
  /** Im Tab der Aufgaben: die Ansicht, wie sie zuletzt gemerkt wurde */
  taskView(): TaskView
  /** Im Tab der Aufgaben: was «Im Kalender zeigen» dem Kalender-Tab geschickt hätte */
  calendarShown: Item[]
  /** Welche Tabs von Linus-Kalender ein Befehl nach vorn geholt hätte */
  tabsOpened: LinusTab[]
  /** So oft hat der Tab «Einstellungen» sich geschlossen */
  settingsClosed(): number
  /** Im Tab der Aufgaben: Das Kürzel für das Befehlsmenü wurde ausserhalb der Seite gedrückt */
  openTasksMenu(): Promise<void>
  settings(): Settings
  /** Wartet, bis Lesen, Speichern und Neuzeichnen durch sind */
  settled(): Promise<void>
  $<T extends HTMLElement = HTMLElement>(selector: string): T | null
  $$<T extends HTMLElement = HTMLElement>(selector: string): T[]
  text(selector: string): string
  click(selector: string): Promise<void>
  unmount(): void
}

export interface AppOptions {
  items?: Item[]
  calendars?: Calendar[]
  settings?: Partial<Settings>
  width?: number
  height?: number
  /** Die installierte Version */
  version?: string
  /** Was die Seite «Releases» liefert; ein Fehler steht für «kein Netz» */
  published?: ChangelogEntry[] | Error
  /** Statt des Kalender-Tabs das kleine Fenster bei der Mail; ein Fehler: Mail nicht lesbar */
  fromMail?: { source: MailSource | Error; type: ItemType; quick?: QuickAction }
  /** Statt des Kalender-Tabs das Befehlsmenü im kleinen Fenster; `source: null`: keine Mail */
  commandsFor?: { source: MailSource | Error | null; recents?: RecentQuick[]; mailCount?: number }
  /** Statt des Kalender-Tabs das Fenster der Erinnerungen mit diesen fälligen Einträgen */
  reminders?: Item[]
  /** Was im Hintergrund gescheitert ist, während kein Fenster der Erinnerungen offen war */
  reminderFailures?: ReminderFailure[]
  /** Statt des Kalender-Tabs das niedrige Fenster mit einer Meldung des Hintergrunds */
  notice?: NoticeRequest
  /** Statt des Kalender-Tabs der Tab der Aufgaben, mit der gemerkten Ansicht */
  tasksTab?: { view?: TaskView }
  /** Der Tab, den der Schraubenschlüssel der Add-on-Verwaltung öffnet: nur der Dialog */
  settingsPage?: boolean
  /** Ob die Übernahme gilt; `null`: Der Hintergrund hat noch nicht entschieden */
  takeover?: TakeoverState | null
  /** `false`: Die Seite kann Thunderbirds Fenster zum Einrichten nicht öffnen */
  setUp?: boolean
  /** Thunderbird lehnt das Öffnen mit diesem Grund ab */
  setUpError?: string
  /** So viele Kalender gleicht Thunderbird bei «Mit Server synchronisieren» ab */
  refreshed?: number
  /** Linus-Mail ist installiert und beschreibt diese Einstellungen, noch ohne seinen Namen (K8.8) */
  mailSettings?: SettingSection[]
  /**
   * Was die anderen Linus-Add-ins auf die Frage nach ihren Einstellungen antworten, je Kennung und
   * ungeprüft. Ein Fehler: nicht installiert. Eine Funktion: Sie liefert die Antwort, wann sie will.
   */
  siblings?: Record<string, unknown>
  /** Was die anderen Linus-Add-ins auf die Frage «about» antworten, je Kennung, ungeprüft */
  siblingAbouts?: Record<string, unknown>
  /** Konten und Quick Actions von Linus-Mail; ohne Angabe antwortet es darauf nicht */
  mailQuickActions?: QuickActionsState | null
  /** Was die anderen Linus-Add-ins auf die Frage nach ihren Befehlen antworten, je Kennung, ungeprüft */
  siblingCommands?: Record<string, unknown>
  /** Was das Befehlsmenü aus früheren Sitzungen als zuletzt verwendet kennt */
  recentCommands?: string[]
  /** Das andere Add-in führt den gewählten Befehl nicht aus */
  siblingRunFails?: boolean
  /** Die Quick Actions von Linus-Mail im Befehlsmenü, und was es beim Ausführen antwortet */
  quickActions?: {
    menu(): Promise<QuickActionMenu | null>
    run?(): Promise<QuickActionRunAnswer>
  }
  /** Vorschläge für das Feld «Ort»: ohne Netz, und was die Dienste im Netz antworten (K10.4) */
  places?: { local?: Place[]; online?: Place[] | Error }
  /** Die andere der beiden Laschen; ohne das gibt es keine */
  otherTab?: OtherTabServices
}

/** Attrappe von Thunderbirds Erinnerungen und ihres Fensters */
export interface FakeReminders extends ReminderServices {
  dismissed: Item[]
  /** Was das Fenster dem Hintergrundskript übergeben hat */
  settled: ReminderWork[]
  shown: { id: string; area: ShowArea }[]
  closed: number
  /** Thunderbird verwirft die Erinnerung; sie verschwindet aus der Liste */
  dismiss(item: Item): Promise<void>
  /** Thunderbird meldet eine weitere fällige Erinnerung */
  arrive(item: Item): Promise<void>
  /** Thunderbird lädt die Alarme neu: dieselben Erinnerungen, frisch gelesen */
  reload(): Promise<void>
}

/** Attrappe von Thunderbirds Mails */
export interface FakeMail extends MailServices {
  /** Die Kennungen der Mails, die aufgegangen wären */
  opened: string[]
  /** Die Kennungen der Mails, die in ihrem Ordner gezeigt worden wären */
  shown: string[]
  /** Die Kennungen der Mails, auf die geantwortet bzw. die weitergeleitet worden wäre */
  replied: string[]
  forwarded: string[]
  /** Die Tabellen, die in eine neue Mail bzw. in eine Antwort gekommen wären */
  composed: MailTable[]
  tableReplies: { messageId: string; table: MailTable }[]
  /** Die Tabellen, die in eine offene Mail im Linus-Editor gekommen wären */
  tableInserts: { windowId: number; table: MailTable }[]
  /** Die Aufgaben, für die eine Mail zum Zuweisen aufgegangen wäre */
  assigned: ({ id: string } & AssignRequest)[]
  /** Die Mail ist nirgends mehr vorhanden */
  isGone: boolean
  /** So geht jeder Aufruf aus; `null`: Es geht, ausser die Mail ist weg */
  outcome: MailOutcome | null
}

/** Die Antworten als eigene Kopie; Fehler und Funktionen bleiben, was sie sind */
const structuredCloneAnswers = (answers: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(answers).map(([addonId, answer]) => [
      addonId,
      answer instanceof Error || typeof answer === 'function' ? answer : structuredClone(answer),
    ]),
  )

/** Attrappe des kleinen Fensters bei der Mail */
export interface FakeMailWindow extends MailWindowServices {
  shown: Item[]
  /** Jeder Wechsel zwischen schmal und breit */
  wide: boolean[]
  /** Wie oft das Fenster für das Feld auf volle Höhe wuchs */
  grown: number
  remembered: RecentQuick[]
  /** Wie oft das Fenster für die Meldung einer Schnellaktion niedrig wurde */
  shrunk: number
  /** Die Befehle, die an den Kalender-Tab gingen */
  commands: TabCommandRun[]
  /** Thunderbirds eigene Befehle, die an der Mail liefen */
  mailActions: MailAction[]
  /** `false`: Die Mail ist in Thunderbird nicht mehr gewählt */
  mailActionDone: boolean
  closed: number
}

/** Attrappe der Dienste für «Change-Log», «3rd-Party Libraries» und «Über» */
export interface FakeAbout extends AboutServices {
  /** Die Adressen, die im Browser aufgegangen wären */
  opened: string[]
  /** Wie oft nach der neuesten Version gefragt wurde */
  asked: number
}

export async function renderApp({
  items = [],
  calendars = [calendar()],
  settings = {},
  width = 1280,
  height = 800,
  version = '0.2.0',
  published = [],
  fromMail,
  commandsFor,
  reminders: due,
  reminderFailures,
  notice,
  tasksTab,
  settingsPage = false,
  takeover = null,
  setUp: canSetUp = true,
  setUpError,
  refreshed = 1,
  mailSettings,
  siblings: siblingsSaid = {},
  siblingAbouts = {},
  mailQuickActions = null,
  siblingCommands = {},
  recentCommands: recentBefore = [],
  siblingRunFails = false,
  quickActions = { menu: async () => null },
  places: placeAnswers = {},
  otherTab,
}: AppOptions = {}): Promise<RenderedApp> {
  const placeQueries: string[] = []
  const places = {
    local: async () => placeAnswers.local ?? [],
    online: async (query: string) => {
      placeQueries.push(query)
      if (placeAnswers.online instanceof Error) throw placeAnswers.online
      return placeAnswers.online ?? []
    },
  }
  // Eigene Kopie: Eine Änderung im einen Test gilt nicht im nächsten
  const siblingAnswers: Record<string, unknown> = structuredCloneAnswers({
    ...(mailSettings && { [LINUS_MAIL_ID]: { sections: mailSettings } }),
    ...siblingsSaid,
  })
  const setUps: SetupCommand[] = []
  const setUp = async (command: SetupCommand) => {
    setUps.push(command)
    if (setUpError) throw new Error(setUpError)
    return command.id === 'refresh' ? refreshed : null
  }
  let dueList = due ?? []
  let failureList = reminderFailures ?? []
  // Das Hintergrundskript der Prüfung: der echte Ablauf, vor der Attrappe des Kalenders
  let keptFailures: ReminderFailure[] = []
  const reminderWork: ReminderWorkApi = {
    modify: (entry, changes, options) => source.modifyItem(entry, changes, options),
    dismiss: (entry) => reminders.dismiss(entry),
    failures: async () => keptFailures,
    saveFailures: async (list) => {
      keptFailures = list
    },
    // Das Fenster der Prüfung ist offen: Es holt die Fehler gleich ab
    showWindow: async () => {
      failureList = keptFailures
      keptFailures = []
      draw()
    },
  }
  const reminders: FakeReminders = {
    dismissed: [],
    settled: [],
    shown: [],
    closed: 0,
    dismiss: async (entry) => {
      reminders.dismissed.push(entry)
      dueList = dueList.filter((candidate) => candidate.id !== entry.id)
      draw()
    },
    settle: (work) => {
      reminders.settled.push(work)
      return settleReminder(reminderWork, work)
    },
    show: (entry, area) => void reminders.shown.push({ id: entry.id, area }),
    close: () => {
      reminders.closed += 1
    },
    arrive: async (entry) => {
      dueList = [entry, ...dueList]
      draw()
      await settled()
    },
    reload: async () => {
      dueList = dueList.map((entry) => ({ ...entry }))
      draw()
      await settled()
    },
  }
  const mail: FakeMail = {
    opened: [],
    shown: [],
    replied: [],
    forwarded: [],
    isGone: false,
    outcome: null,
    open: async (messageId) => {
      mail.opened.push(messageId)
      return mailOutcome()
    },
    show: async (messageId) => {
      mail.shown.push(messageId)
      return mailOutcome()
    },
    reply: async (messageId) => {
      mail.replied.push(messageId)
      return mailOutcome()
    },
    forward: async (messageId) => {
      mail.forwarded.push(messageId)
      return mailOutcome()
    },
    composed: [],
    tableReplies: [],
    composeTable: async (table) => {
      // Eine neue Mail hängt an keiner alten: «nicht mehr vorhanden» gibt es hier nicht
      const outcome = mail.outcome ?? MAIL_DONE
      if (outcome.status === 'done') mail.composed.push(table)
      return outcome
    },
    replyWithTable: async (messageId, table) => {
      const outcome = mailOutcome()
      if (outcome.status === 'done') mail.tableReplies.push({ messageId, table })
      return outcome
    },
    tableInserts: [],
    insertTable: async (windowId, table) => {
      const outcome = mailOutcome()
      if (outcome.status === 'done') mail.tableInserts.push({ windowId, table })
      return outcome
    },
    assigned: [],
    assign: async (task, request) => {
      const outcome = mail.outcome ?? MAIL_DONE
      if (outcome.status === 'done') mail.assigned.push({ id: task.id, ...request })
      return outcome
    },
  }
  // Was die Geschwister-Add-ins antworten, geht durch dieselbe Prüfung wie im Add-in
  const said = async (addonId: string): Promise<unknown> => {
    const answer = siblingAnswers[addonId]
    if (answer instanceof Error) throw answer
    return typeof answer === 'function' ? answer() : answer
  }
  const siblingChanges: RenderedApp['siblingChanges'] = []
  const siblingRuns: RenderedApp['siblingRuns'] = []
  const quickActionRuns: RenderedApp['quickActionRuns'] = []
  const recentCommands = [...recentBefore]
  const siblings: SiblingServices = {
    settings: async (addonId) => parseSiblingSettings(addonId, await said(addonId)),
    setSetting: async (addonId, key, value) => {
      siblingChanges.push([addonId, key, value])
      const answer = await said(addonId)
      // Wie das echte Add-in: Es merkt sich den Wert und beschreibt den Stand danach
      type Described = { sections?: { fields?: { key?: unknown; value?: unknown }[] }[] } | null
      for (const section of (answer as Described)?.sections ?? []) {
        for (const field of section?.fields ?? []) {
          if (field?.key === key) field.value = value
        }
      }
      return parseSiblingSettings(addonId, answer)
    },
    about: async (addonId) => parseSiblingAbout(addonId, siblingAbouts[addonId]),
    quickActions: {
      load: async () => mailQuickActions,
      change: async () => mailQuickActions && { state: mailQuickActions },
    },
    commands: async () =>
      SIBLINGS.map(({ id }) => parseSiblingCommands(id, siblingCommands[id])).filter(
        (answer) => answer !== null,
      ),
    runCommand: async (addonId, id) => {
      siblingRuns.push([addonId, id])
      return !siblingRunFails
    },
    quickActionMenu: quickActions.menu,
    runQuickAction: async (run) => {
      quickActionRuns.push(run)
      return quickActions.run?.() ?? { ok: true }
    },
    recentCommands: async () => [...recentCommands],
    rememberCommand: (key) => {
      recentCommands.splice(0, recentCommands.length, ...withRecentCommand(recentCommands, key))
    },
  }
  function mailOutcome(): MailOutcome {
    return mail.outcome ?? (mail.isGone ? MAIL_GONE : MAIL_DONE)
  }
  const win: FakeMailWindow = {
    shown: [],
    wide: [],
    grown: 0,
    remembered: [],
    shrunk: 0,
    commands: [],
    closed: 0,
    shrink: () => {
      win.shrunk += 1
    },
    command: (run) => void win.commands.push(run),
    mailActions: [],
    mailActionDone: true,
    mailAction: async (action) => {
      win.mailActions.push(action)
      return win.mailActionDone
    },
    showInCalendar: (shown) => void win.shown.push(shown),
    setWide: (isWide) => void win.wide.push(isWide),
    grow: () => {
      win.grown += 1
    },
    remember: (entry) => void win.remembered.push(entry),
    close: () => {
      win.closed += 1
    },
  }
  const about: FakeAbout = {
    version,
    opened: [],
    asked: 0,
    openLink: (url) => void about.opened.push(url),
    loadPublishedChangelog: async () => {
      about.asked += 1
      if (published instanceof Error) throw published
      return published
    },
  }
  installFakeMessenger()
  const root = document.createElement('div')
  root.id = 'app'
  root.style.cssText = `position:fixed;left:0;top:0;width:${width}px;height:${height}px`
  document.body.append(root)
  const source = fakeSource(items, calendars)
  source.now = () => NOW
  const store = new CalendarStore(source, { reloadDelayMs: 0, now: () => NOW })
  // Die Kalenderwoche als Grundlage: So hängt kein Test davon ab, welcher Wochentag heute ist
  let current: Settings = {
    ...DEFAULT_SETTINGS,
    weekShows: 'monday',
    dayColumnsShows: 'monday',
    ...settings,
  }
  const now = () => NOW
  let shown: ShowRequest | null = null
  let findRequest: FindRequest | null = null
  let command: TabCommand | null = null
  let takeoverState = takeover
  let taskView = tasksTab?.view ?? startView()
  let menuRequest: MenuRequest | null = null
  const calendarShown: Item[] = []
  const tabsOpened: LinusTab[] = []
  let settingsClosed = 0
  function draw() {
    const shared = {
      store,
      settings: current,
      now,
      about,
      mail,
      siblings,
      places,
      openTab: (tab: LinusTab) => void tabsOpened.push(tab),
      takeover: takeoverState,
      ...(canSetUp && { setUp }),
      ...(otherTab && { otherTab }),
      onSettingsChange: (next: Settings) => {
        current = next
        draw()
      },
    }
    render(
      due ? (
        <ReminderWindow {...shared} window={reminders} list={dueList} failures={failureList} />
      ) : notice ? (
        <NoticeWindow {...shared} window={win} notice={notice} />
      ) : fromMail ? (
        <MailWindow
          {...shared}
          window={win}
          source={fromMail.source}
          type={fromMail.type}
          quick={fromMail.quick ?? null}
        />
      ) : commandsFor ? (
        <CommandWindow
          {...shared}
          window={win}
          source={commandsFor.source}
          recents={commandsFor.recents ?? []}
          mailCount={commandsFor.mailCount ?? 0}
        />
      ) : settingsPage ? (
        <SettingsPage
          {...shared}
          onClose={() => {
            settingsClosed += 1
          }}
        />
      ) : tasksTab ? (
        <TasksApp
          {...shared}
          view={tasksTab.view ?? startView()}
          onViewChange={(next) => {
            taskView = next
          }}
          showInCalendar={(entry) => void calendarShown.push(entry)}
          menuRequest={menuRequest}
          shown={shown}
        />
      ) : (
        <CalendarApp {...shared} shown={shown} findRequest={findRequest} command={command} />
      ),
      root,
    )
  }
  async function settled() {
    // Preact führt Effekte erst nach dem Zeichnen aus, spätestens nach 35 ms
    await new Promise<void>((resolve) => setTimeout(resolve, 45))
    // Ruhig ist es, wenn sich der Speicher über drei Atemzüge nicht mehr ändert
    let [seen, quiet] = [store.version, 0]
    for (let round = 0; round < 60 && quiet < 3; round += 1) {
      await new Promise<void>((resolve) => setTimeout(resolve, 10))
      quiet = store.version === seen ? quiet + 1 : 0
      seen = store.version
    }
  }
  await store.start()
  draw()
  await settled()
  const app: RenderedApp = {
    root,
    source,
    store,
    about,
    mail,
    win,
    reminders,
    siblingChanges,
    siblingRuns,
    quickActionRuns,
    recentCommands,
    placeQueries,
    setUps,
    taskView: () => taskView,
    calendarShown,
    tabsOpened,
    settingsClosed: () => settingsClosed,
    openTasksMenu: async () => {
      menuRequest = { at: Date.now() }
      draw()
      await settled()
    },
    show: async (item, area = 'plan', isOpen = false) => {
      shown = { ref: item, startMs: item.startMs, at: Date.now(), area, ...(isOpen && { isOpen }) }
      draw()
      // Zwei Runden: Erst wechselt der Bereich, dann liest der neue Bereich in seinem Effekt
      await settled()
      await settled()
    },
    findFor: async (request) => {
      findRequest = { ...request, at: Date.now() }
      draw()
      await settled()
      await settled()
    },
    command: async (run) => {
      command = { run, at: Date.now() }
      draw()
      await settled()
      await settled()
    },
    setTakeover: async (state) => {
      takeoverState = state
      draw()
      await settled()
    },
    settings: () => current,
    settled,
    $: (selector) => root.ownerDocument.querySelector(`#app ${selector}`),
    $$: (selector) => [...root.ownerDocument.querySelectorAll<never>(`#app ${selector}`)],
    text: (selector) => app.$(selector)?.textContent?.trim() ?? '',
    click: async (selector) => {
      const target = app.$(selector)
      if (!target) throw new Error(`Nicht gefunden: ${selector}`)
      target.click()
      await settled()
    },
    unmount: () => {
      render(null, root)
      store.stop()
      root.remove()
    },
  }
  return app
}
