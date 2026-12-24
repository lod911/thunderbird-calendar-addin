import { getMessage } from '../platform/i18n'
import { ensureCalendarSpace, type SpacesApi } from './calendar-space'

// Die Typen des Pakets kennen `spaces` noch nicht
const { spaces } = messenger as unknown as { spaces: SpacesApi }

let calendarSpace: Promise<number> | undefined
const ensureSpace = () => {
  calendarSpace ??= ensureCalendarSpace(spaces, getMessage('extensionName'))
  return calendarSpace
}

// Die Zuhörer wecken das Hintergrundskript nach Installation und Start von Thunderbird
messenger.runtime.onInstalled.addListener(ensureSpace)
messenger.runtime.onStartup.addListener(ensureSpace)
await ensureSpace()
