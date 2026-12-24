// Was jede Komponente des Kalender-Tabs braucht: Speicher, Einstellungen, die Uhr.
import { createContext } from 'preact'
import { useContext, useEffect, useState } from 'preact/hooks'
import type { Calendar, Item } from '../core/calendar/types'
import type { ChangelogEntry } from '../core/changelog/changelog'
import type { Settings } from '../core/settings/settings'
import type { CalendarStore } from '../core/store/calendar-store'
import { MINUTE_MS } from '../core/time/days'
import { getMessage } from '../platform/i18n'

/** Was die Laschen «Change-Log», «3rd-Party Libraries» und «Über» von aussen brauchen */
export interface AboutServices {
  /** Die installierte Version laut Manifest */
  version: string
  /** Öffnet die Adresse im Browser des Systems */
  openLink(url: string): void
  /** Die veröffentlichten Versionen; der einzige Netzzugriff des Add-ins */
  loadPublishedChangelog(): Promise<ChangelogEntry[]>
}

export interface AppServices {
  store: CalendarStore
  settings: Settings
  updateSettings(changes: Partial<Settings>): void
  now(): number
  about: AboutServices
}

export const AppContext = createContext<AppServices | null>(null)

export function useApp(): AppServices {
  const services = useContext(AppContext)
  if (!services) throw new Error('AppContext fehlt')
  return services
}

/** Zeichnet neu, sobald sich im Speicher etwas ändert */
export function useStoreVersion(store: CalendarStore): number {
  const [version, setVersion] = useState(store.version)
  useEffect(() => store.subscribe(() => setVersion(store.version)), [store])
  return version
}

/** Die Uhrzeit, jede Minute neu: für die Linie «jetzt» und für «heute» */
export function useNow(now: () => number): number {
  const [value, setValue] = useState(now)
  useEffect(() => {
    const timer = setInterval(() => setValue(now()), MINUTE_MS)
    return () => clearInterval(timer)
  }, [now])
  return value
}

/** Kurzform für Texte aus `_locales` */
export const t = (key: string, ...values: (string | number)[]): string =>
  getMessage(key, values.map(String))

export const DEFAULT_COLOR = '#57606a'

export const colorOf = (calendars: Calendar[], item: Pick<Item, 'calendarId'>): string =>
  calendars.find((calendar) => calendar.id === item.calendarId)?.color ?? DEFAULT_COLOR
