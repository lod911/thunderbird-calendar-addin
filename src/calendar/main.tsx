import { render } from 'preact'
import { DEFAULT_SETTINGS } from '../core/settings/settings'
import { loadSettings } from '../platform/storage'
import { CalendarApp } from './CalendarApp'
import './calendar.css'

// Ohne lesbare Einstellungen soll der Tab trotzdem erscheinen
const settings = await loadSettings().catch(() => DEFAULT_SETTINGS)
const root = document.getElementById('app')
if (root) render(<CalendarApp startArea={settings.startArea} />, root)
