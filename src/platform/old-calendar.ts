// Das Experiment `oldCalendar`: Thunderbirds eigenen Kalender ersetzen und zurückgeben. Ob die
// Übernahme gilt, steht für den Kalender-Tab bereit, solange Thunderbird läuft.
import type { SetupCommand } from '../core/calendar/setup-menu'
import { parseTakeoverState, type TakeoverState } from '../core/takeover/state'
import { getMessage } from './i18n'

export interface SelfCheck {
  /** Die Version von Thunderbird */
  thunderbird: string
  checks: { name: string; isFound: boolean }[]
}

interface OldCalendarApi {
  selfCheck(): Promise<SelfCheck>
  takeOver(): Promise<unknown>
  release(): Promise<void>
  isTakenOver(): Promise<boolean>
  hideAddressBar(): Promise<boolean>
  openSetup(kind: Exclude<SetupCommand['id'], 'refresh'>, calendarId: string | null): Promise<void>
  refreshCalendars(): Promise<number>
  onRequest: { addListener(listener: (request: unknown) => void): void }
}
interface SessionApi {
  storage: {
    session: {
      get(key: string): Promise<Record<string, unknown>>
      set(values: Record<string, unknown>): Promise<void>
    }
  }
}
const api = () => (messenger as unknown as { oldCalendar: OldCalendarApi }).oldCalendar
const session = () => (messenger as unknown as SessionApi).storage.session

const STATE_KEY = 'takeoverState'
/** Gründe, die das Experiment als Kürzel nennt, und ihr Satz für den User */
const REASONS: Record<string, string | undefined> = {
  'calendar-not-found': 'errorCalendarNotFound',
  offline: 'setupOffline',
}

/** Prüft zuerst jede Stelle im Innern von Thunderbird; fehlt eine, bleibt alles Alte */
export const takeOver = async (): Promise<TakeoverState> =>
  parseTakeoverState(await api().takeOver())

export const release = (): Promise<void> => api().release()

export const selfCheck = (): Promise<SelfCheck> => api().selfCheck()

export const isTakenOver = (): Promise<boolean> => api().isTakenOver()

/**
 * Blendet über dem eigenen Tab Thunderbirds Zeile mit der Adresse `moz-extension://…` aus (V184).
 * `false`: Diese Version von Thunderbird hat die Stelle nicht; die Zeile bleibt.
 */
export const hideAddressBar = (): Promise<boolean> => api().hideAddressBar()

/**
 * Öffnet Thunderbirds eigenes Fenster für einen neuen Kalender, die Eigenschaften oder die
 * Rückfrage vor dem Entfernen (V177), oder stösst Thunderbirds Abgleich an (V193). Geht
 * unabhängig davon, ob die Übernahme gilt.
 * @returns Bei «Mit Server synchronisieren», wie viele Kalender Thunderbird abgleicht; sonst `null`
 */
export async function openSetup(command: SetupCommand): Promise<number | null> {
  try {
    if (command.id === 'refresh') return await api().refreshCalendars()
    await api().openSetup(command.id, 'calendarId' in command ? command.calendarId : null)
    return null
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(REASONS[reason] ? getMessage(REASONS[reason]) : reason)
  }
}

/** Meldet, was Thunderbirds eigenen Kalender öffnen wollte; weckt das Hintergrundskript */
export const onOldRequest = (listener: (request: unknown) => void): void =>
  api().onRequest.addListener(listener)

export const rememberTakeover = (state: TakeoverState): Promise<void> =>
  session().set({ [STATE_KEY]: state })

/** `null`: Der Hintergrund hat noch nicht entschieden */
export async function loadTakeover(): Promise<TakeoverState | null> {
  const stored = (await session().get(STATE_KEY))[STATE_KEY]
  return stored === undefined ? null : parseTakeoverState(stored)
}

/** Liefert die Funktion, die den Zuhörer wieder abmeldet */
export function onTakeoverChange(listener: (state: TakeoverState) => void): () => void {
  const onChanged = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area === 'session' && changes[STATE_KEY]) {
      listener(parseTakeoverState(changes[STATE_KEY].newValue))
    }
  }
  messenger.storage.onChanged.addListener(onChanged)
  return () => messenger.storage.onChanged.removeListener(onChanged)
}
