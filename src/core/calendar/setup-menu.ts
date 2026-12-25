// Das Menü «Kalender einrichten …» (V177): Es führt in Thunderbirds eigene Fenster.
import type { Translate } from '../format/format'
import type { Calendar } from './types'

export type SetupCommand =
  | { id: 'new' }
  // Thunderbirds eigener Abgleich für alle Kalender, die auf einem Server liegen (V193)
  | { id: 'refresh' }
  | { id: 'properties'; calendarId: string }
  | { id: 'remove'; calendarId: string }

export interface SetupEntry {
  command: SetupCommand
  label: string
  icon: 'plus' | 'repeat' | 'gear' | 'x'
}

export interface SetupMenu {
  title: string
  groups: { label?: string; entries: SetupEntry[] }[]
}

/**
 * @param calendars Alle Kalender von Thunderbird, auch die abgeschalteten: Nur in den
 *   Eigenschaften lassen sie sich wieder einschalten
 */
export function setupMenu(calendars: Calendar[], t: Translate): SetupMenu {
  // Den letzten Kalender entfernt Thunderbird nie
  const canRemove = calendars.length > 1
  return {
    title: t('setupTitle'),
    groups: [
      {
        entries: [
          { command: { id: 'new' }, label: t('setupNew'), icon: 'plus' },
          { command: { id: 'refresh' }, label: t('setupRefresh'), icon: 'repeat' },
        ],
      },
      ...calendars.map(({ id, name }) => ({
        label: name,
        entries: [
          {
            command: { id: 'properties', calendarId: id },
            label: t('setupProperties'),
            icon: 'gear',
          } as const,
          ...(canRemove
            ? [
                {
                  command: { id: 'remove', calendarId: id },
                  label: t('setupRemove'),
                  icon: 'x',
                } as const,
              ]
            : []),
        ],
      })),
    ],
  }
}
