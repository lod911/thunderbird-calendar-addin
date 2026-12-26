// Das Befehls-Gespräch zwischen den Linus-Add-ins: Jedes nennt die Befehle, die ohne das
// fragende Fenster gehen, und jedes zeigt die Befehle der anderen in seinem Befehlsmenü.
// Ausgeführt wird immer beim Add-in, dem der Befehl gehört; es holt sein Fenster selbst nach vorn.
//
//   Frage:   { type: 'commands' }           Antwort: { name, commands: [{ id, title, hint?, keys?, keywords? }] }
//   Frage:   { type: 'runCommand', id }     Antwort: { ok }
//
// Was von einem anderen Add-in kommt, wird geprüft: Ein Befehl, der nicht passt, fällt weg.
import type { Translate } from '../format/format'
import { SIBLINGS } from '../settings/conversation'
import type { Command, CommandRun, LinusTab } from './commands'

export interface SharedCommand {
  id: string
  title: string
  /** Ein Satz, der den Befehl erklärt */
  hint?: string
  /** Das Kürzel, wie es der User liest: «Ctrl+K» */
  keys?: string
  /** Wörter, unter denen die unscharfe Suche den Befehl auch findet */
  keywords?: string[]
}

export type CommandsRequest = { type: 'commands' } | { type: 'runCommand'; id: string }

export interface CommandsAnswer {
  /** So heisst das Add-in in Thunderbird */
  name: string
  commands: SharedCommand[]
}

/** Was ein Befehl von aussen auslöst: einen Tab nach vorn holen, oder ein Befehl an den Kalender-Tab */
export type SharedRun =
  | { kind: 'openTab'; tab: LinusTab }
  | Extract<CommandRun, { kind: 'new' | 'area' | 'settings' | 'sync' }>

const SHARED: readonly { id: string; run: SharedRun }[] = [
  { id: 'open-calendar', run: { kind: 'openTab', tab: 'calendar' } },
  { id: 'open-tasks', run: { kind: 'openTab', tab: 'tasks' } },
  { id: 'new-event', run: { kind: 'new', type: 'event' } },
  { id: 'new-task', run: { kind: 'new', type: 'task' } },
  { id: 'goto-plan', run: { kind: 'area', area: 'plan' } },
  { id: 'goto-find', run: { kind: 'area', area: 'findTime' } },
  { id: 'goto-today', run: { kind: 'area', area: 'today' } },
  { id: 'sync', run: { kind: 'sync' } },
  { id: 'settings', run: { kind: 'settings' } },
]

/**
 * Die Befehle, die Linus-Kalender den anderen anbietet: nur, was ohne das fragende Fenster geht.
 * Befehle zu einer Mail oder einem gewählten Eintrag gehören nicht dazu.
 */
export function sharedCommands(t: Translate): SharedCommand[] {
  const name = t('extensionName')
  const tasks = t('tasksName')
  const titles: Record<string, [title: string, ...keywords: string[]]> = {
    'open-calendar': [t('commandOpenTab', name), t('typeEvent'), t('commandsWordCalendar')],
    'open-tasks': [t('commandOpenTab', tasks), t('typeTask'), name],
    'new-event': [t('commandNewEvent'), t('commandsWordCalendar'), name],
    'new-task': [t('commandNewTask'), tasks, name],
    'goto-plan': [t('commandGoto', t('areaPlan')), t('commandsWordCalendar'), name],
    'goto-find': [t('commandGoto', t('areaFindTime')), t('commandsWordCalendar'), name],
    'goto-today': [t('commandGoto', t('areaToday')), t('commandsWordCalendar'), name],
    sync: [t('setupRefresh'), t('commandsWordCalendar'), name],
    settings: [t('commandSettingsOf', name), t('commandsWordCalendar')],
  }
  return SHARED.flatMap(({ id }) => {
    const [title, ...keywords] = titles[id] ?? []
    return title ? [{ id, title, keywords }] : []
  })
}

/** `null`: Diesen Befehl bietet Linus-Kalender nicht an */
export const sharedRun = (id: unknown): SharedRun | null =>
  SHARED.find((command) => command.id === id)?.run ?? null

/** Die Befehle eines Geschwister-Add-ins, geprüft */
export interface SiblingCommands {
  addonId: string
  name: string
  commands: SharedCommand[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''
const isOptionalText = (value: unknown): value is string | undefined =>
  value === undefined || typeof value === 'string'

function parseCommand(value: unknown): SharedCommand | null {
  if (!isRecord(value) || !isText(value.id) || !isText(value.title)) return null
  const { id, title, hint, keys, keywords } = value
  if (!isOptionalText(hint) || !isOptionalText(keys)) return null
  if (keywords !== undefined && !(Array.isArray(keywords) && keywords.every(isText))) return null
  return {
    id,
    title,
    ...(hint && { hint }),
    ...(keys && { keys }),
    ...(keywords && keywords.length > 0 && { keywords: keywords as string[] }),
  }
}

/**
 * `null`: Das Add-in ist nicht installiert, abgeschaltet, kennt die Frage nicht, oder es nennt
 * keinen Befehl, der sich zeigen lässt. Dann fehlen seine Befehle still.
 */
export function parseSiblingCommands(addonId: string, answer: unknown): SiblingCommands | null {
  const sibling = SIBLINGS.find(({ id }) => id === addonId)
  if (!sibling || !isRecord(answer) || !Array.isArray(answer.commands)) return null
  const seen = new Set<string>()
  const commands = answer.commands.flatMap((value): SharedCommand[] => {
    const command = parseCommand(value)
    if (!command || seen.has(command.id)) return []
    seen.add(command.id)
    return [command]
  })
  if (commands.length === 0) return null
  const named = typeof answer.name === 'string' ? answer.name.trim() : ''
  return { addonId, name: named || sibling.name, commands }
}

export const parseRunAnswer = (answer: unknown): boolean => isRecord(answer) && answer.ok === true

/** Die Befehle der anderen Linus-Add-ins als Zeilen des Befehlsmenüs, in der Reihenfolge der Add-ins */
export const siblingCommandList = (siblings: readonly SiblingCommands[]): Command[] =>
  siblings.flatMap(({ addonId, name, commands }) => {
    const slug = SIBLINGS.find(({ id }) => id === addonId)?.slug ?? addonId
    return commands.map(
      ({ id, title, hint, keys, keywords }): Command => ({
        id: `sibling-${slug}-${id}`,
        label: title,
        hint: keys ? `${name} · ${keys}` : name,
        run: { kind: 'sibling', addonId, id },
        keywords: [name, ...(keywords ?? [])],
        ...(hint && { title: hint }),
      }),
    )
  })
