// Das Befehls-Gespräch zwischen den Linus-Add-ins: Jedes nennt die Befehle, die ohne das
// fragende Fenster gehen, und jedes zeigt die Befehle der anderen in seinem Befehlsmenü.
// Ausgeführt wird immer beim Add-in, dem der Befehl gehört; es holt sein Fenster selbst nach vorn.
//
//   Frage:   { type: 'commands' }           Antwort: { name, commands: [{ id, title, hint?, keys?, keywords? }] }
//   Frage:   { type: 'runCommand', id }     Antwort: { ok }
//
// Was von einem anderen Add-in kommt, wird geprüft: Ein Befehl, der nicht passt, fällt weg.
import { addonOf, LINUS_MAIL_ID } from '../../linus-common/addons'
import {
  type LinusCommand,
  parseSiblingCommands as parseCommands,
  type SiblingCommands,
} from '../../linus-common/commands'
import { type QuickActionMenu, quickActionTitle } from '../../linus-common/quick-action-commands'
import type { Translate } from '../format/format'
import { isSibling, SIBLINGS } from '../settings/conversation'
import type { Command, CommandRun, LinusTab } from './commands'

export {
  type CommandsAnswer,
  type CommandsRequest,
  parseRunAnswer,
  type SiblingCommands,
} from '../../linus-common/commands'

export type SharedCommand = LinusCommand

/** Wie im Baustein, aber nur für die anderen: Die eigene Kennung ist kein Geschwister */
export const parseSiblingCommands = (addonId: string, answer: unknown): SiblingCommands | null =>
  isSibling(addonId) ? parseCommands(addonId, answer) : null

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

/** Die Quick Actions von Linus-Mail als Zeilen des Befehlsmenüs, in der Gruppe seiner Befehle */
export function quickActionCommandList(menu: QuickActionMenu | null): Command[] {
  const mail = addonOf(LINUS_MAIL_ID)
  if (!menu || !mail) return []
  const { windowId, selection, actions } = menu
  return actions.map(
    (action): Command => ({
      id: `sibling-${mail.slug}-quick-action-${action.id}`,
      label: quickActionTitle(action),
      hint: action.detail,
      run: { kind: 'quickAction', run: { id: action.id, windowId: windowId ?? -1, selection } },
      keywords: [mail.name, ...(action.keywords ?? [])],
      addon: mail.name,
      color: action.color,
      ...(action.hint && { title: action.hint }),
      ...((action.blocked || windowId === null) && { isBlocked: true }),
    }),
  )
}

/** Die Befehle der anderen Linus-Add-ins als Zeilen des Befehlsmenüs */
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
        addon: name,
        ...(hint && { title: hint }),
      }),
    )
  })
