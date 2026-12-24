import { render } from 'preact'
import { DEFAULT_SETTINGS, type Settings } from '../core/settings/settings'
import { CalendarStore } from '../core/store/calendar-store'
import * as calendarData from '../platform/calendar-data'
import {
  loadSettings,
  loadStartSnapshot,
  saveSettings,
  saveStartSnapshot,
} from '../platform/storage'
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
  const draw = () =>
    render(
      <CalendarApp
        store={store}
        settings={settings}
        onSettingsChange={(next: Settings) => {
          settings = next
          draw()
          saveSettings(next).catch((error: unknown) => {
            console.error('[Linus-Kalender] Einstellungen nicht gespeichert', error)
          })
        }}
      />,
      root,
    )
  draw()
  store.start().catch((error: unknown) => {
    console.error('[Linus-Kalender] Kalender nicht lesbar', error)
  })
}
