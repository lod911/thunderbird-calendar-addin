// Quick Actions: Knöpfe in Thunderbirds oberster Leiste, die Mails in einen festen Ordner legen.
// Sie gehören Linus-Mail. Der Dialog «Einstellungen» zeichnet sie und kennt Konten, Ordner und
// Speicher nur über `QuickActionsAccess`. Alles darin ist reiner Text und reist unverändert als
// Nachricht zwischen den Add-ins.
import { fold } from './fuzzy'

export interface QuickAction {
  /** An ihr hängt der Knopf in der Leiste */
  id: string
  name: string
  /** `#rrggbb` */
  color: string
  accountId: string
  /** Pfad in der Schreibweise des Servers; der User sieht immer nur Namen */
  folderPath: string
}

export interface ListedQuickAction extends QuickAction {
  /** So heisst der Zielordner, auch wenn es ihn nicht mehr gibt */
  folderName: string
}

export interface QuickActionFolder {
  path: string
  name: string
  folders?: QuickActionFolder[]
}

export interface QuickActionAccount {
  id: string
  name: string
  /** «Lokale Ordner» hat keine */
  address?: string
  /** Die Ordner, in die Mails gelegt werden können, wie Thunderbird sie ordnet */
  folders: QuickActionFolder[]
}

export interface QuickActionsState {
  accounts: QuickActionAccount[]
  /** Auch solche, deren Konto oder Zielordner es nicht mehr gibt */
  actions: ListedQuickAction[]
}

export type QuickActionChange =
  | { kind: 'add'; draft: Omit<QuickAction, 'id'> }
  /** Nur was der User geändert hat: Der Zielordner kann inzwischen umbenannt worden sein */
  | {
      kind: 'edit'
      id: string
      changes: {
        name?: string
        color?: string
        target?: Pick<QuickAction, 'accountId' | 'folderPath'>
      }
    }
  | { kind: 'remove'; id: string }
  /** Macht `remove` rückgängig: dieselbe Kennung, derselbe Platz in der Liste */
  | { kind: 'restore'; action: QuickAction; at: number }

export type QuickActionProblem =
  | 'nameMissing'
  | 'nameTooLong'
  | 'nameTaken'
  | 'folderMissing'
  | 'folderReadOnly'
  /** Die Quick Action wurde inzwischen anderswo gelöscht */
  | 'gone'

export interface QuickActionsAnswer {
  /** Der Stand danach, auch wenn nichts geändert wurde */
  state: QuickActionsState
  /** Warum nichts geändert wurde */
  problem?: QuickActionProblem
  /** Kennung der angelegten oder geänderten Quick Action */
  id?: string
}

/** Der Weg zu Linus-Mail; `null`: Es antwortet nicht */
export interface QuickActionsAccess {
  load(): Promise<QuickActionsState | null>
  change(change: QuickActionChange): Promise<QuickActionsAnswer | null>
  /**
   * Meldet, dass sich Quick Actions, Konten oder Ordner geändert haben; liefert das Abmelden. Ohne
   * Angabe lädt der Abschnitt neu, sobald der User ins Fenster oder in den Tab zurückkehrt.
   */
  onChanged?(listener: () => void): () => void
}

export const QUICK_ACTION_NAME_LENGTH = 30

/**
 * So wird ein Name gespeichert: Eingefügter Text kann Tabulatoren und Umbrüche enthalten, und
 * mehrere Leerschläge sähe man im Knopf nicht. Jeder Vergleich von Namen geht darüber.
 */
export const cleanQuickActionName = (name: string): string =>
  name.replace(/[\s\p{Cc}]+/gu, ' ').trim()

const nameKey = (name: string): string =>
  cleanQuickActionName(name).normalize('NFC').toLocaleLowerCase('de')

/** Was am Namen nicht stimmt; geprüft im Dialog und nochmals beim Speichern */
export function quickActionNameProblem(
  { id, name, accountId }: { id?: string | undefined; name: string; accountId: string },
  actions: readonly Pick<QuickAction, 'id' | 'name' | 'accountId'>[],
): Extract<QuickActionProblem, 'nameMissing' | 'nameTooLong' | 'nameTaken'> | null {
  const cleaned = cleanQuickActionName(name)
  if (cleaned === '') return 'nameMissing'
  if ([...cleaned].length > QUICK_ACTION_NAME_LENGTH) return 'nameTooLong'
  const isTaken = actions.some(
    (other) =>
      other.id !== id && other.accountId === accountId && nameKey(other.name) === nameKey(name),
  )
  return isTaken ? 'nameTaken' : null
}

/** Gleicher Name in einem anderen Konto: erlaubt, aber die Knöpfe heissen dann gleich */
export const namesake = <T extends Pick<QuickAction, 'name' | 'accountId'>>(
  { name, accountId }: Pick<QuickAction, 'name' | 'accountId'>,
  actions: readonly T[],
): T | undefined =>
  actions.find((other) => other.accountId !== accountId && nameKey(other.name) === nameKey(name))

const SUGGESTED_COLORS = [
  '#1f6feb',
  '#1a7f37',
  '#cf222e',
  '#bc4c00',
  '#8250df',
  '#1b7c83',
  '#bf3989',
  '#856000',
  '#57606a',
] as const

/** Vorschlag für eine neue Quick Action; wählbar ist jede Farbe */
export function suggestedColor(
  accountId: string,
  actions: readonly Pick<QuickAction, 'color' | 'accountId'>[],
): string {
  const used = new Set(
    actions
      .filter((action) => action.accountId === accountId)
      .map(({ color }) => color.toLowerCase()),
  )
  return SUGGESTED_COLORS.find((color) => !used.has(color)) ?? SUGGESTED_COLORS[0]
}

export interface FolderPlace {
  /** Die Namen vom obersten Ordner bis zu diesem */
  names: string[]
  /** Die Pfade der Ordner darüber */
  parents: string[]
}

/** Zu jedem Pfad, wo der Ordner im Baum steht */
export function folderPlaces(folders: readonly QuickActionFolder[]): Map<string, FolderPlace> {
  const places = new Map<string, FolderPlace>()
  const visit = (list: readonly QuickActionFolder[], names: string[], parents: string[]) => {
    for (const folder of list) {
      const place = { names: [...names, folder.name], parents }
      places.set(folder.path, place)
      visit(folder.folders ?? [], place.names, [...parents, folder.path])
    }
  }
  visit(folders, [], [])
  return places
}

/** Wohin eine Kopie am ehesten soll: ins nächste andere Konto; gibt es keines, ins selbe */
export function nextAccountId(
  accountId: string,
  accounts: readonly Pick<QuickActionAccount, 'id'>[],
): string {
  const index = accounts.findIndex(({ id }) => id === accountId)
  return accounts[(index + 1) % accounts.length]?.id ?? accountId
}

/**
 * Der Pfad des Ordners im Konto `targetId`, der dem Zielordner entspricht. Zuerst zählt der Pfad,
 * dann die Namen bis zum Ordner: Umlaute und den Posteingang schreibt nicht jedes Konto gleich.
 */
export function sameFolderIn(
  targetId: string,
  { accountId, folderPath }: Pick<QuickAction, 'accountId' | 'folderPath'>,
  accounts: readonly QuickActionAccount[],
): string | undefined {
  const placesIn = (wanted: string) =>
    folderPlaces(accounts.find(({ id }) => id === wanted)?.folders ?? [])
  const places = placesIn(targetId)
  if (places.has(folderPath)) return folderPath
  const names = placesIn(accountId).get(folderPath)?.names
  if (!names) return undefined
  const isSame = (place: FolderPlace) =>
    place.names.length === names.length && place.names.every((name, at) => name === names[at])
  return [...places].find(([, place]) => isSame(place))?.[0]
}

export interface FolderRow {
  path: string
  name: string
  /** Ab 1 */
  level: number
  /** Platz und Anzahl unter den gezeigten Geschwistern */
  position: number
  size: number
  /** `null`: Darunter ist nichts zu zeigen */
  isOpen: boolean | null
}

/** Die sichtbaren Zeilen des Baums; mit einem Suchwort die Treffer samt den Ordnern darüber */
export function folderRows(
  folders: readonly QuickActionFolder[],
  open: ReadonlySet<string>,
  query: string,
): FolderRow[] {
  const wanted = fold(query.trim())
  const hits = new Set<QuickActionFolder>()
  const findHits = (list: readonly QuickActionFolder[]): boolean => {
    let hasHit = false
    for (const folder of list) {
      const isBelow = findHits(folder.folders ?? [])
      if (!isBelow && !fold(folder.name).includes(wanted)) continue
      hits.add(folder)
      hasHit = true
    }
    return hasHit
  }
  if (wanted !== '') findHits(folders)
  const shownOf = (list: readonly QuickActionFolder[] = []) =>
    wanted === '' ? list : list.filter((folder) => hits.has(folder))

  const rows: FolderRow[] = []
  const visit = (shown: readonly QuickActionFolder[], level: number) => {
    shown.forEach((folder, index) => {
      const below = shownOf(folder.folders)
      const isOpen = below.length === 0 ? null : wanted !== '' || open.has(folder.path)
      rows.push({
        path: folder.path,
        name: folder.name,
        level,
        position: index + 1,
        size: shown.length,
        isOpen,
      })
      if (isOpen) visit(below, level + 1)
    })
  }
  visit(shownOf(folders), 1)
  return rows
}
