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

/**
 * Die Reihenfolge des Befehlsmenüs in jedem Linus-Add-in: alphabetisch nach dem Titel, die
 * Befehle aller Add-ins in einer Liste. Bei gleichem Titel bleibt die Reihenfolge der Liste.
 */
export function byTitle<T>(list: readonly T[], titleOf: (entry: T) => string): T[] {
  return list
    .map((entry, index) => ({ entry, index, title: titleOf(entry) }))
    .sort((a, b) => ORDER.compare(a.title, b.title) || a.index - b.index)
    .map(({ entry }) => entry)
}
