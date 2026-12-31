// Thunderbirds Mails: lesen, öffnen, und der Weg vom Fenster bei der Mail in den Kalender-Tab.
import { type PendingAssignment, pendingKey } from '../background/assign'
import { CALENDAR_SPACE, TASKS_SPACE } from '../background/calendar-space'
import {
  type AssignRequest,
  assignAttachment,
  assignSubject,
  assignText,
} from '../core/assign/assign'
import type { Item, ItemRef } from '../core/calendar/types'
import {
  type MenuRequest,
  parseMenuRequest,
  parseTabCommand,
  type TabCommand,
} from '../core/commands/request'
import { type FindRequest, parseFindRequest } from '../core/find-time/request'
import { type ComposeBody, type MailTable, withTable } from '../core/find-time/table'
import type { Translate } from '../core/format/format'
import type { MailSource } from '../core/mail/excerpt'
import {
  failedBecause,
  MAIL_DONE,
  MAIL_GONE,
  MAIL_NO_SENDER,
  type MailOutcome,
} from '../core/mail/outcome'
import { parseShowRequest, type ShowArea, type ShowRequest } from '../core/mail/request'
import { type MailHeader, type MailTextPart, mailSourceOf } from '../core/mail/source'
import { getMessage } from './i18n'
import { askLinusMail } from './mail-action'

/** Was die Typen des Pakets noch nicht kennen */
interface MailApi {
  messages: {
    get(messageId: number): Promise<MailHeader>
    listInlineTextParts(messageId: number): Promise<MailTextPart[]>
    listAttachments(messageId: number): Promise<{ name: string }[]>
    query(info: { headerMessageId: string }): Promise<{ messages: { id: number }[] }>
  }
  compose: {
    beginNew(details?: {
      to: string[]
      subject: string
      plainTextBody: string
      attachments: { file: File; name: string }[]
    }): Promise<{ id: number }>
    beginReply(messageId: number, replyType: 'replyToSender'): Promise<{ id: number }>
    beginForward(messageId: number): Promise<unknown>
    getComposeDetails(tabId: number): Promise<ComposeBody>
    setComposeDetails(
      tabId: number,
      details: { body?: string; plainTextBody?: string },
    ): Promise<void>
  }
  messengerUtilities: { convertToPlainText(html: string): Promise<string> }
  messageDisplay: {
    open(properties: { headerMessageId: string; active: boolean }): Promise<unknown>
  }
  spaces: {
    query(info: { name: string; isSelfOwned: boolean }): Promise<{ id: number }[]>
    open(spaceId: number, windowId?: number): Promise<unknown>
  }
  tabs: {
    query(info: {
      windowId: number
      spaceId?: number
      active?: boolean
    }): Promise<{ id?: number }[]>
    update(tabId: number, properties: { active: boolean }): Promise<unknown>
  }
  calendarData: {
    hasSender(): Promise<boolean>
    showMailInFolder(messageIds: number[]): Promise<boolean>
  }
}
const api = () => messenger as unknown as MailApi

/** Liest Kopfdaten, Text und die Namen der Anhänge einer Mail */
export async function readMail(messageId: number): Promise<MailSource> {
  const { messages, messengerUtilities } = api()
  const [header, parts, attachments] = await Promise.all([
    messages.get(messageId),
    messages.listInlineTextParts(messageId),
    messages.listAttachments(messageId),
  ])
  return mailSourceOf(header, parts, attachments, (html) =>
    messengerUtilities.convertToPlainText(html),
  )
}

/** So beginnt Thunderbirds Fehler, wenn es die Mail in keinem Konto und Ordner findet */
const UNKNOWN_MAIL = 'Unknown or invalid headerMessageId'

/** Öffnet die Mail in einem Tab. Thunderbird sucht sie dafür in allen Konten und Ordnern (V136). */
export async function openMail(headerMessageId: string): Promise<MailOutcome> {
  try {
    await api().messageDisplay.open({ headerMessageId, active: true })
    return MAIL_DONE
  } catch (error) {
    const isUnknown = error instanceof Error && error.message.startsWith(UNKNOWN_MAIL)
    return isUnknown ? MAIL_GONE : failedBecause(error)
  }
}

/**
 * Zeigt die Mail dort, wo sie heute liegt: Thunderbird wechselt in ihren Ordner und wählt sie in
 * der Liste, sodass sie daneben zu lesen ist. Gesucht wird erst jetzt, über alle Konten und Ordner;
 * eine verschobene Mail wird darum an ihrem neuen Ort gefunden. Den Ordner wechselt das Experiment:
 * Die Schnittstelle für Add-ins verlangte dafür ein weiteres Recht.
 */
export async function showMailInFolder(headerMessageId: string): Promise<MailOutcome> {
  try {
    const found = await api().messages.query({ headerMessageId })
    const ids = found.messages.map((message) => message.id)
    if (ids.length === 0) return MAIL_GONE
    return (await api().calendarData.showMailInFolder(ids)) ? MAIL_DONE : MAIL_GONE
  } catch (error) {
    return failedBecause(error)
  }
}

/**
 * Sucht die Mail über ihre Kennung in allen Konten und Ordnern, erst jetzt (V136), und öffnet
 * Thunderbirds Fenster zum Verfassen. Ohne Absenderadresse öffnete Thunderbird nichts und
 * meldete auch nichts; darum wird vorher gefragt (V142).
 */
async function compose(
  headerMessageId: string,
  begin: (messageId: number) => Promise<unknown>,
): Promise<MailOutcome> {
  try {
    if (!(await api().calendarData.hasSender())) return MAIL_NO_SENDER
    const found = await api().messages.query({ headerMessageId })
    const first = found.messages[0]
    if (!first) return MAIL_GONE
    await begin(first.id)
    return MAIL_DONE
  } catch (error) {
    return failedBecause(error)
  }
}

/** Öffnet Thunderbirds Fenster zum Verfassen mit einer Antwort an den Absender; gesendet wird nichts */
export const replyToMail = (headerMessageId: string): Promise<MailOutcome> =>
  compose(headerMessageId, (id) => api().compose.beginReply(id, 'replyToSender'))

/** Öffnet Thunderbirds Fenster zum Verfassen mit der weitergeleiteten Mail */
export const forwardMail = (headerMessageId: string): Promise<MailOutcome> =>
  compose(headerMessageId, (id) => api().compose.beginForward(id))

/**
 * Setzt die Tabelle an den Anfang des Textes im Fenster zum Verfassen. Was Thunderbird schon
 * hineingeschrieben hat (Zitat, Signatur), bleibt stehen. Ob HTML oder reiner Text, bestimmt
 * das Fenster: Es folgt der Einstellung des Mailkontos (V154).
 */
async function insertTable(tabId: number, table: MailTable): Promise<void> {
  const { compose } = api()
  const next = withTable(await compose.getComposeDetails(tabId), table)
  // Ohne erkennbaren Anfang bleibt nur der Weg, den Text zu ersetzen; Empfänger und
  // «Re: Betreff» einer Antwort bleiben dabei (V155).
  await compose.setComposeDetails(tabId, next ?? { body: table.html, plainTextBody: table.text })
}

/** Öffnet eine neue Mail ohne Empfänger und Betreff, mit der Tabelle am Anfang (V155) */
export async function composeTable(table: MailTable): Promise<MailOutcome> {
  try {
    if (!(await api().calendarData.hasSender())) return MAIL_NO_SENDER
    const tab = await api().compose.beginNew()
    await insertTable(tab.id, table)
    return MAIL_DONE
  } catch (error) {
    return failedBecause(error)
  }
}

/**
 * Öffnet eine neue Mail, die die Aufgabe weitergibt: Empfänger, Betreff, lesbarer Text und die
 * Aufgabe als Datei (V170). Zum Fenster wird gemerkt, was es zuweist: «wartet auf …» setzt der
 * Hintergrund erst, wenn die Mail abgeschickt ist (V172).
 */
export async function assignByMail(task: Item, request: AssignRequest): Promise<MailOutcome> {
  try {
    if (!(await api().calendarData.hasSender())) return MAIL_NO_SENDER
    const translate: Translate = (key, ...values) => getMessage(key, values.map(String))
    const { name, type, content } = assignAttachment(task, request, Date.now(), translate)
    const tab = await api().compose.beginNew({
      to: request.to,
      subject: assignSubject(task, translate),
      plainTextBody: assignText(task, translate),
      attachments: [{ file: new File([content as BlobPart], name, { type }), name }],
    })
    const pending: PendingAssignment = {
      calendarId: task.calendarId,
      id: task.id,
      to: request.to,
      form: request.form,
    }
    await messenger.storage.session.set({ [pendingKey(tab.id)]: pending })
    return MAIL_DONE
  } catch (error) {
    return failedBecause(error)
  }
}

/** Öffnet die Antwort an den Absender, mit der Tabelle über dem Zitat (V154) */
export const replyWithTable = (headerMessageId: string, table: MailTable): Promise<MailOutcome> =>
  compose(headerMessageId, async (id) => {
    const tab = await api().compose.beginReply(id, 'replyToSender')
    await insertTable(tab.id, table)
  })

/**
 * Setzt die Tabelle in die Mail, die im Linus-Editor offen ist, an die Schreibmarke (K8.9). Das
 * Fenster des Editors antwortet selbst; ist es zu, antwortet niemand.
 */
export async function insertTableInEditor(
  windowId: number,
  table: MailTable,
): Promise<MailOutcome> {
  const message = { type: 'insertTable', editorWindowId: windowId, html: table.html }
  const answer = await askLinusMail<{ inserted?: boolean }>(message)
  return answer?.inserted ? MAIL_DONE : MAIL_GONE
}

const SHOW_KEY = 'showItem'
const FIND_KEY = 'findRequest'

/** Das verlangte Hauptfenster, sonst das vorderste; mit dem Knopf des Tabs dieses Namens */
async function spacePlace(
  name: string,
  windowId: number | null,
): Promise<{ windowId: number; spaceId: number } | null> {
  const windows = await messenger.windows.getAll({ windowTypes: ['normal'] })
  const target =
    windows.find((candidate) => candidate.id === windowId) ??
    windows.find((candidate) => candidate.focused) ??
    windows[0]
  const [space] = await api().spaces.query({ name, isSelfOwned: true })
  return target?.id === undefined || !space ? null : { windowId: target.id, spaceId: space.id }
}

/**
 * Holt den Kalender-Tab nach vorn. Im Hintergrund: öffnet ihn nur, wenn das Fenster noch keinen
 * hat, und lässt den Tab vorn, der es war (Ersatz für einen wiederhergestellten alten Tab, V179).
 */
export const openCalendarTab = (
  windowId: number | null = null,
  isBackground = false,
): Promise<void> => openSpaceTab(CALENDAR_SPACE, windowId, isBackground)

/** Dasselbe für den Tab «Linus-Aufgaben» */
export const openTasksTab = (windowId: number | null = null, isBackground = false): Promise<void> =>
  openSpaceTab(TASKS_SPACE, windowId, isBackground)

async function openSpaceTab(
  name: string,
  windowId: number | null,
  isBackground: boolean,
): Promise<void> {
  const place = await spacePlace(name, windowId)
  if (!place) {
    console.error(`[Linus-Kalender] Lasche nicht geöffnet: Knopf ${name} oder Hauptfenster fehlt`)
    return
  }
  if (!isBackground) {
    await api().spaces.open(place.spaceId, place.windowId)
    await messenger.windows.update(place.windowId, { focused: true })
    return
  }
  const { tabs } = api()
  const open = await tabs.query({ windowId: place.windowId, spaceId: place.spaceId })
  if (open.length > 0) return
  const [front] = await tabs.query({ windowId: place.windowId, active: true })
  await api().spaces.open(place.spaceId, place.windowId)
  if (front?.id !== undefined) await tabs.update(front.id, { active: true })
}

/** Legt einen Wunsch an den Kalender-Tab ab und holt den Tab nach vorn */
async function askCalendarTab(
  key: string,
  request: unknown,
  windowId: number | null = null,
): Promise<void> {
  await messenger.storage.local.set({ [key]: request })
  await openCalendarTab(windowId)
}

/**
 * Im Kalender-Tab: meldet jeden Wunsch unter `key`, auch einen, der kurz vor dem Öffnen des
 * Tabs kam. Liefert die Funktion, die den Zuhörer wieder abmeldet.
 */
function onRequest<T>(
  key: string,
  parse: (value: unknown, nowMs: number) => T | null,
  listener: (request: T) => void,
): () => void {
  const take = (value: unknown) => {
    const request = parse(value, Date.now())
    if (request) listener(request)
  }
  const onChanged = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area === 'local' && changes[key]) take(changes[key].newValue)
  }
  messenger.storage.onChanged.addListener(onChanged)
  messenger.storage.local
    .get(key)
    .then((stored) => take(stored[key]))
    .catch(() => {})
  return () => messenger.storage.onChanged.removeListener(onChanged)
}

/** Aus der Einladung in der Mail: «Zeit finden» im Kalender-Tab öffnen, mit Bezug zur Mail */
export const requestFind = (wish: Omit<FindRequest, 'at'>): Promise<void> =>
  askCalendarTab(FIND_KEY, { ...wish, at: Date.now() } satisfies FindRequest)

/** Im Kalender-Tab: meldet jeden Wunsch «Andere Zeit vorschlagen» (V155) */
export const onFindRequest = (listener: (request: FindRequest) => void): (() => void) =>
  onRequest(FIND_KEY, parseFindRequest, listener)

const COMMAND_KEY = 'tabCommand'

/** Aus dem Mail-Tab: den Kalender-Tab nach vorn holen und dort den Befehl ausführen (V168) */
export const requestTabCommand = (
  command: TabCommand,
  windowId: number | null = null,
): Promise<void> => askCalendarTab(COMMAND_KEY, command, windowId)

/** Im Kalender-Tab: meldet jeden Befehl, den ein anderer Ort ausführen lässt */
export const onTabCommand = (listener: (command: TabCommand) => void): (() => void) =>
  onRequest(COMMAND_KEY, parseTabCommand, listener)

const TASKS_MENU_KEY = 'tasksMenu'

/** Das Kürzel traf nicht die Seite: Der Tab «Linus-Aufgaben» soll sein Befehlsmenü öffnen */
export async function requestTasksMenu(request: MenuRequest): Promise<void> {
  await messenger.storage.local.set({ [TASKS_MENU_KEY]: request })
  await openTasksTab()
}

/** Im Tab «Linus-Aufgaben»: meldet jeden Wunsch nach dem Befehlsmenü */
export const onTasksMenu = (listener: (request: MenuRequest) => void): (() => void) =>
  onRequest(TASKS_MENU_KEY, parseMenuRequest, listener)

/** Aus dem Fenster bei der Mail: den Kalender-Tab nach vorn holen und den Eintrag zeigen */
export function showInCalendar(item: Item, area: ShowArea = 'plan'): Promise<void> {
  const { calendarId, id, recurrenceId, startMs } = item
  const request: ShowRequest = {
    ref: { calendarId, id, recurrenceId },
    startMs,
    at: Date.now(),
    area,
  }
  return askCalendarTab(SHOW_KEY, request)
}

/** Statt Thunderbirds eigenem Fenster: der Eintrag in seiner Woche, gewählt, mit offenem Feld */
export const openInCalendar = (
  ref: ItemRef,
  startMs: number | null,
  windowId: number | null = null,
): Promise<void> =>
  askCalendarTab(
    SHOW_KEY,
    { ref, startMs, at: Date.now(), area: 'plan', isOpen: true } satisfies ShowRequest,
    windowId,
  )

const SHOW_TASK_KEY = 'showTask'

/**
 * Ein anderes Linus-Add-in will eine Aufgabe sehen (K12.15): den Tab «Linus-Aufgaben» nach vorn
 * holen; dort wird ihre Zeile sichtbar, und ihr Feld geht auf.
 */
export async function showInTasks({
  calendarId,
  id,
  recurrenceId,
  startMs,
}: ItemRef & Pick<Item, 'startMs'>): Promise<void> {
  const request: ShowRequest = {
    ref: { calendarId, id, recurrenceId },
    startMs,
    at: Date.now(),
    area: 'plan',
    isOpen: true,
  }
  await messenger.storage.local.set({ [SHOW_TASK_KEY]: request })
  await openTasksTab()
}

/** Im Tab «Linus-Aufgaben»: meldet jede Aufgabe, die gezeigt werden soll */
export const onShowTask = (listener: (request: ShowRequest) => void): (() => void) =>
  onRequest(SHOW_TASK_KEY, parseShowRequest, listener)

/** Im Kalender-Tab: meldet jeden Wunsch «Im Kalender zeigen» */
export const onShowRequest = (listener: (request: ShowRequest) => void): (() => void) =>
  onRequest(SHOW_KEY, parseShowRequest, listener)

/** Das Fenster bei der Mail: breiter fürs Overlay «Wann?», danach wieder schmal */
export async function resizeWindow(width: number, height?: number): Promise<void> {
  const current = await messenger.windows.getCurrent()
  if (current.id === undefined) return
  await messenger.windows.update(current.id, { width, ...(height !== undefined && { height }) })
}

export async function currentWindowId(): Promise<number | null> {
  return (await messenger.windows.getCurrent()).id ?? null
}

export async function closeWindow(): Promise<void> {
  const current = await messenger.windows.getCurrent()
  if (current.id !== undefined) await messenger.windows.remove(current.id)
}
