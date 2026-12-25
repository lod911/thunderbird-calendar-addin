// Schnellaktionen im Rechtsklick-Menü einer Mail (V162): Gerüst, Stand beim Aufklappen, Wahl.
import type { Calendar } from '../core/calendar/types'
import type { Translate } from '../core/format/format'
import type { MailRequest } from '../core/mail/request'
import type { DraftContext } from '../core/panel/draft'
import {
  QUICK_CONTEXTS,
  QUICK_PLACES,
  type QuickMenuEntry,
  type QuickMenuInput,
  type QuickPlace,
  quickChoice,
  quickMenu,
  quickMenuTitle,
} from '../core/quick/menu'
import type { RecentQuick } from '../core/quick/quick'
import type { Settings } from '../core/settings/settings'

/** Eine Mail, soweit das Menü sie braucht */
export interface MenuMail {
  id: number
  subject?: string
}

export interface QuickMenuApi {
  menus: {
    create(properties: Record<string, unknown>): unknown
    update(id: string, properties: Record<string, unknown>): Promise<unknown>
    refresh(): Promise<unknown> | undefined
  }
  loadSettings(): Promise<Settings>
  listCalendars(): Promise<Calendar[]>
  loadRecents(): Promise<RecentQuick[]>
  /** Die eine Mail, die der Tab zeigt; `null` bei keiner oder mehreren */
  displayedMessage(tabId: number): Promise<MenuMail | null>
  now(): number
  t: Translate
}

/** Was Thunderbird beim Aufklappen und beim Klick meldet */
export interface MenuInfo {
  menuItemId?: string | number
  contexts?: string[]
  selectedMessages?: { messages: MenuMail[] }
}

interface MenuTab {
  id?: number
}

async function inputOf(
  api: QuickMenuApi,
  subject: string | null,
  isHidden = false,
): Promise<QuickMenuInput> {
  const [settings, calendars, recents] = await Promise.all([
    api.loadSettings(),
    api.listCalendars(),
    api.loadRecents(),
  ])
  const context: DraftContext = { settings, calendars, nowMs: api.now() }
  return { subject, recents, context, isHidden }
}

/** Was sich an einer Zeile nach dem Anlegen noch ändert */
const stateOf = ({ type, title, enabled, visible }: QuickMenuEntry) =>
  type === 'separator' ? { visible } : { title, enabled, visible }

/** Legt beide Menüs an; der Stand ohne Mail gilt, bis eines aufklappt */
export async function installQuickMenu(api: QuickMenuApi): Promise<void> {
  const input = await inputOf(api, null)
  for (const place of QUICK_PLACES) {
    for (const entry of quickMenu(place, input, api.t)) {
      const { id, parentId, contexts, type } = entry
      api.menus.create({
        id,
        ...(parentId && { parentId }),
        ...(contexts && { contexts }),
        ...(type && { type }),
        ...stateOf(entry),
      })
    }
  }
}

const placeOf = (contexts: string[] = []): QuickPlace | null =>
  QUICK_PLACES.find((place) => QUICK_CONTEXTS[place].some((name) => contexts.includes(name))) ??
  null

/** Die eine Mail, um die es geht: in der Liste die gewählte, sonst die im Tab gezeigte */
async function mailOf(
  api: QuickMenuApi,
  place: QuickPlace,
  info: MenuInfo,
  tab?: MenuTab,
): Promise<MenuMail | null> {
  if (place === 'list') {
    const list = info.selectedMessages?.messages ?? []
    return list.length === 1 && list[0] ? list[0] : null
  }
  return tab?.id === undefined ? null : api.displayedMessage(tab.id)
}

/** Beim Aufklappen: Titel mit Betreff, Zeilen nach Einstellungen und «Zuletzt verwendet» */
export async function showQuickMenu(
  api: QuickMenuApi,
  info: MenuInfo,
  tab?: MenuTab,
): Promise<void> {
  const place = placeOf(info.contexts)
  if (!place) return
  const mail = await mailOf(api, place, info, tab)
  const input = await inputOf(api, mail ? (mail.subject ?? '') : null, !mail)
  await Promise.all(
    quickMenu(place, input, api.t).map((entry) => api.menus.update(entry.id, stateOf(entry))),
  )
  await api.menus.refresh()
}

/**
 * Nach dem Schliessen: Solange das Hintergrundskript schläft, zeigt Thunderbird den letzten Stand.
 * Der soll keinen fremden Betreff nennen und auf anderen Seiten nichts zeigen.
 */
export async function hideQuickMenu(api: QuickMenuApi): Promise<void> {
  await Promise.all([
    api.menus.update('quick-list', { visible: true }),
    api.menus.update('quick-list-about', { title: quickMenuTitle(null, api.t) }),
    api.menus.update('quick-page', { visible: false }),
  ])
}

/** Der Wunsch ans Fenster bei der Mail; `null`: keine Zeile der Schnellaktionen oder keine Mail */
export async function quickRequest(
  api: QuickMenuApi,
  info: MenuInfo,
  tab?: MenuTab,
): Promise<MailRequest | null> {
  const place = /^quick-(list|page)-/.exec(String(info.menuItemId))?.[1] as QuickPlace | undefined
  if (!place) return null
  const mail = await mailOf(api, place, info, tab)
  if (!mail) return null
  const choice = quickChoice(info.menuItemId ?? '', await inputOf(api, null))
  if (!choice) return null
  return choice.kind === 'panel'
    ? { messageId: mail.id, type: choice.type }
    : { messageId: mail.id, type: choice.action.type, quick: choice.action }
}
