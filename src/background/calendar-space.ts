/** Name des Knopfs in der Bereichsleiste; Thunderbird erlaubt nur Buchstaben, Ziffern und «_» */
export const CALENDAR_SPACE = 'linus_kalender'
export const CALENDAR_PAGE = 'calendar/calendar.html'

/** Der Teil von `messenger.spaces`, den das Add-in braucht */
export interface SpacesApi {
  query(info: { name?: string; isSelfOwned?: boolean }): Promise<{ id: number }[]>
  create(
    name: string,
    defaultUrl: string,
    button: { title: string; defaultIcons: string },
  ): Promise<{ id: number }>
}

/**
 * Sorgt für den Knopf, der den Kalender-Tab öffnet. Thunderbird zeigt je Fenster einen Tab und
 * holt ihn bei einem weiteren Klick nach vorn.
 */
export async function ensureCalendarSpace(spaces: SpacesApi, title: string): Promise<number> {
  const [existing] = await spaces.query({ name: CALENDAR_SPACE, isSelfOwned: true })
  if (existing) return existing.id
  const space = await spaces.create(CALENDAR_SPACE, CALENDAR_PAGE, {
    title,
    defaultIcons: 'assets/icon.svg',
  })
  return space.id
}
