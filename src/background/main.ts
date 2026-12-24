import type { ItemType } from '../core/calendar/types'
import { getReminders, onReminder } from '../platform/calendar-data'
import { getMessage } from '../platform/i18n'
import { loadSettings, onSettingsChange } from '../platform/storage'
import { ensureCalendarSpace, type SpacesApi } from './calendar-space'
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
    getDisplayedMessages(tabId: number): Promise<{ id: number }[] | { messages: { id: number }[] }>
  }
  storage: {
    session: {
      get(key: string): Promise<Record<string, unknown>>
      set(values: Record<string, unknown>): Promise<void>
    }
  }
}
const { spaces, menus, messageDisplay, storage } = messenger as unknown as BackgroundApi

let calendarSpace: Promise<number> | undefined
const ensureSpace = () => {
  calendarSpace ??= ensureCalendarSpace(spaces, getMessage('extensionName'))
  return calendarSpace
}

const MAIL_WINDOW_KEY = 'mailWindowId'
const mailAction: MailActionApi = {
  displayedMessage: async (tabId) => {
    // Je nach Fassung von Thunderbird eine Liste oder ein Objekt mit Liste
    const shown = await messageDisplay.getDisplayedMessages(tabId)
    const list = Array.isArray(shown) ? shown : shown.messages
    return list.length === 1 && list[0] ? list[0].id : null
  },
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
  installMailMenu(menus, {
    task: getMessage('mailActionTask'),
    event: getMessage('mailActionEvent'),
  }),
])
