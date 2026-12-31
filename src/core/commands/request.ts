// Zwei Wünsche rund ums Befehlsmenü (V166, V168): das Befehlsmenü im kleinen Fenster bei der
// Mail, und ein Befehl, den der Kalender-Tab ausführen soll.
import { AREAS, type Area } from '../settings/settings'
import type { CommandRun } from './commands'

/** Das Befehlsmenü im kleinen Fenster; es wirkt auf diese Mail oder auf nichts */
export interface CommandsRequest {
  /** Thunderbirds Nummer der Mail in dieser Sitzung; `null`: keine oder mehrere gewählt */
  messageId: number | null
  /** Das Fenster, aus dem es geöffnet wurde: Dort gelten die Quick Actions von Linus-Mail */
  windowId: number | null
  /** So viele Mails waren dort beim Öffnen markiert */
  mailCount: number
  /** Steht für genau diese Mails; leer: unbekannt, dann sind die Quick Actions gesperrt */
  selection: string
}

export const commandsRequestQuery = ({
  messageId,
  windowId,
  mailCount,
  selection,
}: CommandsRequest): string =>
  `?mail=${messageId ?? ''}&commands=1&window=${windowId ?? ''}&count=${mailCount}` +
  `&selection=${encodeURIComponent(selection)}`

const parseNumber = (text: string | null): number | null =>
  text !== null && /^\d+$/.test(text) ? Number(text) : null

export function parseCommandsRequest(search: string): CommandsRequest | null {
  const query = new URLSearchParams(search)
  if (query.get('commands') !== '1') return null
  const mail = query.get('mail') ?? ''
  const messageId = parseNumber(mail)
  if (messageId === null && mail !== '') return null
  return {
    messageId,
    windowId: parseNumber(query.get('window')),
    mailCount: parseNumber(query.get('count')) ?? 0,
    selection: query.get('selection') ?? '',
  }
}

/**
 * Was der Kalender-Tab für andere ausführt; `open` öffnet dort das Befehlsmenü selbst, `tasks`
 * zeigt den Bereich Planen mit der Aufgabenliste (statt Thunderbirds Aufgaben-Tab, V180)
 */
export type TabCommandRun =
  | Extract<CommandRun, { kind: 'new' | 'area' | 'settings' | 'sync' }>
  | { kind: 'open' }
  | { kind: 'tasks' }

export interface TabCommand {
  run: TabCommandRun
  /** Wann verlangt; unterscheidet zwei gleiche Befehle nacheinander */
  at: number
}

/** So lange gilt ein Befehl; ein älterer stammt aus einer früheren Sitzung */
const FRESH_MS = 60_000

function parseRun(value: unknown): TabCommandRun | null {
  if (typeof value !== 'object' || value === null) return null
  const { kind, type, area } = value as Record<string, unknown>
  if (kind === 'settings' || kind === 'sync' || kind === 'open' || kind === 'tasks') {
    return { kind }
  }
  if (kind === 'new') return type === 'task' || type === 'event' ? { kind, type } : null
  if (kind === 'area') return AREAS.includes(area as Area) ? { kind, area: area as Area } : null
  return null
}

/** Der Tab «Linus-Aufgaben» soll sein Befehlsmenü öffnen: Das Kürzel traf nicht die Seite */
export interface MenuRequest {
  /** Wann verlangt; unterscheidet zwei gleiche Wünsche nacheinander */
  at: number
}

export function parseMenuRequest(value: unknown, nowMs: number): MenuRequest | null {
  if (typeof value !== 'object' || value === null) return null
  const { at } = value as Record<string, unknown>
  return typeof at !== 'number' || nowMs - at > FRESH_MS ? null : { at }
}

export function parseTabCommand(value: unknown, nowMs: number): TabCommand | null {
  if (typeof value !== 'object' || value === null) return null
  const { run, at } = value as Record<string, unknown>
  const parsed = parseRun(run)
  if (!parsed || typeof at !== 'number' || nowMs - at > FRESH_MS) return null
  return { run: parsed, at }
}
