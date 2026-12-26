// Das Befehlsmenü ausserhalb des Kalender-Tabs (V166): Im Mail-Tab öffnet es sich im kleinen
// Fenster bei der Mail, über das Kürzel oder die Zeile «Befehle …» im Menü des Knopfs.
import { commandsRequestQuery, type MenuRequest, type TabCommand } from '../core/commands/request'
import { COMMANDS_MENU_ID, type MailActionApi, replaceWindow } from './mail-action'

/** Grösse des Fensters, solange das Befehlsmenü darin steht: Platz für elf Zeilen ohne Rollen */
export const COMMANDS_WINDOW = { width: 580, height: 480 } as const

export interface CommandsApi extends Omit<MailActionApi, 'displayedMessage'> {
  /** Die Mail, die der Tab zeigt, oder die eine gewählte; `null`: keine oder mehrere (V167) */
  targetMessage(tabId: number): Promise<number | null>
  /** Die Nummer des Bereichs, in dem der Kalender-Tab liegt */
  calendarSpace(): Promise<number>
  askCalendarTab(command: TabCommand): Promise<void>
  /** Die Nummer des Bereichs, in dem der Tab «Linus-Aufgaben» liegt */
  tasksSpace(): Promise<number>
  askTasksTab(request: MenuRequest): Promise<void>
  now(): number
}

/** Der Tab, in dem das Kürzel gedrückt wurde */
export interface CommandTab {
  id?: number
  type?: string
  spaceId?: number
}

export const isCommandsMenu = (menuItemId: string | number): boolean =>
  menuItemId === COMMANDS_MENU_ID

export const openCommandsWindow = (api: CommandsApi, messageId: number | null): Promise<void> =>
  replaceWindow(api, commandsRequestQuery({ messageId }), COMMANDS_WINDOW)

const MAIL_TAB_TYPES = ['mail', 'messageDisplay']

/**
 * Ctrl+Shift+P: im Mail-Tab das Fenster mit dem Befehlsmenü, im Kalender-Tab und im Tab
 * «Linus-Aufgaben» deren eigenes Befehlsmenü. In anderen Tabs geschieht nichts.
 */
export async function runShortcut(api: CommandsApi, tab: CommandTab | undefined): Promise<void> {
  if (tab?.id === undefined) return
  if (MAIL_TAB_TYPES.includes(tab.type ?? '')) {
    return openCommandsWindow(api, await api.targetMessage(tab.id))
  }
  if (tab.spaceId === undefined) return
  if (tab.spaceId === (await api.calendarSpace())) {
    await api.askCalendarTab({ run: { kind: 'open' }, at: api.now() })
  } else if (tab.spaceId === (await api.tasksSpace())) {
    await api.askTasksTab({ at: api.now() })
  }
}
