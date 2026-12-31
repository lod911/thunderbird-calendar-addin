// Was jede Komponente des Kalender-Tabs braucht: Speicher, Einstellungen, die Uhr.
import { createContext } from 'preact'
import { useContext, useEffect, useState } from 'preact/hooks'
import type { AssignRequest } from '../core/assign/assign'
import type { SetupCommand } from '../core/calendar/setup-menu'
import type { Calendar, Item } from '../core/calendar/types'
import type { ChangelogEntry } from '../core/changelog/changelog'
import type { LinusTab, MailAction } from '../core/commands/commands'
import type { SiblingCommands } from '../core/commands/conversation'
import type { TabCommandRun } from '../core/commands/request'
import type { MailTable } from '../core/find-time/table'
import type { MailOutcome } from '../core/mail/outcome'
import type { ShowArea } from '../core/mail/request'
import type { OtherTabServices } from '../core/panel/other-tab'
import type { Place } from '../core/places/places'
import type { RecentQuick } from '../core/quick/quick'
import type { ReminderWork, WorkOutcome } from '../core/reminder/work'
import type { SiblingSettings } from '../core/settings/conversation'
import type { Settings } from '../core/settings/settings'
import type { CalendarStore } from '../core/store/calendar-store'
import type { TakeoverState } from '../core/takeover/state'
import { MINUTE_MS } from '../core/time/days'
import type { LinusAbout } from '../linus-common/about'
import type {
  QuickActionMenu,
  QuickActionRun,
  QuickActionRunAnswer,
} from '../linus-common/quick-action-commands'
import type { QuickActionsAccess } from '../linus-common/quick-actions'
import { getMessage } from '../platform/i18n'

/** Was «Über» in den Einstellungen und Links in Notizen von aussen brauchen */
export interface AboutServices {
  /** Die installierte Version laut Manifest */
  version: string
  /** Öffnet die Adresse im Browser des Systems */
  openLink(url: string): void
  /** Die veröffentlichten Versionen; neben den Ortsvorschlägen der einzige Netzzugriff */
  loadPublishedChangelog(): Promise<ChangelogEntry[]>
}

/** Was ein Eintrag mit seiner Mail tun kann */
export interface MailServices {
  /** Öffnet die Mail in Thunderbird. Gesucht wird erst jetzt, über alle Konten und Ordner (V136). */
  open(messageId: string): Promise<MailOutcome>
  /** Wählt die Mail in ihrem Ordner, wo sie heute liegt; Thunderbird zeigt sie daneben */
  show(messageId: string): Promise<MailOutcome>
  /** Öffnet eine Antwort an den Absender in Thunderbirds Verfassen-Fenster; gesendet wird nichts */
  reply(messageId: string): Promise<MailOutcome>
  /** Öffnet das Weiterleiten der Mail in Thunderbirds Verfassen-Fenster */
  forward(messageId: string): Promise<MailOutcome>
  /** Öffnet eine neue Mail ohne Empfänger und Betreff, mit der Tabelle der Vorschläge (V155) */
  composeTable(table: MailTable): Promise<MailOutcome>
  /** Öffnet die Antwort an den Absender, mit der Tabelle über dem Zitat (V154) */
  replyWithTable(messageId: string, table: MailTable): Promise<MailOutcome>
  /**
   * Setzt die Tabelle in die Mail, die im Linus-Editor in diesem Fenster offen ist (K8.9).
   * «gone»: Das Fenster ist nicht mehr offen.
   */
  insertTable(windowId: number, table: MailTable): Promise<MailOutcome>
  /**
   * Öffnet eine neue Mail, die die Aufgabe weitergibt (V170). «wartet auf …» entsteht erst, wenn
   * der User sie abschickt (V172).
   */
  assign(task: Item, request: AssignRequest): Promise<MailOutcome>
}

/** Das Einstellungs-Gespräch mit den anderen Linus-Add-ins, für den Dialog «Einstellungen» */
export interface SiblingServices {
  /**
   * Die Einstellungen des Add-ins mit dieser Kennung, wie es sie beschreibt.
   * `null`: Es ist nicht installiert, oder seine Version beschreibt sie nicht.
   */
  settings(addonId: string): Promise<SiblingSettings | null>
  /** Ändert ein Feld bei diesem Add-in; die Antwort ist der Stand danach */
  setSetting(addonId: string, key: string, value: string | boolean): Promise<SiblingSettings | null>
  /** Was das Add-in unter «Über» von sich sagt; `null`: Es beschreibt sich nicht */
  about(addonId: string): Promise<LinusAbout | null>
  /** Der Weg zu den Quick Actions von Linus-Mail, für den Eintrag in dessen Gruppe */
  quickActions: QuickActionsAccess
  /** Die Befehle der anderen Linus-Add-ins fürs Befehlsmenü; wer nicht antwortet, fehlt */
  commands(): Promise<SiblingCommands[]>
  /** Lässt das Add-in seinen Befehl ausführen; `false`: Es hat ihn nicht ausgeführt */
  runCommand(addonId: string, id: string): Promise<boolean>
  /**
   * Die Quick Actions von Linus-Mail für die Mails, die im Fenster hinter dem Befehlsmenü markiert
   * sind; `null`: Es gibt keine zu zeigen
   */
  quickActionMenu(): Promise<QuickActionMenu | null>
  runQuickAction(run: QuickActionRun): Promise<QuickActionRunAnswer>
  /** Die zuletzt im Befehlsmenü verwendeten Befehle aller Add-ins, der jüngste zuerst */
  recentCommands(): Promise<string[]>
  /** Merkt sich den eben im Befehlsmenü gewählten Befehl */
  rememberCommand(key: string): void
}

/** Woher das Feld «Ort» seine Vorschläge nimmt (K10.4) */
export interface PlaceServices {
  /** Orte aus bisherigen Terminen und Anschriften aus dem Adressbuch; ohne Netz */
  local(): Promise<Place[]>
  /** Adressen und Orte zu dieser Eingabe von geo.admin.ch und Photon */
  online(query: string, signal: AbortSignal): Promise<Place[]>
}

/** Nur im kleinen Fenster bei der Mail (V135) */
export interface MailWindowServices {
  /** Holt den Kalender-Tab nach vorn, zeigt die Woche des Eintrags und wählt ihn */
  showInCalendar(item: Item): void
  /** Das Overlay «Wann?» braucht Platz: Das Fenster wächst und schrumpft wieder */
  setWide(isWide: boolean): void
  /** Nach einer Schnellaktion ist das Fenster niedrig; für das Feld wächst es auf volle Höhe */
  grow(): void
  /** Merkt für «Zuletzt verwendet», was aus der Mail über das Feld gespeichert wurde (V165) */
  remember(entry: RecentQuick): void
  /** Nach dem Befehlsmenü: niedrig für die Meldung einer Schnellaktion */
  shrink(): void
  /** Holt den Kalender-Tab nach vorn und lässt ihn den Befehl ausführen (V168) */
  command(run: TabCommandRun): void
  /**
   * Thunderbirds eigener Befehl an der Mail des Fensters. Antworten und Weiterleiten gehen mit
   * Linus-Mail in den Linus-Editor.
   * @returns `false`: Die Mail ist in Thunderbird nicht mehr gewählt
   */
  mailAction(action: MailAction): Promise<boolean>
  close(): void
}

/** Nur im Fenster der Erinnerungen (V77) */
export interface ReminderServices {
  /**
   * Übergibt dem Hintergrundskript, was geklickt wurde: ändern und die Erinnerung verwerfen. Die
   * Arbeit läuft weiter, wenn das Fenster schliesst; der Ausgang kommt nur an, solange es offen ist.
   */
  settle(work: ReminderWork): Promise<WorkOutcome>
  /** Holt den Kalender-Tab nach vorn und zeigt den Eintrag im Bereich Heute oder Planen */
  show(item: Item, area: ShowArea): void
  /** Schliesst, sobald alles Übergebene beim Hintergrundskript angekommen ist */
  close(): void
}

export type { ShowArea, ShowRequest } from '../core/mail/request'

export interface AppServices {
  store: CalendarStore
  settings: Settings
  updateSettings(changes: Partial<Settings>): void
  now(): number
  about: AboutServices
  mail: MailServices
  siblings: SiblingServices
  /** `null`: Hier gibt es keine Vorschläge für das Feld «Ort» */
  places: PlaceServices | null
  /** `null` im Kalender-Tab */
  mailWindow: MailWindowServices | null
  /** Ob die Übernahme von Thunderbirds Kalender gilt; `null`: noch nicht entschieden */
  takeover: TakeoverState | null
  /** Öffnet Thunderbirds eigenes Fenster zum Einrichten (V177); `null`: hier nicht möglich */
  setUp: ((command: SetupCommand) => Promise<number | null>) | null
  /** Holt den Kalender-Tab oder den Tab «Linus-Aufgaben» nach vorn; `null`: hier nicht möglich */
  openTab: ((tab: LinusTab) => void) | null
  /** Was in der anderen Lasche angefangen ist; `null` in jedem Fenster und in den Einstellungen */
  otherTab: OtherTabServices | null
}

export const AppContext = createContext<AppServices | null>(null)

/** Wechsel zwischen den Bereichen des Kalender-Tabs; im Fenster bei der Mail gibt es keine */
export interface AreaServices {
  /**
   * Öffnet «Zeit finden» in der Woche von `startMs`, mit der nächstliegenden Dauer (V153).
   * @param durationMinutes `null`: die Standard-Dauer
   */
  findTime(startMs: number | null, durationMinutes: number | null): void
  /** Zeigt den Eintrag im Bereich Planen, in der Woche seines Beginns */
  show(item: Item): void
  /** Ein Befehl von aussen, den die Kopfzeile noch ausführen muss (V168); `null`: keiner */
  command: TabCommandRun | null
  /** Die Kopfzeile hat den Befehl übernommen; er läuft kein zweites Mal */
  commandTaken(): void
}

export const AreaContext = createContext<AreaServices | null>(null)

/** `null` ausserhalb des Kalender-Tabs */
export const useAreas = (): AreaServices | null => useContext(AreaContext)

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
