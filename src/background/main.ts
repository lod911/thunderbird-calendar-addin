import type { ItemType } from '../core/calendar/types'
import {
  answerInvitation,
  applyInvitation,
  getItems,
  getReminders,
  listCalendars,
  onReminder,
  readInvitation,
  saveInvitation,
} from '../platform/calendar-data'
import { getMessage } from '../platform/i18n'
import { requestFind } from '../platform/mail'
import { loadSettings, onSettingsChange } from '../platform/storage'
import { ensureCalendarSpace, type SpacesApi } from './calendar-space'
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
  typeOfMenu,
} from './mail-action'
import { type ReminderWindowApi, showReminders } from './reminder-window'

/** Was die Typen des Pakets noch nicht oder anders kennen */
interface BackgroundApi {
  spaces: SpacesApi
  menus: MenusApi & {
    onClicked: {
      addListener(
        listener: (info: { menuItemId: string | number }, tab?: { id?: number }) => void,
      ): void
    }
  }
  messageDisplay: {
    getDisplayedMessages(tabId: number): Promise<DisplayedMail[] | { messages: DisplayedMail[] }>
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
    }
  }
}
const { spaces, menus, messageDisplay, messages, scripting, storage } =
  messenger as unknown as BackgroundApi

let calendarSpace: Promise<number> | undefined
const ensureSpace = () => {
  calendarSpace ??= ensureCalendarSpace(spaces, getMessage('extensionName'))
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
  isTakeoverOn: async () => (await loadSettings()).takeover,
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

// Die Zuhörer wecken das Hintergrundskript: nach Installation, beim Start, beim Klick im Menü
messenger.runtime.onInstalled.addListener(ensureSpace)
messenger.runtime.onStartup.addListener(ensureSpace)
menus.onClicked.addListener((info, tab) => {
  const type = typeOfMenu(info.menuItemId)
  if (type && tab?.id !== undefined) void fromMail(type, tab.id)
})
// Die Karte in der Mail fragt und wünscht; alles andere überhört das Hintergrundskript
messenger.runtime.onMessage.addListener((request: unknown, sender) =>
  answerCard(invitation, request, sender.tab?.id),
)
// Thunderbird meldet eine fällige Erinnerung; mit dem Einschalten der Übernahme gilt, was schon
// fällig ist
onReminder(() => void remind())
onSettingsChange((settings, before) => {
  if (settings.takeover && !before.takeover) void remind()
})
// Was schon fällig war, bevor das Add-in lief
messenger.runtime.onInstalled.addListener(() => void remind())
messenger.runtime.onStartup.addListener(() => void remind())

await Promise.all([
  ensureSpace(),
  registerCardScript(scripting.messageDisplay),
  installMailMenu(menus, {
    task: getMessage('mailActionTask'),
    event: getMessage('mailActionEvent'),
  }),
])
