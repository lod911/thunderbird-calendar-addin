// Linus-Kalender beschreibt seine Einstellungen für das Einstellungs-Gespräch: dieselben Abschnitte
// und Zeilen wie im eigenen Dialog «Einstellungen», als Felder, die ein anderes Linus-Add-in
// zeichnen kann. Das Gegenstück prüft einen Wert, der von dort zurückkommt.
import { writableCalendars } from '../calendar/choice'
import type { Calendar } from '../calendar/types'
import { KEPT_COLOR } from '../color/ink'
import { tableDateChoices } from '../find-time/table'
import type { Translate } from '../format/format'
import { EXCERPT_LEVEL_LABELS, EXCERPT_LEVELS, isServerCalendar } from '../mail/excerpt'
import { hasFailed, type TakeoverState } from '../takeover/state'
import { HEX_COLOR, type SettingField, type SettingSection } from './conversation'
import {
  areaChoices,
  type Choice,
  durationChoices,
  findFromChoices,
  findOutputChoices,
  findStartOnlyChoices,
  findToChoices,
  findViewChoices,
  oldTasksChoices,
  reminderSettingChoices,
  startChoices,
  startViewChoices,
  toastChoices,
  todayOpacityChoices,
  todayPlaceChoices,
} from './options'
import type { Settings } from './settings'

export interface DescribeContext {
  t: Translate
  /** Der heutige Tag dient den Datumsformaten als Beispiel */
  nowMs: number
  /** Je beschreibbarem Kalender auf einem Server gibt es eine Auswahl für den Auszug */
  calendars: Calendar[]
  /** Ob die Übernahme von Thunderbirds Kalender gilt; `null`: noch nicht entschieden */
  takeover: TakeoverState | null
  /**
   * Die Farbe, in der der heutige Tag ohne eigene Wahl erscheint. Nur die Seite kennt sie (hell und
   * dunkel verschieden); das Hintergrundskript lässt sie weg.
   */
  todayColorDefault?: string
}

/** Ein Feld und wie ein Wert dafür in die Einstellungen kommt; `null`: Der Wert gilt nicht */
interface Entry {
  field: SettingField
  apply(value: unknown): Settings | null
}

type Flag = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings]

/** «Keine» bei der Erinnerung: Im Gespräch reist jeder Wert einer Auswahl als Text */
const NONE = 'none'
const asText = (value: unknown): string => (value === null ? NONE : String(value))

/** Der Schlüssel für den Auszug eines Kalenders */
const EXCERPT_PREFIX = 'excerpt:'
const ASK = 'ask'

function describe(
  settings: Settings,
  { t, nowMs, calendars, takeover, todayColorDefault }: DescribeContext,
): { id: string; title: string; entries: Entry[] }[] {
  const pick = <K extends keyof Settings>(
    key: K,
    label: string,
    choices: Choice<Settings[K]>[],
    tip?: string,
  ): Entry => ({
    field: {
      key,
      kind: 'select',
      label,
      ...(tip && { tip }),
      value: asText(settings[key]),
      options: choices.map((choice) => ({ value: asText(choice.value), label: choice.label })),
    },
    apply: (value) => {
      const chosen = choices.find((choice) => asText(choice.value) === value)
      return chosen ? { ...settings, [key]: chosen.value } : null
    },
  })
  const check = (key: Flag, label: string, hint?: string): Entry => ({
    field: { key, kind: 'check', label, ...(hint && { hint }), value: settings[key] },
    apply: (value) => (typeof value === 'boolean' ? { ...settings, [key]: value } : null),
  })
  // Ist die Übernahme an Thunderbird gescheitert, ist das Alte ohnehin sichtbar: angehakt, gesperrt
  const isLocked = !settings.showOld && hasFailed(takeover)
  const showOld: Entry = {
    field: {
      key: 'showOld',
      kind: 'check',
      label: t('settingsShowOld'),
      hint: isLocked
        ? `${t('settingsShowOldHint')} ${t('settingsShowOldLocked')}`
        : t('settingsShowOldHint'),
      value: settings.showOld || isLocked,
      ...(isLocked && { disabled: true }),
    },
    apply: (value) =>
      !isLocked && typeof value === 'boolean' ? { ...settings, showOld: value } : null,
  }
  const color = (
    key: 'todayColor' | 'keptToastColor',
    label: string,
    fallback?: string,
  ): Entry => ({
    field: {
      key,
      kind: 'color',
      label,
      value: settings[key] ?? '',
      ...(fallback && { fallback }),
    },
    apply: (value) => {
      if (value === '') return { ...settings, [key]: null }
      return typeof value === 'string' && HEX_COLOR.test(value)
        ? { ...settings, [key]: value.toLowerCase() }
        : null
    },
  })
  const excerpt = (calendar: Calendar): Entry => {
    const { [calendar.id]: level, ...others } = settings.excerptLevels
    return {
      field: {
        key: `${EXCERPT_PREFIX}${calendar.id}`,
        kind: 'select',
        label: `${t('mailExcerptTitle')}: ${calendar.name}`,
        value: level ?? ASK,
        options: [
          { value: ASK, label: t('excerptLevelAsk') },
          ...EXCERPT_LEVELS.map((value) => ({ value, label: t(EXCERPT_LEVEL_LABELS[value]) })),
        ],
      },
      apply: (value) => {
        if (value === ASK) return { ...settings, excerptLevels: others }
        const chosen = EXCERPT_LEVELS.find((candidate) => candidate === value)
        return chosen ? { ...settings, excerptLevels: { ...others, [calendar.id]: chosen } } : null
      },
    }
  }
  const places = todayPlaceChoices(t)
  // Kurze Beschriftung; was jede Wahl zeigt, steht im Tooltip
  const placesTip = [
    t('settingsTodayPlaceTip'),
    ...places.map(({ label, about }) => `${label}: ${about}`),
  ].join('\n')
  const findDay = (key: string) => `${t('areaFindTime')}: ${t(key)}`
  return [
    {
      id: 'general',
      title: t('settingsTabGeneral'),
      entries: [
        pick('startArea', t('settingsStartArea'), areaChoices(t)),
        pick('startView', t('settingsStartView'), startViewChoices(t)),
        pick('toastSeconds', t('settingsToast'), toastChoices(t)),
        color('keptToastColor', t('settingsKeptToastColor'), KEPT_COLOR),
        pick('oldTasksTab', t('settingsOldTasks'), oldTasksChoices(t)),
        showOld,
      ],
    },
    {
      id: 'views',
      title: t('settingsTabViews'),
      entries: [
        pick('weekShows', t('settingsWeekShows'), places, placesTip),
        pick('dayColumnsShows', t('settingsDayColumnsShows'), places, placesTip),
        color('todayColor', t('settingsTodayColor'), todayColorDefault),
        pick('todayOpacity', t('settingsTodayOpacity'), todayOpacityChoices(t)),
        check('completedShown', t('settingsCompleted')),
        check('tasksInViews', t('settingsTasksInViews'), t('settingsTasksInViewsHint')),
        check('dayMonthName', t('settingsDayMonthName'), t('settingsDayMonthNameHint')),
        check('miniWeekNumbers', t('settingsMiniWeekNumbers')),
      ],
    },
    {
      id: 'newItems',
      title: t('settingsTabNewItems'),
      entries: [
        pick('defaultReminder', t('settingsReminder'), reminderSettingChoices(t)),
        pick('newEventStart', t('settingsEventStart'), startChoices(t)),
        pick('newTaskStart', t('settingsTaskStart'), startChoices(t)),
        check('placesOnline', t('settingsPlacesOnline'), t('settingsPlacesOnlineHint')),
      ],
    },
    {
      id: 'findTime',
      title: t('areaFindTime'),
      entries: [
        pick('findTimeDuration', t('settingsFindDuration'), durationChoices()),
        // Im eigenen Dialog eine Zeile «von … bis …»; hier zwei Felder, jedes mit eigenem Namen
        pick('findTimeFrom', findDay('settingsFindDayStarts'), findFromChoices()),
        pick('findTimeTo', findDay('settingsFindDayEnds'), findToChoices()),
        pick('findTimeDateFormat', t('settingsFindDateFormat'), tableDateChoices(nowMs)),
        pick('findTimeView', t('settingsFindView'), findViewChoices(t)),
        pick(
          'findTimeStartOnly',
          t('settingsFindStartOnly'),
          findStartOnlyChoices(t),
          t('settingsFindStartOnlyTip'),
        ),
        pick(
          'findTimeOutput',
          t('settingsFindOutput'),
          findOutputChoices(t),
          t('settingsFindOutputTip'),
        ),
      ],
    },
    {
      id: 'mail',
      title: t('settingsTabMail'),
      entries: writableCalendars(calendars).filter(isServerCalendar).map(excerpt),
    },
  ]
}

/** Die Einstellungen als Abschnitte mit Feldern; ein Abschnitt ohne Felder fehlt */
export function describeSettings(settings: Settings, context: DescribeContext): SettingSection[] {
  return describe(settings, context)
    .filter(({ entries }) => entries.length > 0)
    .map(({ id, title, entries }) => ({ id, title, fields: entries.map(({ field }) => field) }))
}

/**
 * Die Einstellungen mit einem geänderten Feld. `null`: Das Feld steht gerade nicht zur Wahl, es
 * ist gesperrt, oder der Wert ist keiner, den es annimmt. Dann ändert sich nichts.
 */
export function withSetting(
  settings: Settings,
  context: DescribeContext,
  key: unknown,
  value: unknown,
): Settings | null {
  const entry = describe(settings, context)
    .flatMap(({ entries }) => entries)
    .find((candidate) => candidate.field.key === key)
  return entry ? entry.apply(value) : null
}
