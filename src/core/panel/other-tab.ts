// Was in der anderen Lasche (Linus-Kalender oder Linus-Aufgaben) angefangen und nicht gespeichert
// ist: Geht hier ein neuer Eintrag auf, steht dazu eine bleibende Meldung.
import type { LinusTab } from '../commands/commands'

/** Ein angefangener Eintrag, offen im Feld oder beiseitegelegt. Seine Eingaben bleiben, wo sie sind. */
export interface BegunEntry {
  /** Der Vorgang, zu dem der Eintrag gehört */
  operation: string
  /** Was die Meldung sagt, mit seinem Titel */
  text: string
  /** Er wird gerade gespeichert: Ob er angefangen bleibt, zeigt sich gleich */
  isSaving: boolean
}

/** Was in einer Seite gerade angefangen ist; eine geschlossene Seite hat nichts mehr */
export interface TabState {
  /** Die Seite: Nach dem Neuladen ist es eine andere */
  page: string
  tab: LinusTab
  begun: BegunEntry[]
}

/** Ein gemeldeter Eintrag. Er gilt als gemeldet, auch wenn der User die Meldung geschlossen hat. */
export interface Notice {
  page: string
  operation: string
}

/** Was eine Seite zum Gespräch mit der anderen Lasche beiträgt */
export interface TabPanel {
  begun(): BegunEntry[]
  /** Zeigt den angefangenen Eintrag im Feld */
  show(operation: string): void
  /** @param isAnswer Die Antwort auf die eigene Frage; sonst hat sich drüben etwas geändert */
  heard(state: TabState, isAnswer: boolean): void
  /** Die andere Seite hat auf `bringBack` nicht geantwortet */
  unanswered(): void
}

export interface OtherTabServices {
  /** @returns beendet die Verbindung */
  connect(panel: TabPanel): () => void
  /** Hier kann sich geändert haben, was angefangen ist */
  changed(): void
  /** Fragt, was drüben angefangen ist */
  ask(): void
  /** Holt die andere Lasche nach vorn und zeigt dort den Eintrag */
  bringBack(notice: Notice): void
}

/**
 * Die Einträge, zu denen eine Meldung aussteht: auf die eigene Frage jeder noch nicht gemeldete,
 * sonst nur die, deren Meldung noch wartet
 */
export const dueEntries = (
  { begun }: TabState,
  notices: readonly (Notice & { isWaiting: boolean })[],
  isAnswer: boolean,
): BegunEntry[] =>
  begun.filter(
    ({ operation }) =>
      notices.find((notice) => notice.operation === operation)?.isWaiting ?? isAnswer,
  )

/** Die Meldungen, deren Eintrag in seiner Seite nicht mehr angefangen ist */
export const lapsedNotices = <T extends Notice>({ page, begun }: TabState, notices: readonly T[]) =>
  notices.filter(
    (notice) =>
      notice.page === page && !begun.some(({ operation }) => operation === notice.operation),
  )
