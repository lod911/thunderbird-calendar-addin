// Das Gespräch zwischen den Laschen «Linus-Kalender» und «Linus-Aufgaben», von Seite zu Seite.
// Hinüber gehen nur Kennung und Meldungstext (mit dem Titel) der angefangenen Einträge.
import type { LinusTab } from '../core/commands/commands'
import type { BegunEntry, OtherTabServices, TabPanel } from '../core/panel/other-tab'

const CHANNEL = 'linus-kalender-angefangen'
/** Schweigt eine Seite so lange, lässt sich dort nichts zurückholen */
const ANSWER_MS = 1000

/** `from` und `to` sind Seiten; `to: null` geht an alle */
type Message = { from: string; tab: LinusTab } & (
  | { kind: 'ask' }
  | { kind: 'begun'; to: string | null; begun: BegunEntry[] }
  | { kind: 'show'; to: string; operation: string }
  | { kind: 'shown'; to: string }
)
type Content<T = Message> = T extends Message ? Omit<T, 'from' | 'tab'> : never

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null
function isEntry(value: unknown): value is BegunEntry {
  if (!isRecord(value)) return false
  const { operation, text, isSaving } = value
  return typeof operation === 'string' && typeof text === 'string' && typeof isSaving === 'boolean'
}

/** Auf dem Kanal kann auch stehen, was diese Fassung nicht kennt */
function isMessage(data: unknown): data is Message {
  if (!isRecord(data)) return false
  const { kind, from, tab, to, begun, operation } = data
  if (typeof from !== 'string' || (tab !== 'calendar' && tab !== 'tasks')) return false
  if (kind === 'ask') return true
  if (kind === 'begun') {
    return (to === null || typeof to === 'string') && Array.isArray(begun) && begun.every(isEntry)
  }
  if (typeof to !== 'string') return false
  return kind === 'shown' || (kind === 'show' && typeof operation === 'string')
}

export interface OtherTab extends OtherTabServices {
  /** Die Seite verschwindet: Nichts mehr ist hier angefangen */
  leave(): void
}

async function comeToFront(): Promise<void> {
  const current = await messenger.tabs.getCurrent()
  if (current?.id === undefined) return
  await messenger.tabs.update(current.id, { active: true })
  if (current.windowId !== undefined) {
    await messenger.windows.update(current.windowId, { focused: true })
  }
}

/**
 * @param tab Die eigene Lasche
 * @param onError Die eigene Seite kommt nicht nach vorn
 */
export function otherTab(tab: LinusTab, onError: (error: unknown) => void): OtherTab {
  const page = crypto.randomUUID()
  const channel = new BroadcastChannel(CHANNEL)
  let panel: TabPanel | null = null
  /** Der zuletzt gemeldete Stand: Nicht jeder Tastendruck ändert ihn */
  let told = '[]'
  /** Die Seiten, deren Antwort auf «Zurückholen» aussteht */
  const waiting = new Map<string, ReturnType<typeof setTimeout>>()

  const post = (content: Content) => channel.postMessage({ from: page, tab, ...content })

  channel.onmessage = ({ data }: MessageEvent<unknown>) => {
    if (!panel || !isMessage(data) || data.tab === tab) return
    if ('to' in data && data.to !== null && data.to !== page) return
    if (data.kind === 'ask') {
      post({ kind: 'begun', to: data.from, begun: panel.begun() })
    } else if (data.kind === 'begun') {
      panel.heard({ page: data.from, tab: data.tab, begun: data.begun }, data.to !== null)
    } else if (data.kind === 'show') {
      post({ kind: 'shown', to: data.from })
      panel.show(data.operation)
      comeToFront().catch(onError)
    } else {
      clearTimeout(waiting.get(data.from))
      waiting.delete(data.from)
    }
  }

  return {
    connect: (connected) => {
      panel = connected
      return () => {
        if (panel === connected) panel = null
      }
    },
    changed: () => {
      if (!panel) return
      const begun = panel.begun()
      const next = JSON.stringify(begun)
      if (next === told) return
      told = next
      post({ kind: 'begun', to: null, begun })
    },
    ask: () => post({ kind: 'ask' }),
    bringBack: ({ page: to, operation }) => {
      clearTimeout(waiting.get(to))
      waiting.set(
        to,
        setTimeout(() => {
          waiting.delete(to)
          panel?.unanswered()
        }, ANSWER_MS),
      )
      post({ kind: 'show', to, operation })
    },
    leave: () => {
      if (!panel) return
      post({ kind: 'begun', to: null, begun: [] })
      panel = null
      channel.close()
    },
  }
}
