// Die einfachen Objekte, die zwischen dem Experiment calendarData und dem Add-in reisen.
// Die Daten gehören Thunderbird; diese Objekte sind nur ein Abbild.
import type { RepeatRule } from './repeat-rule'

/** Ablage in Thunderbird, in der Einträge liegen */
export interface Calendar {
  id: string
  name: string
  color: string
  /** Art der Ablage in Thunderbird: `storage` (lokal), `caldav`, `ics` … */
  type: string
  /** Schreibgeschützt, abgeschaltet oder ohne Netz nicht beschreibbar */
  isReadOnly: boolean
  isDisabled: boolean
  supportsTasks: boolean
  /** Der Server benachrichtigt Eingeladene von sich aus, wenn sich ein Termin ändert */
  notifiesAttendees: boolean
  /**
   * Es gibt eine Absenderadresse (des Kalenders oder des Standardkontos). Ohne sie kann
   * Thunderbird Eingeladenen nichts schicken.
   */
  hasSender: boolean
  /**
   * Thunderbirds eigener Haken in seiner Kalenderliste. Der Kalender-Tab führt eigene Haken und
   * übernimmt diesen nur beim allerersten Start.
   */
  isShownInThunderbird: boolean
}

export type ItemType = 'event' | 'task'
export type AttendeeStatus = 'accepted' | 'declined' | 'tentative' | 'pending'

export interface Reminder {
  minutesBefore: number
}

export interface Attendee {
  name: string
  email: string
  status: AttendeeStatus
  /** Der Organisator steht selbst auf der Liste: Er zählt nicht zu den Eingeladenen */
  isOrganizer?: boolean
}

/** Lesbarer Auszug einer Mail am Eintrag: nur Text, keine aktiven Inhalte */
export interface MailExcerpt {
  from: string
  sentMs: number
  subject: string
  /** Leer in der Stufe «Nur Absender, Datum und Betreff» */
  text: string
  /** Namen der Anhänge; sie selbst bleiben in der Mail */
  attachments: string[]
}

/** Mailverweis: die Mail, aus der der Eintrag entstand */
export interface MailLink {
  /** Kennung der Mail (Message-ID, ohne spitze Klammern); übersteht Verschieben und Archivieren */
  messageId: string
  /** `null`: Nur der Verweis ist gespeichert */
  excerpt: MailExcerpt | null
}

/**
 * Wiederholung, wie das seitliche Feld sie anbietet. `custom`: eine Regel, die in Thunderbird
 * angelegt wurde und hier nicht abgebildet ist; sie bleibt unverändert.
 */
export const REPEATS = ['none', 'daily', 'weekly', 'biweekly', 'monthly', 'yearly'] as const
export type Repeat = (typeof REPEATS)[number] | 'custom'

/** Wie eine Aufgabe zugewiesen wird: lesbare Mail mit `.ics`, oder Aufgabenanfrage für Outlook */
export const ASSIGN_FORMS = ['ics', 'outlook'] as const
export type AssignForm = (typeof ASSIGN_FORMS)[number]

/** Die Aufgabe ist per Mail zugewiesen; der User wartet auf eine Antwort (V172) */
export interface Waiting {
  /** Die Empfänger, wie eingegeben: «Name <adresse>» oder nur die Adresse */
  to: string[]
  /** Wann die Mail abgeschickt wurde */
  sinceMs: number
  form: AssignForm
}

/** Termin oder Aufgabe. Zeiten in Millisekunden seit 1970 (UTC). */
export interface Item {
  id: string
  calendarId: string
  type: ItemType
  title: string
  /** `null` nur bei einer ungeplanten Aufgabe */
  startMs: number | null
  /**
   * Ende, bei ganztägigen Einträgen die Mitternacht nach dem letzten Tag (exklusiv).
   * Eine Aufgabe mit nur einem Datum hat Beginn und Ende gleich.
   */
  endMs: number | null
  /** Datum ohne Uhrzeit: Beginn und Ende sind Mitternacht in der Zeitzone des Users */
  isAllDay: boolean
  /** Zeitzone des Beginns, z. B. `Europe/Zurich`, `UTC` oder `floating` */
  timezone: string | null
  isCompleted: boolean
  /** Wann die Aufgabe abgehakt wurde; `null`: offen, oder der Zeitpunkt ist nicht bekannt */
  completedMs: number | null
  percentComplete: number
  /** Kennung des Vorkommens innerhalb seiner Serie, sonst `null` */
  recurrenceId: string | null
  /** Der Eintrag wiederholt sich (als Vorkommen oder als ganze Serie) */
  isSeries: boolean
  /** Die Regel der Serie; `none` bei einem einzelnen Eintrag */
  repeat: Repeat
  /** Letzter Tag der Serie (Mitternacht an seinem Beginn); `null`: ohne Ende */
  repeatUntilMs: number | null
  /**
   * Die Regel der Serie, wie der Dialog «Wiederholung» sie kennt (K8.5). `null`: keine Serie,
   * oder eine Regel aus Thunderbird, die er nicht abbildet (dann ist `repeat` gleich `custom`).
   */
  repeatRule: RepeatRule | null
  location: string
  /** Die eigene Notiz; der Auszug einer Mail steht in `mail`, nicht hier */
  descriptionText: string
  descriptionHtml: string
  /** Mailverweis und Auszug, wenn der Eintrag aus einer Mail entstand */
  mail: MailLink | null
  /** `null`: nicht zugewiesen, oder die Antwort ist da */
  waiting: Waiting | null
  /** Verknüpfte Termine tragen dieselbe Kennung; `null`: nicht verknüpft */
  linkId: string | null
  /** Provisorischer Termin (Status «vorläufig»); bei einer Einladung setzt ihn der Organisator */
  isProvisional: boolean
  reminders: Reminder[]
  attendees: Attendee[]
  /** Der User ist eingeladen, nicht Organisator: Löschen kann dem Organisator absagen */
  isInvitation: boolean
  /** Die eigene Antwort auf die Einladung; `null`, wenn der User nicht eingeladen ist */
  ownStatus: AttendeeStatus | null
  /** Als «frei» markiert: Der Termin belegt keine Zeit (V151) */
  isFree: boolean
  /** Der Termin ist abgesagt, steht aber noch im Kalender */
  isCancelled: boolean
  /** Der User hat andere eingeladen: Ändern und Löschen können die Eingeladenen verständigen */
  isOrganizer: boolean
  lastModifiedMs: number | null
  /** Kalender nicht beschreibbar oder Eintrag nicht änderbar */
  isReadOnly: boolean
  /**
   * Nur an der Serie, die das Speichern für «alle Vorkommen» liefert: ihre Zeiten von vorher,
   * für «Rückgängig». Aus dem Vorkommen lassen sie sich nicht immer zurückrechnen.
   */
  seriesBefore?: Pick<Item, 'startMs' | 'endMs' | 'isAllDay'>
}

/** Ergebnis des Lesens je Kalender; ein Fehler betrifft nur seinen Kalender */
export interface CalendarItems {
  calendarId: string
  items: Item[]
  durationMs: number
  error: string | null
}

export type TaskFilter = 'open' | 'all'

/** Kennung eines Eintrags; `recurrenceId` nennt ein einzelnes Vorkommen einer Serie */
export type ItemRef = Pick<Item, 'calendarId' | 'id' | 'recurrenceId'>

/**
 * Änderungsauftrag: nur die genannten Felder werden gesetzt, alles andere am Eintrag bleibt.
 * `startMs` und `endMs` beide `null` machen eine Aufgabe ungeplant. `mail` reist immer zusammen
 * mit der Beschreibung: Der Auszug steht für andere Geräte auch in ihrem Text.
 */
export type ItemChanges = Partial<
  Pick<
    Item,
    | 'title'
    | 'mail'
    | 'waiting'
    | 'linkId'
    | 'isProvisional'
    | 'startMs'
    | 'endMs'
    | 'isAllDay'
    | 'location'
    | 'descriptionText'
    | 'descriptionHtml'
    | 'reminders'
    | 'isCompleted'
    | 'percentComplete'
    | 'attendees'
    | 'repeat'
    | 'repeatUntilMs'
    | 'repeatRule'
  >
>

/** Neuer Eintrag. Ein Termin braucht `startMs`; eine Aufgabe ohne Zeiten ist ungeplant. */
export type ItemDraft = ItemChanges & Pick<Item, 'calendarId' | 'type' | 'title'>

/** Wohin ein Eintrag umzieht: in einen anderen Kalender, in die andere Art oder beides */
export interface MoveTarget {
  calendarId?: string
  type?: ItemType
}

/** Bei einem Vorkommen einer Serie: nur dieses oder alle Vorkommen */
export type SeriesScope = 'this' | 'all'

/**
 * `notify`: Der User hat gewählt, dass die Eingeladenen (oder der Organisator) eine Mitteilung
 * bekommen. Ohne dieses Ja geht nichts hinaus. Die Oberfläche fragt, wenn der Eintrag
 * `isOrganizer` trägt, und beim Löschen auch bei `isInvitation`.
 */
export interface NotifyOption {
  notify?: boolean
}

export interface WriteOptions extends NotifyOption {
  /** Bei einem Vorkommen einer Serie; ohne Angabe `all` */
  scope?: SeriesScope
}

export interface Change {
  what: 'added' | 'modified' | 'deleted'
  /** Bei einer Serie der ganze Eintrag, nicht das einzelne Vorkommen */
  item: Item
}

export interface CalendarChange {
  what: 'added' | 'removed' | 'modified' | 'reloaded'
  calendarId: string
}
