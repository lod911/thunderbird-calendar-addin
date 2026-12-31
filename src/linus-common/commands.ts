// Das Befehls-Gespräch zwischen den Linus-Add-ins: Jedes nennt die Befehle, die ohne das
// fragende Fenster gehen, und jedes zeigt die Befehle der anderen in seinem Befehlsmenü
// (Strg+Umschalt+P). Ausgeführt wird immer beim Add-in, dem der Befehl gehört; es holt sein
// Fenster selbst nach vorn.
//
//   Frage:   { type: 'commands' }           Antwort: { name, commands: [{ id, title, hint?, keys?, keywords? }] }
//   Frage:   { type: 'runCommand', id }     Antwort: { ok }
//
// Was von einem anderen Add-in kommt, wird geprüft: Ein Befehl, der nicht passt, fällt weg.
import { addonOf } from './addons'

export interface LinusCommand {
  id: string
  title: string
  /** Ein Satz, der den Befehl erklärt */
  hint?: string
  /** Das Kürzel, wie es der User liest: «Strg+K» */
  keys?: string
  /** Wörter, unter denen die unscharfe Suche den Befehl auch findet */
  keywords?: string[]
}

export type CommandsRequest = { type: 'commands' } | { type: 'runCommand'; id: string }

export interface CommandsAnswer {
  /** So heisst das Add-in in Thunderbird */
  name: string
  commands: LinusCommand[]
}

/** Die Befehle eines anderen Linus-Add-ins, geprüft */
export interface SiblingCommands {
  addonId: string
  name: string
  commands: LinusCommand[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''
const isOptionalText = (value: unknown): value is string | undefined =>
  value === undefined || typeof value === 'string'

function parseCommand(value: unknown): LinusCommand | null {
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
  const sibling = addonOf(addonId)
  if (!sibling || !isRecord(answer) || !Array.isArray(answer.commands)) return null
  const seen = new Set<string>()
  const commands = answer.commands.flatMap((value): LinusCommand[] => {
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

// Deutsch, Gross und Klein gleich, «ü» bei «u», Zahlen nach ihrem Wert, Satzzeichen zählen nicht
const ORDER = new Intl.Collator('de', {
  sensitivity: 'base',
  numeric: true,
  ignorePunctuation: true,
})

/** Alphabetisch nach dem Titel. Bei gleichem Titel bleibt die Reihenfolge der Liste. */
export function byTitle<T>(list: readonly T[], titleOf: (entry: T) => string): T[] {
  return list
    .map((entry, index) => ({ entry, index, title: titleOf(entry) }))
    .sort((a, b) => ORDER.compare(a.title, b.title) || a.index - b.index)
    .map(({ entry }) => entry)
}

/** Mit Suchwort: Was sich gerade nicht ausführen lässt, steht unter allen anderen Treffern. */
export const blockedLast = <T>(hits: readonly T[], isBlocked: (hit: T) => boolean): T[] => [
  ...hits.filter((hit) => !isBlocked(hit)),
  ...hits.filter(isBlocked),
]

/** So heisst die oberste Gruppe des Befehlsmenüs in jedem Linus-Add-in */
export const MENU_RECENT_TITLE = 'Zuletzt verwendet'
/** So viele zuletzt verwendete Befehle zeigt das Befehlsmenü */
export const MENU_RECENT_SHOWN = 5
/** So viele merkt sich ein Add-in; mehr, als es zeigt, weil nicht jeder Befehl immer zu haben ist */
export const MENU_RECENT_KEPT = 20

export type MenuGroupKind = 'recent' | 'target' | 'own' | 'sibling'

export interface MenuGroup<T> {
  kind: MenuGroupKind
  /** Nur bei `sibling`: der Name des Add-ins, sonst leer */
  name: string
  entries: T[]
}

export interface MenuOrder<T> {
  /** Unter dieser Kennung merkt sich das Add-in den Befehl als zuletzt verwendet */
  keyOf(entry: T): string
  titleOf(entry: T): string
  /** `null`: ein Befehl des Add-ins, das das Menü zeigt; sonst der Name des anderen Add-ins */
  addonOf(entry: T): string | null
  /** Wirkt der Befehl auf den gewählten Eintrag (die Mail, den Termin, die Tabelle)? */
  isForTarget?(entry: T): boolean
  /** Die Kennungen der zuletzt verwendeten Befehle, der jüngste zuerst */
  recent: readonly string[]
}

/**
 * Die Reihenfolge des Befehlsmenüs ohne Suchwort, in jedem Linus-Add-in gleich: zuerst die
 * zuletzt verwendeten Befehle aller Add-ins, dann die zum gewählten Eintrag, dann die des
 * eigenen Add-ins, dann die der anderen Add-ins nach deren Namen. In jeder Gruppe alphabetisch;
 * nur «Zuletzt verwendet» beginnt mit dem jüngsten. Jeder Befehl steht einmal, leere Gruppen
 * fehlen.
 */
export function menuGroups<T>(list: readonly T[], order: MenuOrder<T>): MenuGroup<T>[] {
  const byKey = new Map(list.map((entry) => [order.keyOf(entry), entry]))
  const recent: T[] = []
  for (const key of new Set(order.recent)) {
    if (recent.length < MENU_RECENT_SHOWN && byKey.has(key)) recent.push(byKey.get(key) as T)
  }
  const shown = new Set(recent)
  const rest = byTitle(
    list.filter((entry) => !shown.has(entry)),
    order.titleOf,
  )
  const own = rest.filter((entry) => order.addonOf(entry) === null)
  const isForTarget = order.isForTarget ?? (() => false)
  const names = byTitle(
    [...new Set(rest.flatMap((entry) => order.addonOf(entry) ?? []))],
    (name) => name,
  )
  const groups: MenuGroup<T>[] = [
    { kind: 'recent', name: '', entries: recent },
    { kind: 'target', name: '', entries: own.filter(isForTarget) },
    { kind: 'own', name: '', entries: own.filter((entry) => !isForTarget(entry)) },
    ...names.map(
      (name): MenuGroup<T> => ({
        kind: 'sibling',
        name,
        entries: rest.filter((entry) => order.addonOf(entry) === name),
      }),
    ),
  ]
  return groups.filter(({ entries }) => entries.length > 0)
}

/** Setzt den eben ausgeführten Befehl an den Anfang der zuletzt verwendeten. */
export function withRecentCommand(
  list: readonly string[],
  key: string,
  max = MENU_RECENT_KEPT,
): string[] {
  return [key, ...list.filter((each) => each !== key)].slice(0, max)
}

/** Was gespeichert war, geprüft: eine Liste aus Kennungen, jede einmal. */
export function parseRecentCommands(stored: unknown): string[] {
  if (!Array.isArray(stored)) return []
  const keys = stored.filter(
    (key): key is string => typeof key === 'string' && key !== '' && key.length <= 200,
  )
  return [...new Set(keys)].slice(0, MENU_RECENT_KEPT)
}
