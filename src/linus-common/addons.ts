// Die Linus-Add-ins. Nur sie fragen einander nach Einstellungen und Befehlen, und nur ihnen wird
// geantwortet. Ein neues Add-in wird hier eingetragen; danach kennen es alle.

export const LINUS_MAIL_ID = 'mail-addin@lod911'
export const LINUS_CALENDAR_ID = 'calendar-addin@lod911'
export const LINUS_VIEWER_ID = 'mail-viewer-addin@lod911'
export const LINUS_SEARCH_ID = 'search-addin@lod911'

export interface LinusAddon {
  id: string
  /** Gilt, solange das Add-in sich nicht selbst nennt */
  name: string
  /** Trennt im Dialog die Abschnitte und Felder der Add-ins voneinander */
  slug: string
}

/** In dieser Reihenfolge stehen die Gruppen im Dialog «Einstellungen» */
export const LINUS_ADDONS: readonly LinusAddon[] = [
  { id: LINUS_MAIL_ID, name: 'Linus-Editor', slug: 'editor' },
  { id: LINUS_CALENDAR_ID, name: 'Linus-Kalender', slug: 'calendar' },
  { id: LINUS_VIEWER_ID, name: 'Linus-Mail-Viewer', slug: 'viewer' },
  { id: LINUS_SEARCH_ID, name: 'Linus-Suche', slug: 'search' },
]

export const addonOf = (addonId: unknown): LinusAddon | undefined =>
  LINUS_ADDONS.find(({ id }) => id === addonId)

/** Die anderen Linus-Add-ins aus der Sicht von `ownId` */
export const siblingsOf = (ownId: string): readonly LinusAddon[] =>
  LINUS_ADDONS.filter(({ id }) => id !== ownId)
