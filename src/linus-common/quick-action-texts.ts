import type { QuickActionProblem } from './quick-actions'

export interface QuickActionsTexts {
  /** So heisst der Eintrag in der Seitenleiste */
  section: string
  intro: string
  /** Wie der Knopf in die Leiste kommt */
  howTo: string
  loading: string
  loadFailed: string
  noAccounts: string
  empty: string
  /** Überschrift über Quick Actions, deren Konto es nicht mehr gibt */
  lostAccount: string
  lostAccountHint: string
  add: string
  /** `$1`: der Name des Kontos */
  addTo: string
  edit: string
  /** `$1`: der Name der Quick Action, auch in den folgenden */
  editOf: string
  copy: string
  copyOf: string
  chooseFolder: string
  chooseFolderFor: string
  remove: string
  removeOf: string
  removed: string
  undo: string
  /** Ein gleicher Name ist inzwischen vergeben */
  undoTaken: string
  /** `$1`: der Name des Ordners */
  folderGone: string
  /** `$1`: der Name des Kontos */
  dialogAdd: string
  dialogEdit: string
  dialogCopy: string
  account: string
  name: string
  color: string
  /** `$1`: der Name des Kontos */
  folder: string
  folderSearch: string
  folderSearchShort: string
  folderNone: string
  noFolders: string
  /** Noch kein Zielordner gewählt */
  folderUnset: string
  /** Beim Kopieren; `$1`: der Ordner samt den Ordnern darüber, `$2`: das gewählte Konto */
  folderNotThere: string
  /** `$1`: der Name, `$2`: das andere Konto */
  namesake: string
  save: string
  /** Steht auf dem Knopf, bis Linus-Mail geantwortet hat */
  saving: string
  cancel: string
  failed: string
  /** Linus-Mail ist weg oder startet gerade neu */
  noAnswer: string
  /** Im Befehlsmenü: Ob Linus-Mail verschoben hat, ist offen */
  noRunAnswer: string
  /** Im Befehlsmenü rechts in der Zeile: Seit dem Öffnen hat die Markierung gewechselt */
  otherMailsShort: string
  /** Der ganze Grund dazu; `$1`: der Name */
  otherMails: string
  accountGone: string
  /** `$1`: der Name, `$2`: das Konto */
  problems: Record<QuickActionProblem, string>
}

export const GERMAN_QUICK_ACTIONS_TEXTS: QuickActionsTexts = {
  section: 'Quick Actions',
  intro:
    'Ein Klick markiert die gewählten Mails als gelesen und verschiebt sie in einen festen Ordner desselben Kontos.',
  howTo:
    'Knopf in die Leiste nehmen: Rechtsklick auf die oberste Symbolleiste, «Anpassen…», dann aus «Für alle Bereiche verfügbar» nach oben ziehen.',
  loading: 'Wird geladen …',
  loadFailed: 'Das liess sich nicht laden. Öffne die Einstellungen nochmals.',
  noAccounts: 'Es ist noch kein Mailkonto eingerichtet.',
  empty: 'Noch keine Quick Action',
  lostAccount: 'Gelöschtes Konto',
  lostAccountHint: 'Das Konto gibt es nicht mehr, der Knopf ist gesperrt',
  add: 'Hinzufügen',
  addTo: 'Quick Action hinzufügen: $1',
  edit: 'Bearbeiten',
  editOf: 'Bearbeiten: $1',
  copy: 'Kopieren',
  copyOf: 'Kopieren: $1',
  chooseFolder: 'Ordner wählen …',
  chooseFolderFor: 'Ordner wählen … für $1',
  remove: 'Löschen',
  removeOf: 'Löschen: $1',
  removed: '«$1» gelöscht, auch aus der Symbolleiste.',
  undo: 'Rückgängig',
  undoTaken:
    '«$1» gibt es in diesem Konto inzwischen wieder. Benenne die neue um, dann geht «Rückgängig».',
  folderGone: 'Zielordner «$1» fehlt, der Knopf ist gesperrt',
  dialogAdd: 'Neue Quick Action für $1',
  dialogEdit: 'Quick Action bearbeiten',
  dialogCopy: 'Quick Action kopieren',
  account: 'Konto',
  name: 'Name',
  color: 'Farbe',
  folder: 'Zielordner in $1',
  folderSearch: 'Ordner suchen',
  folderSearchShort: 'Ordner suchen …',
  folderNone: 'Kein Ordner gefunden.',
  noFolders: 'Dieses Konto hat noch keinen Ordner.',
  folderUnset: 'Zielordner wählen.',
  folderNotThere: 'Den Ordner «$1» gibt es in $2 nicht. Zielordner wählen.',
  namesake: '«$1» gibt es auch in $2. Die Knöpfe heissen dann gleich.',
  save: 'Speichern',
  saving: 'Speichert …',
  cancel: 'Abbrechen',
  failed: 'Das hat nicht geklappt. Versuche es nochmals.',
  noAnswer: 'Linus-Mail antwortet gerade nicht. Versuche es nochmals.',
  noRunAnswer: 'Linus-Mail antwortet nicht. Sieh nach, ob die Mails verschoben wurden.',
  otherMailsShort: 'Andere Mails markiert',
  otherMails: '«$1» geht nicht: Inzwischen ist etwas anderes markiert.',
  accountGone: 'Dieses Konto gibt es nicht mehr.',
  problems: {
    nameMissing: 'Name fehlt.',
    nameTooLong: 'Der Name darf höchstens 30 Zeichen lang sein.',
    nameTaken: '«$1» gibt es in $2 schon.',
    folderMissing: 'Zielordner fehlt. Neuen Ordner wählen.',
    folderReadOnly: 'In diesen Ordner lassen sich keine Mails legen. Anderen Ordner wählen.',
    gone: 'Diese Quick Action wurde inzwischen gelöscht.',
  },
}

/** Setzt `$1` und `$2` ein; was der Wert selbst an `$` enthält, bleibt stehen */
export const fillText = (text: string, ...values: string[]): string =>
  text.replace(/\$([12])/g, (mark, number) => values[Number(number) - 1] ?? mark)
