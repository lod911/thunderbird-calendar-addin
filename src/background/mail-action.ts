// Der Knopf «Termin / Aufgabe» bei der Mail (V134) und das kleine Fenster, das er öffnet (V135).
import type { ItemType } from '../core/calendar/types'
import { type MailRequest, mailRequestQuery } from '../core/mail/request'
import { CALENDAR_PAGE } from './calendar-space'

/** Grösse des Fensters, solange nur das Feld darin steht */
export const MAIL_WINDOW = { width: 480, height: 760 } as const
/** Grösse des Fensters, solange nur die Meldung einer Schnellaktion darin steht */
export const QUICK_WINDOW = { width: 620, height: 150 } as const

export interface MenusApi {
  removeAll(): Promise<void>
  create(properties: {
    id: string
    title?: string
    type?: 'separator'
    contexts: string[]
  }): unknown
}

/** Der Teil von Thunderbird, den der Knopf braucht */
export interface MailActionApi {
  /** Die Nummer der Mail, die der Tab zeigt; `null`: keine oder mehrere */
  displayedMessage(tabId: number): Promise<number | null>
  openWindow(options: {
    type: 'popup'
    url: string
    width: number
    height: number
  }): Promise<number>
  closeWindow(windowId: number): Promise<void>
  rememberedWindow(): Promise<number | null>
  rememberWindow(windowId: number): Promise<void>
}

const MENU_IDS: Record<ItemType, string> = { task: 'mail-task', event: 'mail-event' }
/** Die Zeile «Befehle …» im Menü des Knopfs (V166) */
export const COMMANDS_MENU_ID = 'mail-commands'

/**
 * Thunderbird lässt je Add-in nur einen Knopf bei der Mail zu. Er trägt darum ein Menü mit den
 * zwei Zeilen «Termin» und «Aufgabe», darunter abgesetzt «Befehle …».
 */
export async function installMailMenu(
  menus: MenusApi,
  labels: Record<ItemType | 'commands', string>,
): Promise<void> {
  const contexts = ['message_display_action_menu']
  await menus.removeAll()
  for (const type of ['event', 'task'] as const) {
    menus.create({ id: MENU_IDS[type], title: labels[type], contexts })
  }
  menus.create({ id: 'mail-sep', type: 'separator', contexts })
  menus.create({ id: COMMANDS_MENU_ID, title: labels.commands, contexts })
}

export const typeOfMenu = (menuItemId: string | number): ItemType | null =>
  menuItemId === MENU_IDS.task ? 'task' : menuItemId === MENU_IDS.event ? 'event' : null

/** Öffnet das Fenster mit dem Feld zur Mail, die der Tab zeigt. Es gibt höchstens eines. */
export async function openMailWindow(
  api: MailActionApi,
  tabId: number,
  type: ItemType,
): Promise<void> {
  const messageId = await api.displayedMessage(tabId)
  if (messageId !== null) await openRequestWindow(api, { messageId, type })
}

/**
 * Öffnet das Fenster zu diesem Wunsch: mit dem Feld, oder niedrig für die Meldung einer
 * Schnellaktion (V164). Ein früheres Fenster schliesst.
 */
export const openRequestWindow = (
  api: Omit<MailActionApi, 'displayedMessage'>,
  request: MailRequest,
): Promise<void> =>
  replaceWindow(api, mailRequestQuery(request), request.quick ? QUICK_WINDOW : MAIL_WINDOW)

/** Öffnet das eine Fenster bei der Mail neu, mit diesem Anhang der Adresse und in dieser Grösse */
export async function replaceWindow(
  api: Omit<MailActionApi, 'displayedMessage'>,
  query: string,
  size: { width: number; height: number },
): Promise<void> {
  const earlier = await api.rememberedWindow()
  // Das frühere Fenster ist meist längst zu
  if (earlier !== null) await api.closeWindow(earlier).catch(() => {})
  const windowId = await api.openWindow({ type: 'popup', url: CALENDAR_PAGE + query, ...size })
  await api.rememberWindow(windowId)
}
