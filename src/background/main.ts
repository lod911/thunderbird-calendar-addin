import type { ItemType } from '../core/calendar/types'
import { noticeQuery } from '../core/mail/request'
import { NOT_TAKEN_OVER } from '../core/takeover/state'
import { answerAbout } from '../linus-common/about'
import { LINUS_CALENDAR_ID } from '../linus-common/addons'
import { describeAbout } from '../platform/about'
import {
  answerInvitation,
  applyInvitation,
  dismissReminder,
  getItems,
  getReminders,
  listCalendars,
  lookUpItem,
  modifyItem,
  onReminder,
  readInvitation,
  saveInvitation,
} from '../platform/calendar-data'
import { getMessage } from '../platform/i18n'
import {
  openCalendarTab,
  openInCalendar,
  openTasksTab,
  requestFind,
  requestTabCommand,
  requestTasksMenu,
  showInTasks,
} from '../platform/mail'
import {
  isTakenOver,
  onOldRequest,
  release,
  rememberTakeover,
  takeOver,
} from '../platform/old-calendar'
import { loadPublishedChangelog } from '../platform/published-changelog'
import { storedReminderFailures, storeReminderFailures } from '../platform/reminder-work'
import { getAddonVersion } from '../platform/runtime'
import { loadRecents, loadSettings, onSettingsChange, saveSettings } from '../platform/storage'
import { type AssignApi, afterSend, pendingKey, type SendInfo } from './assign'
import { ensureCalendarSpace, ensureTasksSpace, type SpacesApi } from './calendar-space'
import { answerCommands, type CommandBridgeApi } from './command-bridge'
import {
  type CommandsApi,
  type CommandTab,
  isCommandsMenu,
  openCommandsWindow,
  runShortcut,
} from './commands'
import {
  answerCard,
  type DisplayedMail,
  type InvitationApi,
  type MailFile,
  registerCardScript,
  type ScriptsApi,
} from './invitation'
import {
  installMailMenu,
  type MailActionApi,
  type MenusApi,
  openMailWindow,
  openRequestWindow,
  QUICK_WINDOW,
  replaceWindow,
  typeOfMenu,
} from './mail-action'
import { answerLinusMail, type MailBridgeApi } from './mail-bridge'
import {
  hideQuickMenu,
  installQuickMenu,
  type MenuInfo,
  type QuickMenuApi,
  quickRequest,
  showQuickMenu,
} from './quick-menu'
import { type ReminderWindowApi, showReminders } from './reminder-window'
import { afterWindowClosed, answerReminderWindow, type ReminderWorkApi } from './reminder-work'
import { createSettingsBridge } from './settings-bridge'
import { answerShowItem, type ShowBridgeApi } from './show-bridge'
import { applyTakeover, followRequest, type TakeoverApi } from './takeover'

interface MenuEvent<Info> {
  addListener(listener: (info: Info, tab?: { id?: number }) => void): void
}

/** Was die Typen des Pakets noch nicht oder anders kennen */
interface BackgroundApi {
  spaces: SpacesApi
  /** Experiment: die eigenen Knöpfe der Bereichsleiste direkt unter «Mail» */
  spaceButtons: { arrange(): Promise<void> }
  menus: MenusApi &
    QuickMenuApi['menus'] & {
      onClicked: MenuEvent<MenuInfo & { menuItemId: string | number }>
      onShown: MenuEvent<MenuInfo>
      onHidden: { addListener(listener: () => void): void }
    }
  messageDisplay: {
    getDisplayedMessages(tabId: number): Promise<DisplayedMail[] | { messages: DisplayedMail[] }>
  }
  mailTabs: { getSelectedMessages(tabId: number): Promise<{ messages: { id: number }[] }> }
  commands: {
    onCommand: { addListener(listener: (name: string, tab?: CommandTab) => void): void }
  }
  messages: {
    listInlineTextParts(messageId: number): Promise<{ contentType: string; content: string }[]>
    listAttachments(messageId: number): Promise<MailFile[]>
    getAttachmentFile(messageId: number, partName: string): Promise<File>
  }
  scripting: { messageDisplay: ScriptsApi }
  storage: {
    session: {
      get(key: string): Promise<Record<string, unknown>>
      set(values: Record<string, unknown>): Promise<void>
      remove(key: string): Promise<void>
    }
  }
  compose: {
    onAfterSend: {
      addListener(listener: (tab: { id?: number }, info: SendInfo) => void): void
    }
  }
}
const {
  spaces,
  spaceButtons,
  menus,
  messageDisplay,
  mailTabs,
  commands,
  messages,
  scripting,
  storage,
  compose,
} = messenger as unknown as BackgroundApi

let calendarSpace: Promise<number> | undefined
let tasksSpace: Promise<number> | undefined
/** Beide Knöpfe der Bereichsleiste; die Antwort ist die Nummer des Kalender-Bereichs */
const ensureSpace = () => {
  // Der Reihe nach: So setzt Thunderbird «Linus-Kalender» vor «Linus-Aufgaben» ein
  calendarSpace ??= ensureCalendarSpace(spaces, getMessage('extensionName'))
  tasksSpace ??= calendarSpace
    .then(() => ensureTasksSpace(spaces, getMessage('tasksName')))
    .then(async (id) => {
      // Direkt unter «Mail»; das Experiment ordnet auch von selbst, sobald ein Knopf erscheint
      await spaceButtons.arrange()
      return id
    })
  tasksSpace.catch((error: unknown) => {
    console.error('[Linus-Kalender] Knopf «Linus-Aufgaben» nicht eingerichtet', error)
  })
  return calendarSpace
}

/** Die eine Mail, die der Tab zeigt; `null` bei keiner oder mehreren */
async function displayedMail(tabId: number): Promise<DisplayedMail | null> {
  // Je nach Fassung von Thunderbird eine Liste oder ein Objekt mit Liste
  const shown = await messageDisplay.getDisplayedMessages(tabId)
  const list = Array.isArray(shown) ? shown : shown.messages
  return list.length === 1 && list[0] ? list[0] : null
}

const MAIL_WINDOW_KEY = 'mailWindowId'
const mailAction: MailActionApi = {
  displayedMessage: async (tabId) => (await displayedMail(tabId))?.id ?? null,
  openWindow: async (options) => (await messenger.windows.create(options)).id ?? -1,
  closeWindow: async (windowId) => void (await messenger.windows.remove(windowId)),
  rememberedWindow: async () => {
    const stored = await storage.session.get(MAIL_WINDOW_KEY)
    const id = stored[MAIL_WINDOW_KEY]
    return typeof id === 'number' ? id : null
  },
  rememberWindow: (windowId) => storage.session.set({ [MAIL_WINDOW_KEY]: windowId }),
}

const REMINDER_WINDOW_KEY = 'reminderWindowId'
const reminderWindow: ReminderWindowApi = {
  isTakeoverOn: isTakenOver,
  dueCount: async () => (await getReminders()).length,
  openWindow: async (options) => (await messenger.windows.create(options)).id ?? -1,
  raiseWindow: (windowId) =>
    messenger.windows.update(windowId, { drawAttention: true }).then(
      () => true,
      () => false,
    ),
  rememberedWindow: async () => {
    const stored = await storage.session.get(REMINDER_WINDOW_KEY)
    const id = stored[REMINDER_WINDOW_KEY]
    return typeof id === 'number' ? id : null
  },
  rememberWindow: (windowId) => storage.session.set({ [REMINDER_WINDOW_KEY]: windowId }),
}
const remind = () =>
  showReminders(reminderWindow).catch((error: unknown) => {
    console.error('[Linus-Kalender] Fenster der Erinnerungen nicht geöffnet', error)
  })
// Was im Fenster der Erinnerungen geklickt wird, läuft hier weiter, auch wenn es schon zu ist
const reminderWork: ReminderWorkApi = {
  modify: modifyItem,
  dismiss: dismissReminder,
  failures: storedReminderFailures,
  saveFailures: storeReminderFailures,
  showWindow: remind,
}

const invitation: InvitationApi = {
  displayedMail,
  inlineParts: (messageId) => messages.listInlineTextParts(messageId),
  attachments: (messageId) => messages.listAttachments(messageId),
  attachmentText: async (messageId, partName) =>
    (await messages.getAttachmentFile(messageId, partName)).text(),
  attachmentBytes: async (messageId, partName) =>
    new Uint8Array(await (await messages.getAttachmentFile(messageId, partName)).arrayBuffer()),
  readInvitation,
  answerInvitation,
  applyInvitation,
  saveInvitation,
  listCalendars,
  getItems: (startMs, endMs) => getItems(startMs, endMs),
  loadSettings,
  requestFind,
  t: (key, ...values) => getMessage(key, values.map(String)),
}

const fromMail = (type: ItemType, tabId: number) =>
  openMailWindow(mailAction, tabId, type).catch((error: unknown) => {
    console.error('[Linus-Kalender] Fenster bei der Mail nicht geöffnet', error)
  })

/** So heisst das Kürzel im Manifest */
const COMMANDS_SHORTCUT = 'open-commands'
const commandMenu: CommandsApi = {
  ...mailAction,
  targetMessage: async (tabId) => {
    const shown = await messageDisplay.getDisplayedMessages(tabId)
    const list = Array.isArray(shown) ? shown : shown.messages
    if (list.length > 0) return list.length === 1 && list[0] ? list[0].id : null
    // Ohne Nachrichtenbereich zeigt der Tab nichts; dann gilt die eine gewählte Mail
    const selected = await mailTabs.getSelectedMessages(tabId).catch(() => null)
    const [only, ...more] = selected?.messages ?? []
    return only && more.length === 0 ? only.id : null
  },
  calendarSpace: ensureSpace,
  askCalendarTab: requestTabCommand,
  tasksSpace: async () => {
    await ensureSpace()
    return tasksSpace as Promise<number>
  },
  askTasksTab: requestTasksMenu,
  now: () => Date.now(),
}

const quickMenu: QuickMenuApi = {
  menus,
  loadSettings,
  listCalendars,
  loadRecents,
  displayedMessage: displayedMail,
  now: () => Date.now(),
  t: (key, ...values) => getMessage(key, values.map(String)),
}
// Das Gerüst der Menüs entsteht bei jedem Start neu. Was am Menü geschieht, läuft danach und der
// Reihe nach: Sonst überholte der Stand «zu» den Stand «aufgeklappt».
let installMenus: () => void = () => {}
let menuWork = new Promise<void>((resolve) => {
  installMenus = resolve
})
const atMenu = (what: string, run: () => Promise<unknown>) => {
  menuWork = menuWork.then(run).then(
    () => {},
    (error: unknown) => console.error(`[Linus-Kalender] ${what}`, error),
  )
  return menuWork
}

// Die Zuhörer wecken das Hintergrundskript: nach Installation, beim Start, beim Klick im Menü
messenger.runtime.onInstalled.addListener(ensureSpace)
messenger.runtime.onStartup.addListener(ensureSpace)
menus.onClicked.addListener((info, tab) => {
  const type = typeOfMenu(info.menuItemId)
  if (type) {
    if (tab?.id !== undefined) void fromMail(type, tab.id)
    return
  }
  if (isCommandsMenu(info.menuItemId)) {
    if (tab?.id === undefined) return
    commandMenu
      .targetMessage(tab.id)
      .then((messageId) => openCommandsWindow(commandMenu, messageId))
      .catch((error: unknown) => {
        console.error('[Linus-Kalender] Befehlsmenü nicht geöffnet', error)
      })
    return
  }
  quickRequest(quickMenu, info, tab)
    .then((request) => request && openRequestWindow(mailAction, request))
    .catch((error: unknown) => {
      console.error('[Linus-Kalender] Schnellaktion nicht ausgeführt', error)
    })
})
menus.onShown.addListener((info, tab) => {
  void atMenu('Schnellaktionen nicht beschriftet', () => showQuickMenu(quickMenu, info, tab))
})
menus.onHidden.addListener(() => {
  void atMenu('Schnellaktionen nicht zurückgesetzt', () => hideQuickMenu(quickMenu))
})
// Ctrl+Shift+P im Hauptfenster (V166). Im Fenster zum Verfassen gewinnt Thunderbirds eigenes
// Kürzel für die Rechtschreibprüfung; dort kommt hier nichts an.
commands.onCommand.addListener((name, tab) => {
  if (name !== COMMANDS_SHORTCUT) return
  runShortcut(commandMenu, tab).catch((error: unknown) => {
    console.error('[Linus-Kalender] Befehlsmenü nicht geöffnet', error)
  })
})
// Eine Mail ist abgeschickt: Hat sie eine Aufgabe zugewiesen, wartet diese ab jetzt (V172).
// Das Ereignis weckt das Hintergrundskript; gemerkt ist die Zuweisung, solange Thunderbird läuft.
const assignment: AssignApi = {
  pending: async (tabId) => (await storage.session.get(pendingKey(tabId)))[pendingKey(tabId)],
  forget: (tabId) => storage.session.remove(pendingKey(tabId)),
  setWaiting: (ref, waiting) => modifyItem({ ...ref, recurrenceId: null }, { waiting }),
  report: (reason) =>
    replaceWindow(mailAction, noticeQuery({ kind: 'assignNotSaved', reason }), QUICK_WINDOW),
  now: () => Date.now(),
}
compose.onAfterSend.addListener((tab, info) => {
  if (tab.id === undefined) return
  afterSend(assignment, tab.id, info).catch((error: unknown) => {
    console.error('[Linus-Kalender] «wartet auf …» nicht gesetzt', error)
  })
})
// Die Karte in der Mail fragt und wünscht, das Fenster der Erinnerungen übergibt seine Arbeit;
// alles andere überhört das Hintergrundskript
messenger.runtime.onMessage.addListener(
  (request: unknown, sender) =>
    answerCard(invitation, request, sender.tab?.id) ?? answerReminderWindow(reminderWork, request),
)
// Ging das Fenster der Erinnerungen zu, bevor es einen Fehler melden konnte, kommt es wieder
messenger.windows.onRemoved.addListener(() => {
  afterWindowClosed(reminderWork).catch((error: unknown) => {
    console.error('[Linus-Kalender] Fehler der Erinnerung nicht gemeldet', error)
  })
})
// Linus-Mail fragt von aussen: «Zeit finden» für die Mail, die im Editor offen ist (K8.9)
const mailBridge: MailBridgeApi = {
  version: getAddonVersion,
  requestFind,
  now: () => Date.now(),
}
// Die anderen Linus-Add-ins zeigen und ändern die Einstellungen von Linus-Kalender in ihrem Dialog
const answerSettings = createSettingsBridge({
  name: () => getMessage('extensionName'),
  loadSettings,
  saveSettings,
  context: async () => ({
    t: (key, ...values) => getMessage(key, values.map(String)),
    nowMs: Date.now(),
    // Ohne lesbare Kalender fehlt nur der Auszug je Kalender
    calendars: await listCalendars().catch(() => []),
    takeover: await takeoverReady,
  }),
})
// Die Befehle, die die anderen Linus-Add-ins in ihrem Befehlsmenü zeigen und hier ausführen lassen
const commandBridge: CommandBridgeApi = {
  name: () => getMessage('extensionName'),
  t: (key, ...values) => getMessage(key, values.map(String)),
  openTab: (tab) => (tab === 'tasks' ? openTasksTab() : openCalendarTab()),
  askCalendarTab: (command) => requestTabCommand(command),
  now: () => Date.now(),
}
// Ein anderes Linus-Add-in will einen Eintrag sehen, etwa einen Treffer seiner Suche
const showBridge: ShowBridgeApi = {
  lookUp: lookUpItem,
  showInCalendar: ({ calendarId, id, recurrenceId, startMs }) =>
    openInCalendar({ calendarId, id, recurrenceId }, startMs),
  showInTasks,
}
// Was die anderen Linus-Add-ins unter «Über» in der Gruppe von Linus-Kalender zeigen
const describeSelf = () =>
  describeAbout({
    name: getMessage('extensionName'),
    version: getAddonVersion(),
    licenseNote: getMessage('aboutLicenseText'),
    libraryNote: getMessage('librariesEditor'),
    loadPublished: loadPublishedChangelog,
  })
messenger.runtime.onMessageExternal.addListener(
  (message: unknown, sender) =>
    answerLinusMail(mailBridge, message, sender.id) ??
    answerSettings(message, sender.id) ??
    answerAbout(LINUS_CALENDAR_ID, describeSelf, message, sender.id) ??
    answerCommands(commandBridge, message, sender.id) ??
    answerShowItem(showBridge, message, sender.id),
)
// Die Übernahme von Thunderbirds Kalender (V175 bis V182): Bei jedem Start des Hintergrunds gilt,
// was in den Einstellungen steht; ein zweites Übernehmen ändert nichts. Was den alten Kalender
// öffnen wollte, weckt den Hintergrund und führt an seinen Ort in Linus-Kalender.
const takeover: TakeoverApi = {
  takeOver,
  release,
  openTab: openCalendarTab,
  openTasksTab,
  oldTasksTab: async () => (await loadSettings()).oldTasksTab,
  runInTab: (run, windowId) => requestTabCommand({ run, at: Date.now() }, windowId),
  showItem: openInCalendar,
  openMailWindow: (request) => openRequestWindow(mailAction, request),
  remember: rememberTakeover,
  warn: (text, detail) => console.error(`[Linus-Kalender] ${text}`, detail),
}
onOldRequest((request) => void followRequest(takeover, request))
const takeoverFailed = (error: unknown) => {
  console.error('[Linus-Kalender] Übernahme nicht eingerichtet', error)
  return NOT_TAKEN_OVER
}
let takeoverReady = loadSettings()
  .then((settings) => applyTakeover(takeover, !settings.showOld))
  .catch(takeoverFailed)
// Thunderbird meldet eine fällige Erinnerung. Das Fenster erscheint nur, solange die Übernahme
// gilt; sonst meldet Thunderbird selbst (V77).
const remindWhenTakenOver = () =>
  void takeoverReady.then((state) => (state.isTakenOver ? remind() : undefined))
onReminder(remindWhenTakenOver)
onSettingsChange((settings, before) => {
  if (settings.showOld === before.showOld) return
  takeoverReady = takeoverReady
    .then(() => applyTakeover(takeover, !settings.showOld))
    .catch(takeoverFailed)
  // Mit dem Einschalten gilt, was schon fällig ist
  remindWhenTakenOver()
})
// Was schon fällig war, bevor das Add-in lief
messenger.runtime.onInstalled.addListener(remindWhenTakenOver)
messenger.runtime.onStartup.addListener(remindWhenTakenOver)

await Promise.all([
  ensureSpace(),
  registerCardScript(scripting.messageDisplay),
  installMailMenu(menus, {
    task: getMessage('mailActionTask'),
    event: getMessage('mailActionEvent'),
    commands: getMessage('commandsMore'),
  })
    .then(() => installQuickMenu(quickMenu))
    .finally(installMenus),
])
