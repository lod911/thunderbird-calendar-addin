// Das Befehlsmenü (V166 bis V169): worauf es wirkt, welche Befehle es bietet, wie es sucht.
import {
  blockedLast,
  byTitle,
  MENU_RECENT_TITLE,
  type MenuGroupKind,
  menuGroups,
} from '../../linus-common/commands'
import type { QuickActionRun } from '../../linus-common/quick-action-commands'
import { writableCalendars } from '../calendar/choice'
import type { Item, ItemType } from '../calendar/types'
import { formatMinutes, type Translate } from '../format/format'
import { canShowInCalendar, type ItemCommand, type MenuPlace } from '../menu/item-menu'
import type { DraftContext } from '../panel/draft'
import {
  fixedActions,
  type QuickAction,
  quickLabel,
  type RecentQuick,
  shownRecents,
} from '../quick/quick'
import { sortedByRank } from '../search/fuzzy'
import type { Area } from '../settings/settings'
import { quickShiftMinute } from '../shift/quick-shift'
import { SHIFT_KEYS, type ShiftKey } from '../shift/shift'

/** Was ein Befehl tut; ausgeführt wird er dort, wo auch sein Knopf sitzt */
export type CommandRun =
  | { kind: 'quick'; action: QuickAction }
  /** «Aufgabe aus dieser Mail …»: das Feld, vorausgefüllt */
  | { kind: 'fromMail'; type: ItemType }
  | { kind: 'item'; command: ItemCommand }
  | { kind: 'moveCalendar'; calendarId: string }
  | { kind: 'new'; type: ItemType }
  | { kind: 'area'; area: Area }
  | { kind: 'settings' }
  /** Thunderbirds eigener Abgleich aller Kalender auf einem Server */
  | { kind: 'sync' }
  /** Thunderbirds eigener Befehl an der Mail; Antworten und Weiterleiten mit Linus-Mail im Linus-Editor */
  | { kind: 'mailAction'; action: MailAction }
  /** Holt den anderen Tab von Linus-Kalender nach vorn */
  | { kind: 'openTab'; tab: LinusTab }
  /** Nur im Tab der Aufgaben: was sonst im Tabellen-Menü steht */
  | { kind: 'table'; action: TableAction }
  /** Der Befehl eines anderen Linus-Add-ins: Es führt ihn selbst aus */
  | { kind: 'sibling'; addonId: string; id: string }
  /** Eine Quick Action von Linus-Mail; sie verschiebt dort die markierten Mails */
  | { kind: 'quickAction'; run: QuickActionRun }

/** Die zwei Tabs von Linus-Kalender: der Kalender-Tab und der Tab «Linus-Aufgaben» */
export type LinusTab = 'calendar' | 'tasks'
/** Wo das Befehlsmenü steht; das Fenster bei der Mail zählt zum Kalender-Tab */
export type CommandPlace = LinusTab

export const TABLE_ACTIONS = [
  'columns',
  'resetView',
  'resetFilters',
  'resetOrder',
  'refresh',
] as const
export type TableAction = (typeof TABLE_ACTIONS)[number]

const TABLE_ACTION_LABELS: Record<TableAction, string> = {
  columns: 'tasksColumnsOpen',
  resetView: 'tasksResetView',
  resetFilters: 'tasksResetFilters',
  resetOrder: 'tasksResetOrder',
  refresh: 'tasksRefresh',
}

export const MAIL_ACTIONS = ['reply', 'replyAll', 'forward', 'junk', 'delete'] as const
export type MailAction = (typeof MAIL_ACTIONS)[number]

const MAIL_ACTION_LABELS: Record<MailAction, string> = {
  reply: 'commandMailReply',
  replyAll: 'commandMailReplyAll',
  forward: 'commandMailForward',
  junk: 'commandMailJunk',
  delete: 'commandMailDelete',
}

export interface Command {
  id: string
  label: string
  /** Gedämpft rechts: «sofort», «mit Feld», «Aufgabe» */
  hint: string
  run: CommandRun
  /** Wörter, unter denen die Suche den Befehl auch findet */
  keywords?: string[]
  /** Ein Satz, der den Befehl erklärt; erscheint, wenn die Maus auf der Zeile ruht */
  title?: string
  /** Der Name des anderen Linus-Add-ins, dem der Befehl gehört */
  addon?: string
  /** Der Befehl wirkt auf die Mail oder den gewählten Eintrag */
  isForTarget?: true
  /** `#rrggbb`: mit Ordnersymbol in dieser Farbe */
  color?: string
  /** Lässt sich gerade nicht ausführen; `hint` und `title` sagen, warum */
  isBlocked?: true
}

export type CommandTarget =
  | { kind: 'mail'; subject: string; recents: RecentQuick[] }
  | { kind: 'item'; item: Item }
  /** `mailCount`: So viele Mails sind markiert; für die Befehle zur Mail sind es zu viele */
  | { kind: 'none'; mailCount?: number }

export function commandTargetLabel(target: CommandTarget, t: Translate): string {
  if (target.kind === 'mail') {
    return t('commandsTargetMail', target.subject.trim() || t('mailNoSubject'))
  }
  if (target.kind === 'none') {
    const { mailCount = 0 } = target
    if (mailCount === 0) return t('commandsTargetNone')
    return mailCount === 1 ? t('commandsTargetOneMail') : t('commandsTargetMails', mailCount)
  }
  const { type, title } = target.item
  return t(type === 'task' ? 'commandsTargetTask' : 'commandsTargetEvent', title)
}

function mailCommands(recents: RecentQuick[], context: DraftContext, t: Translate): Command[] {
  const canTask = writableCalendars(context.calendars, 'task').length > 0
  const canEvent = writableCalendars(context.calendars, 'event').length > 0
  const quick = (action: QuickAction, id: string): Command => ({
    id,
    label: quickLabel(action, context.calendars, t),
    hint: t('commandsHintNow'),
    run: { kind: 'quick', action },
  })
  const withPanel = (type: ItemType): Command => ({
    id: `mail-${type}`,
    label: t(type === 'task' ? 'commandTaskFromMail' : 'commandEventFromMail'),
    hint: t('commandsHintPanel'),
    run: { kind: 'fromMail', type },
  })
  return [
    ...(canTask
      ? fixedActions(context.settings).map((action) => quick(action, `quick-${action.rule}`))
      : []),
    ...shownRecents(recents, context).map((action, index) => quick(action, `recent-${index}`)),
    ...(canTask ? [withPanel('task')] : []),
    ...(canEvent ? [withPanel('event')] : []),
    ...MAIL_ACTIONS.map(
      (action): Command => ({
        id: `mail-${action}`,
        label: t(MAIL_ACTION_LABELS[action]),
        hint: t('commandsHintMail'),
        run: { kind: 'mailAction', action },
      }),
    ),
  ]
}

const SHIFT_LABELS: Record<ShiftKey, string> = {
  next: 'commandShiftNext',
  three: 'commandShiftThree',
  week: 'commandShiftWeek',
}

function itemCommands(
  item: Item,
  context: DraftContext,
  t: Translate,
  place: MenuPlace,
): Command[] {
  const plain = (id: string, label: string, run: CommandRun, hint = ''): Command => ({
    id,
    label,
    hint,
    run,
  })
  const edit: CommandRun = { kind: 'item', command: { id: 'edit' } }
  const show = canShowInCalendar(item, place)
    ? [
        plain('item-show-in-calendar', t('tasksShowInCalendar'), {
          kind: 'item',
          command: { id: 'showInCalendar' },
        }),
      ]
    : []
  if (item.isReadOnly) return [plain('item-show', t('menuShow'), edit), ...show]
  const isTask = item.type === 'task'
  const other: ItemType = isTask ? 'event' : 'task'
  const minute = quickShiftMinute(item, context.settings)
  const time = minute === null ? '' : `, ${formatMinutes(minute)}`
  return [
    ...(isTask
      ? [
          plain(
            'item-toggle',
            t(item.isCompleted ? 'taskReopen' : 'taskDone'),
            { kind: 'item', command: { id: 'toggle' } },
            t('commandsHintTask'),
          ),
        ]
      : []),
    ...SHIFT_KEYS.map((key) =>
      plain(`item-shift-${key}`, t('commandShift', t(SHIFT_LABELS[key]) + time), {
        kind: 'item',
        command: { id: 'shift', key },
      }),
    ),
    plain('item-edit', t('menuEdit'), edit),
    plain('item-duplicate', t('menuDuplicate'), { kind: 'item', command: { id: 'duplicate' } }),
    ...show,
    ...(writableCalendars(context.calendars, other).length > 0
      ? [
          plain('item-convert', t(isTask ? 'menuToEvent' : 'menuToTask'), {
            kind: 'item',
            command: { id: 'convert', type: other },
          }),
        ]
      : []),
    ...writableCalendars(context.calendars, item.type)
      .filter((calendar) => calendar.id !== item.calendarId)
      .map((calendar) =>
        plain(`item-calendar-${calendar.id}`, t('commandMoveCalendar', calendar.name), {
          kind: 'moveCalendar',
          calendarId: calendar.id,
        }),
      ),
    plain('item-delete', t('buttonDelete'), { kind: 'item', command: { id: 'delete' } }),
  ]
}

const generalCommands = (t: Translate): Command[] =>
  (
    [
      ['new-event', t('commandNewEvent'), { kind: 'new', type: 'event' }],
      ['new-task', t('commandNewTask'), { kind: 'new', type: 'task' }],
      ['goto-plan', t('commandGoto', t('areaPlan')), { kind: 'area', area: 'plan' }],
      ['goto-find', t('commandGoto', t('areaFindTime')), { kind: 'area', area: 'findTime' }],
      ['goto-today', t('commandGoto', t('areaToday')), { kind: 'area', area: 'today' }],
      ['open-tasks', t('commandOpenTab', t('tasksName')), { kind: 'openTab', tab: 'tasks' }],
      ['sync', t('setupRefresh'), { kind: 'sync' }],
      ['settings', t('commandSettings'), { kind: 'settings' }],
    ] satisfies [string, string, CommandRun][]
  ).map(([id, label, run]) => ({ id, label, hint: '', run }))

/** Im Tab der Aufgaben: was die Tabelle betrifft, und der Weg in den Kalender-Tab */
const tableCommands = (t: Translate): Command[] =>
  (
    [
      ['new-task', t('commandNewTask'), { kind: 'new', type: 'task' }],
      [
        'open-calendar',
        t('commandOpenTab', t('extensionName')),
        { kind: 'openTab', tab: 'calendar' },
      ],
      ...TABLE_ACTIONS.map((action): [string, string, CommandRun] => [
        `table-${action}`,
        t(TABLE_ACTION_LABELS[action]),
        { kind: 'table', action },
      ]),
      ['settings', t('commandSettings'), { kind: 'settings' }],
    ] satisfies [string, string, CommandRun][]
  ).map(([id, label, run]) => ({ id, label, hint: '', run }))

/**
 * Die Befehle in fester Reihenfolge: erst die zur Mail oder zum Eintrag, dann die allgemeinen.
 *
 * @param place wo das Befehlsmenü steht: Der Tab der Aufgaben hat eigene allgemeine Befehle
 * @param others die Befehle der anderen Linus-Add-ins; sie stehen zuletzt
 */
export function commandList(
  target: CommandTarget,
  context: DraftContext,
  t: Translate,
  place: CommandPlace = 'calendar',
  others: readonly Command[] = [],
): Command[] {
  const isTasks = place === 'tasks'
  const own =
    target.kind === 'mail'
      ? mailCommands(target.recents, context, t)
      : target.kind === 'item'
        ? itemCommands(target.item, context, t, { showsInCalendar: isTasks })
        : []
  return [
    ...own.map((command): Command => ({ ...command, isForTarget: true })),
    ...(isTasks ? tableCommands(t) : generalCommands(t)),
    ...others,
  ]
}

/** Eine Gruppe des Befehlsmenüs, wie es ohne Suchwort steht */
export interface CommandGroup {
  kind: MenuGroupKind
  title: string
  commands: Command[]
}

/**
 * Unter dieser Kennung merkt sich das Befehlsmenü den Befehl als zuletzt verwendet.
 * `null`: Die Zeilen «zuletzt» der Schnellaktionen wechseln ihren Inhalt und zählen nicht.
 */
export const recentKey = (command: Command): string | null =>
  command.id.startsWith('recent-') ? null : command.id

function targetTitle(target: CommandTarget, t: Translate): string {
  if (target.kind === 'mail') return t('commandsGroupMail')
  return t(
    target.kind === 'item' && target.item.type === 'task'
      ? 'commandsGroupTask'
      : 'commandsGroupEvent',
  )
}

/**
 * Das Befehlsmenü ohne Suchwort, in jedem Linus-Add-in gleich: zuerst «Zuletzt verwendet», dann
 * die Befehle zur Mail oder zum gewählten Eintrag, dann Linus-Kalender, dann die anderen
 * Linus-Add-ins nach ihrem Namen. In jeder Gruppe alphabetisch.
 *
 * @param recent die Kennungen der zuletzt verwendeten Befehle, der jüngste zuerst
 */
export function commandGroups(
  list: readonly Command[],
  recent: readonly string[],
  target: CommandTarget,
  t: Translate,
): CommandGroup[] {
  const titles: Record<Exclude<MenuGroupKind, 'sibling'>, () => string> = {
    recent: () => MENU_RECENT_TITLE,
    target: () => targetTitle(target, t),
    own: () => t('extensionName'),
  }
  return menuGroups(list, {
    keyOf: (command) => command.id,
    titleOf: (command) => command.label,
    addonOf: (command) => command.addon ?? null,
    isForTarget: (command) => command.isForTarget === true,
    recent,
  }).map(({ kind, name, entries }) => ({
    kind,
    title: kind === 'sibling' ? name : titles[kind](),
    commands: entries,
  }))
}

/** Alphabetisch nach dem Titel: So stehen mit Suchwort gleich gute Treffer. */
export const menuOrder = (list: readonly Command[]): Command[] =>
  byTitle(list, (command) => command.label)

/**
 * Unscharf gesucht: Gross, klein und Akzente zählen nicht; mehrere Wörter müssen alle vorkommen,
 * in beliebiger Reihenfolge. Die besten Treffer stehen zuoberst, gesperrte unter allen anderen.
 */
export const matchingCommands = (list: Command[], query: string): Command[] =>
  blockedLast(
    sortedByRank(list, query, (command) => [command.label, ...(command.keywords ?? [])]),
    (command) => command.isBlocked === true,
  )
