// Das Quick-Actions-Gespräch zwischen den Linus-Add-ins: Die anderen zeigen und ändern in ihrem
// Dialog «Einstellungen», was Linus-Mail gehört.
//
//   Frage:   { type: 'quickActions' }                   Antwort: QuickActionsState
//   Frage:   { type: 'changeQuickActions', change }     Antwort: QuickActionsAnswer, der Stand danach
//
// Ob Linus-Mail diese Fragen kennt, sagt es im Einstellungs-Gespräch (`quickActions: true`). Beide
// Seiten prüfen, was sie bekommen: Eine unstimmige Änderung lehnt Linus-Mail als Ganzes ab; in
// seiner Antwort fällt Unstimmiges einzeln weg.
import type {
  ListedQuickAction,
  QuickAction,
  QuickActionAccount,
  QuickActionChange,
  QuickActionFolder,
  QuickActionProblem,
  QuickActionsAccess,
  QuickActionsAnswer,
  QuickActionsState,
} from './quick-actions'
import { HEX_COLOR } from './settings'

export type QuickActionsRequest =
  { type: 'quickActions' } | { type: 'changeQuickActions'; change: QuickActionChange }

/** Die Antwort auf eine Änderung, die nicht zu lesen war: Es wurde nichts geändert */
export interface QuickActionsRefusal {
  refused: true
}

/** Mit sehr vielen Ordnern dauert die Antwort länger, und eine Änderung ist erst dann gespeichert */
const ANSWER_MS = 15_000
const MAX_ID = 100
const MAX_TEXT = 1000
/** Ein Pfad nennt alle Ordner darüber, in der längeren Schreibweise des Servers */
const MAX_PATH = 8000
/** So tief schachtelt niemand; die Grenze schützt vor einem Baum ohne Ende */
const MAX_DEPTH = 100

const PROBLEMS: Record<QuickActionProblem, true> = {
  nameMissing: true,
  nameTooLong: true,
  nameTaken: true,
  folderMissing: true,
  folderReadOnly: true,
  gone: true,
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown, max = MAX_TEXT): value is string =>
  typeof value === 'string' && value !== '' && value.length <= max
/** Darf leer sein: «Name fehlt» ist ein Grund und keine kaputte Frage, und kein Konto fällt weg */
const isName = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= MAX_TEXT
/** Wie im Speicher von Linus-Mail: Die Kennung wird Teil von Namen in Thunderbirds Leiste */
const isId = (value: unknown): value is string => isText(value, MAX_ID) && /^[\w-]+$/.test(value)
const isColor = (value: unknown): value is string =>
  typeof value === 'string' && HEX_COLOR.test(value)
const isPath = (value: unknown): value is string => isText(value, MAX_PATH) && value.startsWith('/')
const isProblem = (value: unknown): value is QuickActionProblem =>
  typeof value === 'string' && Object.hasOwn(PROBLEMS, value)

function parseTarget(value: unknown): Pick<QuickAction, 'accountId' | 'folderPath'> | null {
  if (!isRecord(value) || !isText(value.accountId) || !isPath(value.folderPath)) return null
  return { accountId: value.accountId, folderPath: value.folderPath }
}

function parseDraft(value: unknown): Omit<QuickAction, 'id'> | null {
  const target = parseTarget(value)
  if (!target || !isRecord(value) || !isName(value.name) || !isColor(value.color)) return null
  return { name: value.name, color: value.color, ...target }
}

function parseAction(value: unknown): QuickAction | null {
  const draft = parseDraft(value)
  return draft && isRecord(value) && isId(value.id) ? { id: value.id, ...draft } : null
}

/** Was nicht genannt ist, bleibt; was genannt ist, muss stimmen */
function parseEdit(value: unknown): Extract<QuickActionChange, { kind: 'edit' }>['changes'] | null {
  if (!isRecord(value)) return null
  const { name, color } = value
  const target = value.target === undefined ? undefined : parseTarget(value.target)
  if (target === null) return null
  if (name !== undefined && !isName(name)) return null
  if (color !== undefined && !isColor(color)) return null
  return {
    ...(name !== undefined && { name }),
    ...(color !== undefined && { color }),
    ...(target && { target }),
  }
}

/** `null`: Etwas daran stimmt nicht, oder diese Version kennt die Änderung nicht */
export function parseQuickActionChange(value: unknown): QuickActionChange | null {
  if (!isRecord(value)) return null
  switch (value.kind) {
    case 'add': {
      const draft = parseDraft(value.draft)
      return draft && { kind: 'add', draft }
    }
    case 'edit': {
      const changes = parseEdit(value.changes)
      return changes && isId(value.id) ? { kind: 'edit', id: value.id, changes } : null
    }
    case 'remove':
      return isId(value.id) ? { kind: 'remove', id: value.id } : null
    case 'restore': {
      const action = parseAction(value.action)
      const { at } = value
      return action && typeof at === 'number' && Number.isSafeInteger(at) && at >= 0
        ? { kind: 'restore', action, at }
        : null
    }
  }
  return null
}

function parseFolders(value: unknown, depth = 1): QuickActionFolder[] {
  if (!Array.isArray(value) || depth > MAX_DEPTH) return []
  return value.flatMap((folder): QuickActionFolder[] => {
    if (!isRecord(folder) || !isPath(folder.path) || !isName(folder.name)) return []
    const folders = parseFolders(folder.folders, depth + 1)
    return [{ path: folder.path, name: folder.name, ...(folders.length > 0 && { folders }) }]
  })
}

function parseAccount(value: unknown): QuickActionAccount | null {
  if (!isRecord(value) || !isText(value.id) || !isName(value.name)) return null
  return {
    id: value.id,
    name: value.name,
    ...(isText(value.address) && { address: value.address }),
    folders: parseFolders(value.folders),
  }
}

function parseListed(value: unknown): ListedQuickAction | null {
  const action = parseAction(value)
  return action && isRecord(value) && isName(value.folderName)
    ? { ...action, folderName: value.folderName }
    : null
}

/** Kennungen benennen im Dialog Zeilen und Knöpfe: Jede gilt nur einmal */
function parseList<T extends { id: string }>(
  values: unknown[],
  parse: (value: unknown) => T | null,
): T[] {
  const found = new Map<string, T>()
  for (const value of values) {
    const entry = parse(value)
    if (entry && !found.has(entry.id)) found.set(entry.id, entry)
  }
  return [...found.values()]
}

/** `null`: Das ist kein Stand der Quick Actions */
export function parseQuickActionsState(value: unknown): QuickActionsState | null {
  if (!isRecord(value) || !Array.isArray(value.accounts) || !Array.isArray(value.actions)) {
    return null
  }
  return {
    accounts: parseList(value.accounts, parseAccount),
    actions: parseList(value.actions, parseListed),
  }
}

/** `null`: Es ist nicht zu sagen, ob etwas geändert wurde */
export function parseQuickActionsAnswer(value: unknown): QuickActionsAnswer | null {
  if (!isRecord(value)) return null
  const state = parseQuickActionsState(value.state)
  const { problem, id } = value
  if (!state || (problem !== undefined && !isProblem(problem))) return null
  return { state, ...(problem && { problem }), ...(isId(id) && { id }) }
}

/** `null`, wenn bis dahin nichts kommt */
async function inTime(work: Promise<unknown>): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ANSWER_MS)
  })
  try {
    return await Promise.race([work, limit])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Die fragende Seite: der Zugang für den Dialog, über Nachrichten an Linus-Mail. Sie wartet 15
 * Sekunden auf eine Antwort.
 *
 * @param ask Fragt Linus-Mail; `null` oder `undefined`: Es antwortet nicht
 */
export function quickActionsOver(
  ask: (request: QuickActionsRequest) => Promise<unknown>,
): QuickActionsAccess {
  const asked = async <T>(request: QuickActionsRequest, parse: (answer: unknown) => T | null) => {
    const answer = (await inTime(ask(request))) ?? null
    if (answer === null) return null
    const parsed = parse(answer)
    if (parsed === null) throw new Error(`Linus-Mail: «${request.type}» ohne brauchbare Antwort`)
    return parsed
  }
  return {
    load: () => asked({ type: 'quickActions' }, parseQuickActionsState),
    change: (change) => asked({ type: 'changeQuickActions', change }, parseQuickActionsAnswer),
  }
}

/**
 * Die antwortende Seite, nur für Linus-Mail. Ob der Absender fragen darf, prüft der Aufrufer.
 *
 * @returns `undefined`: Die Frage gehört nicht hierher
 */
export function answerQuickActions(
  access: QuickActionsAccess,
  message: unknown,
): Promise<QuickActionsState | QuickActionsAnswer | QuickActionsRefusal | null> | undefined {
  if (!isRecord(message)) return undefined
  if (message.type === 'quickActions') return access.load()
  if (message.type !== 'changeQuickActions') return undefined
  const change = parseQuickActionChange(message.change)
  return change ? access.change(change) : Promise.resolve({ refused: true })
}
