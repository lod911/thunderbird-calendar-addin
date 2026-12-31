// Die Belegung der obersten Symbolleiste, die der User in den Linus-Laschen gespeichert hat.
import type { CalendarClient } from './calendar-client'

export const CALENDAR = 'calendar-addin_lod911-spacesButton-linus_kalender'
export const TASKS = 'calendar-addin_lod911-spacesButton-linus_aufgaben'
export const SAVED = {
  [CALENDAR]: ['address-book', 'spacer', 'add-ons-and-themes'],
  [TASKS]: ['add-ons-and-themes', 'spacer', 'address-book'],
}

/** Speichert die Belegung der Leiste, wie es Thunderbirds «Symbolleiste anpassen» tut */
export const saveToolbar = (client: CalendarClient, state: Record<string, string[]>) =>
  client.chrome<null>(
    `Services.xulStore.setValue('chrome://messenger/content/messenger.xhtml', 'unifiedToolbar',
       'state', JSON.stringify(arguments[0]));
     Services.obs.notifyObservers(null, 'unified-toolbar-state-change');
     return null;`,
    [state],
  )
