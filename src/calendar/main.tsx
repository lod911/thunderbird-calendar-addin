import { render } from 'preact'
import { DEFAULT_SETTINGS } from '../core/settings/settings'
import { getItems, getTasks, listCalendars } from '../platform/calendar-data'
import { loadSettings } from '../platform/storage'
import { CalendarApp } from './CalendarApp'
import './calendar.css'

// Ohne lesbare Einstellungen soll der Tab trotzdem erscheinen
const settings = await loadSettings().catch(() => DEFAULT_SETTINGS)
const root = document.getElementById('app')
if (root) {
  const source = { listCalendars, getItems, getTasks }
  render(<CalendarApp startArea={settings.startArea} source={source} />, root)
}
