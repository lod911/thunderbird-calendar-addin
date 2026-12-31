// Das Befehlsmenü ausserhalb des Kalender-Tabs (V166): Im Mail-Tab öffnet es sich im kleinen
// Fenster bei der Mail, über das Kürzel oder die Zeile «Befehle …» im Menü des Knopfs.
import { commandsRequestQuery, type MenuRequest, type TabCommand } from '../core/commands/request'
import { COMMANDS_MENU_ID, type MailActionApi, replaceWindow } from './mail-action'

/** Grösse des Fensters, solange das Befehlsmenü darin steht: Platz für elf Zeilen ohne Rollen */
export const COMMANDS_WINDOW = { width: 580, height: 480 } as const

/** Was in einem Hauptfenster markiert ist, alles aus demselben Augenblick */
export interface MarkedMails {
  count: number
  /** Thunderbirds Nummer der Mail, wenn genau eine markiert ist */
  messageId: number | null
  /** Steht für genau diese Mails, wie `selection` in `linus-common/quick-action-commands.ts` */
  selection: string
}

export interface CommandsApi extends Omit<MailActionApi, 'displayedMessage'> {
  /** Die Mail, die der Tab zeigt; `null`: keine oder mehrere (V167) */
  targetMessage(tabId: number): Promise<number | null>
  markedMails(windowId: number): Promise<MarkedMails>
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
  windowId?: number
  type?: string
  spaceId?: number
}

export const isCommandsMenu = (menuItemId: string | number): boolean =>
  menuItemId === COMMANDS_MENU_ID

const NOTHING_KNOWN: MarkedMails = { count: 0, messageId: null, selection: '' }

/**
 * Öffnet es zur Mail oder zu den Mails, die in diesem Mail-Tab gewählt sind. Bis es steht, kann
 * Thunderbird schon die nächste Mail markieren; darum gehen Mail, Zahl und Fingerabdruck
 * zusammen mit.
 */
export async function openCommandsWindow(
  api: CommandsApi,
  { id, windowId = null }: { id: number; windowId?: number | null },
): Promise<void> {
  const marked =
    windowId === null
      ? NOTHING_KNOWN
      : await api.markedMails(windowId).catch((error: unknown) => {
          // Das Befehlsmenü öffnet sich trotzdem, nur sind die Quick Actions gesperrt
          console.error('[Linus-Kalender] Markierte Mails nicht erkannt', error)
          return NOTHING_KNOWN
        })
  // Etwa eine Mail aus einer Datei: Der Tab zeigt sie, markiert ist nichts
  const messageId = marked.count === 0 ? await api.targetMessage(id) : marked.messageId
  const mailCount = messageId === null ? marked.count : 1
  await replaceWindow(
    api,
    commandsRequestQuery({ messageId, windowId, mailCount, selection: marked.selection }),
    COMMANDS_WINDOW,
  )
}

const MAIL_TAB_TYPES = ['mail', 'messageDisplay']

/**
 * Ctrl+Shift+P: im Mail-Tab das Fenster mit dem Befehlsmenü, im Kalender-Tab und im Tab
 * «Linus-Aufgaben» deren eigenes Befehlsmenü. In anderen Tabs geschieht nichts.
 */
export async function runShortcut(api: CommandsApi, tab: CommandTab | undefined): Promise<void> {
  if (tab?.id === undefined) return
  if (MAIL_TAB_TYPES.includes(tab.type ?? '')) {
    return openCommandsWindow(api, {
      id: tab.id,
      ...(tab.windowId !== undefined && { windowId: tab.windowId }),
    })
  }
  if (tab.spaceId === undefined) return
  if (tab.spaceId === (await api.calendarSpace())) {
    await api.askCalendarTab({ run: { kind: 'open' }, at: api.now() })
  } else if (tab.spaceId === (await api.tasksSpace())) {
    await api.askTasksTab({ at: api.now() })
  }
}
