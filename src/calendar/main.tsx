import { render } from 'preact'
import { inheritedHiddenIds } from '../core/calendar/choice'
import { DEFAULT_SETTINGS, type Settings } from '../core/settings/settings'
import { CalendarStore } from '../core/store/calendar-store'
import * as calendarData from '../platform/calendar-data'
import { loadPublishedChangelog } from '../platform/published-changelog'
import { getAddonVersion, openLink } from '../platform/runtime'
import {
  loadSettings,
  loadStartSnapshot,
  saveSettings,
  saveStartSnapshot,
} from '../platform/storage'
import type { AboutServices } from './app-context'
import { CalendarApp } from './CalendarApp'

const root = document.getElementById('app')
if (root) {
  const store = new CalendarStore(calendarData, { save: saveStartSnapshot })
  // Einstellungen und der Stand vom letzten Mal kommen aus `storage.local`, ohne auf Thunderbirds
  // Kalender zu warten; so steht der Tab sofort. Ohne lesbare Einstellungen gilt der Standard.
  const [stored, snapshot] = await Promise.all([
    loadSettings().catch(() => DEFAULT_SETTINGS),
    loadStartSnapshot().catch(() => null),
  ])
  store.restore(snapshot)
  let settings = stored
  const change = (next: Settings) => {
    settings = next
    draw()
    saveSettings(next).catch((error: unknown) => {
      console.error('[Linus-Kalender] Einstellungen nicht gespeichert', error)
    })
  }
  const about: AboutServices = {
    version: getAddonVersion(),
    openLink: (url) => {
      openLink(url).catch((error: unknown) => {
        console.error('[Linus-Kalender] Link nicht geöffnet', error)
      })
    },
    loadPublishedChangelog,
  }
  const draw = () =>
    render(
      <CalendarApp store={store} settings={settings} onSettingsChange={change} about={about} />,
      root,
    )
  draw()
  // Für die Tempo-Messung: ab hier steht der Tab, mit dem Stand vom letzten Mal
  performance.mark('linus-kalender-sichtbar')
  store
    .start()
    .then(() => {
      // Allererster Start: Was in Thunderbirds eigenem Kalender abgewählt ist, bleibt abgewählt
      if (settings.calendarsInherited) return
      change({
        ...settings,
        hiddenCalendarIds: inheritedHiddenIds(store.calendars, settings.hiddenCalendarIds),
        calendarsInherited: true,
      })
    })
    .catch((error: unknown) => {
      console.error('[Linus-Kalender] Kalender nicht lesbar', error)
    })
}
