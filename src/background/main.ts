import type { ItemType } from '../core/calendar/types'
import { getMessage } from '../platform/i18n'
import { ensureCalendarSpace, type SpacesApi } from './calendar-space'
import {
  installMailMenu,
  type MailActionApi,
  type MenusApi,
  openMailWindow,
  typeOfMenu,
} from './mail-action'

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

await Promise.all([
  ensureSpace(),
  installMailMenu(menus, {
    task: getMessage('mailActionTask'),
    event: getMessage('mailActionEvent'),
  }),
])
