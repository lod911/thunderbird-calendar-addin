// Die Quick Actions von Linus-Mail im Befehlsmenü (Strg+Umschalt+P) aller Linus-Add-ins:
//
//   Frage:   { type: 'quickActionCommands', windowId }              Antwort: QuickActionMenu
//   Frage:   { type: 'runQuickAction', id, windowId, selection }    Antwort: { ok, message? }
//
// Sie stehen nicht in der Antwort auf `commands`: Eine ältere Version zeigte gesperrte sonst als
// frei, und das Menü wartete auf sie. Wer Linus-Mail nicht erreicht, zeigt sie nicht.
//
// `selection` steht für die Mails, die beim Fragen markiert waren. Linus-Mail verschiebt nur, wenn
// im selben Fenster noch genau diese markiert sind. Nennt ein Menü die Mails selbst, nimmt es den
// Fingerabdruck beim Öffnen auch selbst (`lockForOtherMails`); die Regel steht im README.
import { fillText, GERMAN_QUICK_ACTIONS_TEXTS } from './quick-action-texts'
import { inTime, isColor, isId, isRecord, isText, parseList } from './reading'

export interface QuickActionCommand {
  id: string
  name: string
  /** `#rrggbb` */
  color: string
  /** Rechts in der Zeile: das Konto, bei einer gesperrten kurz der Grund */
  detail: string
  /** Der ganze Grund, als Tooltip und für Screenreader */
  hint?: string
  /** Lässt sich nicht ausführen */
  blocked?: true
  /** Wörter, unter denen die Suche sie auch findet */
  keywords?: string[]
}

export interface QuickActionMenu {
  /** Das Hauptfenster, dessen Markierung gilt; `null`: Es ist nicht eindeutig, alle sind gesperrt */
  windowId: number | null
  /** Was dort markiert ist; geht beim Ausführen unverändert zurück */
  selection: string
  actions: QuickActionCommand[]
}

export interface QuickActionRun {
  id: string
  windowId: number
  selection: string
}

/** `message`: Es wurde nichts verschoben, und darum nicht */
export type QuickActionRunAnswer = { ok: true } | { ok: false; message: string }

export type QuickActionCommandsRequest =
  | { type: 'quickActionCommands'; windowId: number | null }
  | ({ type: 'runQuickAction' } & QuickActionRun)

/** Der Weg des Befehlsmenüs zu den Quick Actions */
export interface QuickActionCommandsAccess {
  /**
   * @param windowId Das Fenster, aus dem das Menü geöffnet wurde; `null`: keines der Hauptfenster
   * @returns `null`: Es gibt keine zu zeigen
   */
  load(windowId: number | null): Promise<QuickActionMenu | null>
  run(run: QuickActionRun): Promise<QuickActionRunAnswer>
}

/** So lange kommen die Zeilen nach; das Menü ist längst offen */
const LOAD_MS = 5000
/** Länger, als Linus-Mail für den Entscheid braucht: Danach verschiebt es nicht mehr */
const RUN_MS = 20_000
const MAX_SELECTION = 200

/** So steht eine Quick Action in jedem Befehlsmenü */
export const quickActionTitle = ({ name }: Pick<QuickActionCommand, 'name'>): string =>
  `Quick Action: ${name}`

const isWindow = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0
const isSelection = (value: unknown): value is string => isText(value, MAX_SELECTION)

function parseCommand(value: unknown): QuickActionCommand | null {
  if (!isRecord(value) || !isId(value.id) || !isText(value.name) || !isColor(value.color)) {
    return null
  }
  const { id, name, color, detail, hint, blocked, keywords } = value
  if (typeof detail !== 'string' || (hint !== undefined && !isText(hint))) return null
  if (
    keywords !== undefined &&
    !(Array.isArray(keywords) && keywords.every((each) => isText(each)))
  )
    return null
  return {
    id,
    name,
    color,
    detail,
    ...(hint !== undefined && { hint }),
    ...(blocked !== undefined && blocked !== false && { blocked: true }),
    ...(keywords !== undefined && { keywords: keywords as string[] }),
  }
}

export function parseQuickActionMenu(value: unknown): QuickActionMenu | null {
  if (!isRecord(value) || !Array.isArray(value.actions)) return null
  const { windowId, selection, actions } = value
  if ((windowId !== null && !isWindow(windowId)) || typeof selection !== 'string') return null
  if (selection.length > MAX_SELECTION) return null
  return { windowId, selection, actions: parseList(actions, parseCommand) }
}

function parseRunAnswer(value: unknown): QuickActionRunAnswer {
  const { noRunAnswer, failed } = GERMAN_QUICK_ACTIONS_TEXTS
  if (!isRecord(value) || typeof value.ok !== 'boolean') return { ok: false, message: noRunAnswer }
  if (value.ok) return { ok: true }
  return { ok: false, message: isText(value.message) ? value.message : failed }
}

/**
 * Die fragende Seite, über Nachrichten an Linus-Mail
 *
 * @param ask Fragt Linus-Mail; `null`, `undefined` oder ein Fehler: Es antwortet nicht
 */
export function quickActionCommandsOver(
  ask: (request: QuickActionCommandsRequest) => Promise<unknown>,
): QuickActionCommandsAccess {
  const answerTo = (request: QuickActionCommandsRequest, limitMs: number) =>
    inTime(
      ask(request).catch(() => null),
      limitMs,
    )
  return {
    load: async (windowId) =>
      parseQuickActionMenu(await answerTo({ type: 'quickActionCommands', windowId }, LOAD_MS)),
    run: async ({ id, windowId, selection }) =>
      parseRunAnswer(await answerTo({ type: 'runQuickAction', id, windowId, selection }, RUN_MS)),
  }
}

/**
 * Für ein Menü, das die markierten Mails selbst nennt: Hat die Markierung gewechselt, bevor
 * Linus-Mail antwortete, gälte die Antwort für andere Mails, als das Menü zeigt. Dann ist jede
 * Quick Action gesperrt.
 *
 * @param selection Der Fingerabdruck aus demselben Augenblick wie die gezeigten Mails
 */
export function lockForOtherMails(
  menu: QuickActionMenu | null,
  selection: string,
): QuickActionMenu | null {
  if (!menu || menu.selection === selection) return menu
  const { otherMailsShort, otherMails } = GERMAN_QUICK_ACTIONS_TEXTS
  return {
    ...menu,
    selection,
    actions: menu.actions.map((action) => ({
      ...action,
      detail: otherMailsShort,
      hint: fillText(otherMails, action.name),
      blocked: true,
    })),
  }
}

/**
 * Die antwortende Seite, nur für Linus-Mail. Ob der Absender fragen darf, prüft der Aufrufer.
 *
 * @returns `undefined`: Die Frage gehört nicht hierher
 */
export function answerQuickActionCommands(
  access: QuickActionCommandsAccess,
  message: unknown,
): Promise<QuickActionMenu | QuickActionRunAnswer | { ok: false } | null> | undefined {
  if (!isRecord(message)) return undefined
  const { type, id, windowId, selection } = message
  if (type === 'quickActionCommands') {
    return windowId === null || isWindow(windowId) ? access.load(windowId) : Promise.resolve(null)
  }
  if (type !== 'runQuickAction') return undefined
  return isId(id) && isWindow(windowId) && isSelection(selection)
    ? access.run({ id, windowId, selection })
    : Promise.resolve({ ok: false })
}
