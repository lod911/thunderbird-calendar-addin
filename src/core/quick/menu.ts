// Das Untermenü «Linus-Kalender» mit den Schnellaktionen im Rechtsklick-Menü einer Mail (V162,
// K8.7): Zeilen und Wahl.
import { writableCalendars } from '../calendar/choice'
import type { ItemType } from '../calendar/types'
import type { Translate } from '../format/format'
import type { DraftContext } from '../panel/draft'
import { fixedActions, type QuickAction, quickLabel, type RecentQuick, shownRecents } from './quick'

/** `list`: die Nachrichtenliste; `page`: die gezeigte Mail */
export const QUICK_PLACES = ['list', 'page'] as const
export type QuickPlace = (typeof QUICK_PLACES)[number]

/** Auf einem Link, einer Markierung oder einem Bild meldet Thunderbird nicht «page» */
export const QUICK_CONTEXTS: Record<QuickPlace, string[]> = {
  list: ['message_list'],
  page: ['page', 'link', 'selection', 'image'],
}
const MAX_SUBJECT = 40
const RECENT_ROWS = 4

/** Eine Zeile, wie `messenger.menus.create` und `messenger.menus.update` sie nehmen */
export interface QuickMenuEntry {
  id: string
  parentId?: string
  contexts?: string[]
  type?: 'separator'
  title?: string
  enabled: boolean
  visible: boolean
}

export interface QuickMenuInput {
  /** Betreff der einen gewählten Mail; `null`: noch nicht bekannt */
  subject: string | null
  recents: RecentQuick[]
  context: DraftContext
  /** Nicht genau eine Mail gewählt */
  isHidden?: boolean
}

export type QuickChoice =
  | { kind: 'action'; action: QuickAction }
  /** «Aufgabe …» und «Termin …» öffnen das Feld */
  | { kind: 'panel'; type: ItemType }

/** Thunderbird liest `&` als Marke für ein Kürzel */
const plain = (text: string) => text.replace(/&/g, '&&')

export function quickMenuTitle(subject: string | null, t: Translate): string {
  if (subject === null) return t('quickMenuGeneric')
  const tidy = subject.trim() || t('mailNoSubject')
  const short = tidy.length > MAX_SUBJECT ? `${tidy.slice(0, MAX_SUBJECT).trimEnd()}…` : tidy
  return plain(t('quickMenuTitle', short))
}

const FIXED_IDS = ['next', 'friday', 'week'] as const

/**
 * Alle Zeilen eines Menüs, immer dieselben: Das Gerüst entsteht einmal, beim Aufklappen ändern sich
 * nur Titel, Sperre und Sichtbarkeit. Ohne Betreff steht in der Liste die allgemeine erste Zeile; in
 * der gezeigten Mail bleibt das Menü weg, bis feststeht, dass dort genau eine Mail steht.
 */
export function quickMenu(
  place: QuickPlace,
  { subject, recents, context, isHidden = false }: QuickMenuInput,
  t: Translate,
): QuickMenuEntry[] {
  const root = `quick-${place}`
  const canTask = writableCalendars(context.calendars, 'task').length > 0
  const canEvent = writableCalendars(context.calendars, 'event').length > 0
  const recent = shownRecents(recents, context)
  const hasRecent = recent.length > 0
  const row = (
    name: string,
    fields: Partial<QuickMenuEntry> & Pick<QuickMenuEntry, 'title'>,
  ): QuickMenuEntry => ({
    id: `${root}-${name}`,
    parentId: root,
    enabled: true,
    visible: true,
    ...fields,
  })
  const line = (name: string, visible = true): QuickMenuEntry => ({
    id: `${root}-${name}`,
    parentId: root,
    type: 'separator',
    enabled: true,
    visible,
  })
  return [
    {
      id: root,
      contexts: QUICK_CONTEXTS[place],
      // Das Menü heisst wie das Add-in (K8.7); welche Mail gemeint ist, sagt die erste Zeile
      title: t('extensionName'),
      enabled: true,
      visible: !isHidden && (place === 'list' || subject !== null),
    },
    row('about', { title: quickMenuTitle(subject, t), enabled: false }),
    ...fixedActions(context.settings).map((action, index) =>
      row(FIXED_IDS[index] ?? '', {
        title: plain(quickLabel(action, context.calendars, t)),
        enabled: canTask,
      }),
    ),
    line('sep1'),
    row('task', { title: t('quickMoreTask'), enabled: canTask }),
    row('event', { title: t('quickMoreEvent'), enabled: canEvent }),
    line('sep2', hasRecent),
    row('head', { title: t('quickRecent'), enabled: false, visible: hasRecent }),
    ...Array.from({ length: RECENT_ROWS }, (_, index) => {
      const action = recent[index]
      return row(`recent${index}`, {
        title: action ? plain(quickLabel(action, context.calendars, t)) : '',
        visible: Boolean(action),
      })
    }),
  ]
}

/** Was die gewählte Zeile verlangt; `null`: keine Zeile der Schnellaktionen */
export function quickChoice(
  menuItemId: string | number,
  { recents, context }: Pick<QuickMenuInput, 'recents' | 'context'>,
): QuickChoice | null {
  const name = /^quick-(?:list|page)-(.+)$/.exec(String(menuItemId))?.[1]
  if (!name) return null
  if (name === 'task' || name === 'event') return { kind: 'panel', type: name }
  const fixed = fixedActions(context.settings)[
    FIXED_IDS.indexOf(name as (typeof FIXED_IDS)[number])
  ]
  if (fixed) return { kind: 'action', action: fixed }
  const index = /^recent(\d)$/.exec(name)?.[1]
  const action = index === undefined ? undefined : shownRecents(recents, context)[Number(index)]
  return action ? { kind: 'action', action } : null
}
