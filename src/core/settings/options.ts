// Was die Auswahllisten der Einstellungen anbieten (V37): Werte und Beschriftung.
import { formatDuration, formatMinutes, type Translate } from '../format/format'
import { reminderLabel } from '../panel/options'
import {
  AREAS,
  type Area,
  type DefaultStart,
  FIND_TIME_DURATIONS,
  type OldTasksTarget,
  REMINDER_MINUTES,
  type StartView,
  TOAST_SECONDS,
  TODAY_OPACITIES,
  type TodayPlace,
  VIEWS,
  type View,
} from './settings'

export interface Choice<T> {
  value: T
  label: string
}

const HOUR = 60
const hours = (first: number, last: number): Choice<number>[] =>
  Array.from({ length: last - first + 1 }, (_, index) => {
    const value = (first + index) * HOUR
    return { value, label: formatMinutes(value) }
  })

/** «Neuer Termin beginnt», «Neue Aufgabe beginnt»: ganztägig oder zur vollen Stunde */
export const startChoices = (t: Translate): Choice<DefaultStart>[] => [
  { value: 'allDay', label: t('panelAllDay') },
  ...hours(6, 20),
]

/** «Erinnerung: Standard-Vorlauf» */
export const reminderSettingChoices = (t: Translate): Choice<number | null>[] => [
  { value: null, label: t('reminderNone') },
  ...REMINDER_MINUTES.map((value) => ({ value, label: reminderLabel(value, t) })),
]

/** «Zeit finden: Standard-Dauer» */
export const durationChoices = (): Choice<number>[] =>
  FIND_TIME_DURATIONS.map((value) => ({ value, label: formatDuration(value) }))

/** «Zeit finden: Tag von … bis …» */
export const findFromChoices = (): Choice<number>[] => hours(5, 12)
export const findToChoices = (): Choice<number>[] => hours(13, 23)

const AREA_LABELS: Record<Area, string> = {
  plan: 'areaPlan',
  findTime: 'areaFindTime',
  today: 'areaToday',
}
const VIEW_LABELS: Record<View, string> = {
  dayColumns: 'viewDayColumns',
  week: 'viewWeek',
  month: 'viewMonth',
}

export const areaChoices = (t: Translate): Choice<Area>[] =>
  AREAS.map((value) => ({ value, label: t(AREA_LABELS[value]) }))

export const viewChoices = (t: Translate): Choice<View>[] =>
  VIEWS.map((value) => ({ value, label: t(VIEW_LABELS[value]) }))

/** «Startansicht»: eine der Ansichten, oder die zuletzt geöffnete */
export const startViewChoices = (t: Translate): Choice<StartView>[] => [
  ...viewChoices(t),
  { value: 'last', label: t('settingsStartViewLast') },
]

/** «Woche zeigt», «Tagesspalten zeigen»: die Vorgabe zuerst; `about` erklärt die Wahl im Tooltip */
export const todayPlaceChoices = (t: Translate): (Choice<TodayPlace> & { about: string })[] => [
  { value: 'center', label: t('settingsTodayCenter'), about: t('settingsTodayCenterAbout') },
  { value: 'left', label: t('settingsTodayLeft'), about: t('settingsTodayLeftAbout') },
  { value: 'monday', label: t('settingsTodayMonday'), about: t('settingsTodayMondayAbout') },
]

/** «Thunderbirds alter Aufgaben-Tab führt zu» */
export const oldTasksChoices = (t: Translate): Choice<OldTasksTarget>[] => [
  { value: 'plan', label: t('settingsOldTasksPlan') },
  { value: 'tasks', label: t('tasksName') },
]

/** «Meldung mit Rückgängig: Anzeigedauer» */
export const toastChoices = (t: Translate): Choice<number>[] =>
  TOAST_SECONDS.map((value) => ({ value, label: t('settingsSeconds', value) }))

/** «Heutiger Tag: Deckkraft der eigenen Farbe» */
export const todayOpacityChoices = (t: Translate): Choice<number>[] =>
  TODAY_OPACITIES.map((value) => ({ value, label: t('settingsPercent', value) }))
