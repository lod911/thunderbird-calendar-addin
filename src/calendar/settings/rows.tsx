// Die Zeilen der Einstellungen (V37), nach Abschnitt. Jede Änderung gilt sofort. Jede Zeile nennt,
// worunter die Suche sie findet: ihren Titel, ihren Abschnitt und was sie zur Wahl stellt.
import type { ComponentChildren, ComponentType } from 'preact'
import { writableCalendars } from '../../core/calendar/choice'
import { tableDateChoices } from '../../core/find-time/table'
import type { Translate } from '../../core/format/format'
import { EXCERPT_LEVELS, isServerCalendar } from '../../core/mail/excerpt'
import {
  areaChoices,
  type Choice,
  durationChoices,
  findFromChoices,
  findToChoices,
  oldTasksChoices,
  reminderSettingChoices,
  startChoices,
  startViewChoices,
  toastChoices,
  todayOpacityChoices,
} from '../../core/settings/options'
import type { Settings } from '../../core/settings/settings'
import { hasFailed } from '../../core/takeover/state'
import { t, useApp } from '../app-context'
import { excerptLevelLabel } from '../panel/MailParts'
import { Marked } from './Marked'

export type SectionId = 'general' | 'views' | 'newItems' | 'findTime' | 'mail'

export interface SettingsRow {
  id: string
  /** Ein eigener Abschnitt (`SectionId`) oder einer eines anderen Linus-Add-ins */
  section: string
  title: string
  /** Weitere Wörter, unter denen die Suche die Zeile findet */
  keywords: string[]
  View: ComponentType
}

interface PickProps<K extends keyof Settings> {
  name: K
  choices: Choice<Settings[K]>[]
  /** Nur nötig, wo keine Beschriftung das Feld umschliesst */
  label?: string
}

function Pick<K extends keyof Settings>({ name, choices, label }: PickProps<K>) {
  const { settings, updateSettings } = useApp()
  return (
    <select
      id={`setting-${name}`}
      data-k={name}
      aria-label={label}
      value={choices.findIndex((choice) => choice.value === settings[name])}
      onChange={(event) => {
        const chosen = choices[Number(event.currentTarget.value)]
        if (chosen) updateSettings({ [name]: chosen.value })
      }}
    >
      {choices.map((choice, index) => (
        <option key={choice.label} value={index}>
          {choice.label}
        </option>
      ))}
    </select>
  )
}

function Row({
  title,
  name,
  children,
}: {
  title: string
  name: string
  children: ComponentChildren
}) {
  return (
    <div class="row">
      <label class="rl" for={`setting-${name}`}>
        <Marked text={title} />
      </label>
      {children}
    </div>
  )
}

/** Eine Zeile mit einer Auswahlliste */
function pickRow<K extends keyof Settings>(
  section: SectionId,
  name: K,
  title: string,
  choices: () => Choice<Settings[K]>[],
): SettingsRow {
  return {
    id: name,
    section,
    title,
    keywords: choices().map((choice) => choice.label),
    View: () => (
      <Row title={title} name={name}>
        <Pick name={name} choices={choices()} />
      </Row>
    ),
  }
}

type Flag = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings]

/** Eine Zeile mit einem Haken */
function checkRow(section: SectionId, name: Flag, title: string, hint?: string): SettingsRow {
  return {
    id: name,
    section,
    title,
    keywords: hint ? [hint] : [],
    View: () => {
      const { settings, updateSettings } = useApp()
      return (
        <div class="row chkrow">
          <label class="chk">
            <input
              type="checkbox"
              data-k={name}
              checked={settings[name]}
              aria-describedby={hint ? `setting-${name}-hint` : undefined}
              onChange={(event) => updateSettings({ [name]: event.currentTarget.checked })}
            />
            <span class="rl">
              <Marked text={title} />
            </span>
          </label>
          {hint && (
            <p id={`setting-${name}-hint`} class="sub">
              <Marked text={hint} />
            </p>
          )}
        </div>
      )
    },
  }
}

/**
 * Die Farbe, die das Farbfeld zeigt, solange keine eigene gewählt ist: das Blau, in dem der
 * heutige Tag dann auch erscheint (hell und dunkel verschieden).
 */
function defaultTodayColor(): string {
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
  return /^#[0-9a-f]{6}$/i.test(accent) ? accent.toLowerCase() : '#1f6feb'
}

function TodayColorRow() {
  const { settings, updateSettings } = useApp()
  return (
    <Row title={t('settingsTodayColor')} name="todayColor">
      <span class="rc">
        <input
          id="setting-todayColor"
          type="color"
          data-k="todayColor"
          aria-label={t('settingsTodayColorPick')}
          value={settings.todayColor ?? defaultTodayColor()}
          onInput={(event) => updateSettings({ todayColor: event.currentTarget.value })}
        />
        <button
          type="button"
          class="btn"
          data-act="today-color-reset"
          disabled={settings.todayColor === null}
          onClick={() => updateSettings({ todayColor: null })}
        >
          {t('settingsTodayColorReset')}
        </button>
      </span>
    </Row>
  )
}

function FindDayRow() {
  return (
    <div class="row">
      <span class="rl">
        <Marked text={t('settingsFindDay')} />
      </span>
      <span class="rc">
        <Pick name="findTimeFrom" choices={findFromChoices()} label={t('settingsFindDayStarts')} />
        {t('settingsFindDayTo')}
        <Pick name="findTimeTo" choices={findToChoices()} label={t('settingsFindDayEnds')} />
      </span>
    </div>
  )
}

const ASK = 'ask'

/** Je beschreibbarem Kalender auf einem Server: was von einer Mail am Eintrag steht (V72, V137) */
function ExcerptRow() {
  const { store, settings, updateSettings } = useApp()
  const calendars = writableCalendars(store.calendars).filter(isServerCalendar)
  const choose = (calendarId: string, value: string) => {
    const { [calendarId]: _before, ...others } = settings.excerptLevels
    const level = EXCERPT_LEVELS.find((candidate) => candidate === value)
    updateSettings({ excerptLevels: level ? { ...others, [calendarId]: level } : others })
  }
  return (
    <div class="row" data-row="excerpt">
      <span class="rl">
        <Marked text={t('settingsExcerpt')} />
      </span>
      <span class="rc col">
        {calendars.length === 0 && <span class="muted">{t('settingsExcerptLocal')}</span>}
        {calendars.map((calendar) => (
          <label key={calendar.id} class="per">
            <span class="nm">{calendar.name}</span>
            <select
              data-excerpt={calendar.id}
              aria-label={`${t('mailExcerptTitle')}: ${calendar.name}`}
              value={settings.excerptLevels[calendar.id] ?? ASK}
              onChange={(event) => choose(calendar.id, event.currentTarget.value)}
            >
              <option value={ASK}>{t('excerptLevelAsk')}</option>
              {EXCERPT_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {excerptLevelLabel(level)}
                </option>
              ))}
            </select>
          </label>
        ))}
      </span>
    </div>
  )
}

/**
 * «Alles Alte wieder einblenden» (V182): der eine Schalter der Übernahme. Er wirkt sofort und
 * in beide Richtungen. Ist die Übernahme an Thunderbird gescheitert, ist das Alte ohnehin
 * sichtbar; dann ist er gesperrt und sagt, warum.
 */
function ShowOldRow() {
  const { settings, updateSettings, takeover } = useApp()
  const isLocked = !settings.showOld && hasFailed(takeover)
  return (
    <div class="row old" data-row="show-old">
      <label class="chk">
        <input
          type="checkbox"
          data-k="showOld"
          checked={settings.showOld || isLocked}
          disabled={isLocked}
          aria-describedby={isLocked ? 'show-old-locked' : 'show-old-hint'}
          onChange={(event) => updateSettings({ showOld: event.currentTarget.checked })}
        />
        <Marked text={t('settingsShowOld')} />
      </label>
      <p id="show-old-hint" class="sub">
        <Marked text={t('settingsShowOldHint')} />
      </p>
      {isLocked && (
        <p id="show-old-locked" class="lock" data-note="show-old-locked">
          {t('settingsShowOldLocked')}
        </p>
      )}
    </div>
  )
}

/** Alle Zeilen in der Reihenfolge, in der ihr Abschnitt sie zeigt */
export function settingsRows(translate: Translate, nowMs: number): SettingsRow[] {
  return [
    pickRow('general', 'startArea', translate('settingsStartArea'), () => areaChoices(translate)),
    pickRow('general', 'startView', translate('settingsStartView'), () =>
      startViewChoices(translate),
    ),
    pickRow('general', 'toastSeconds', translate('settingsToast'), () => toastChoices(translate)),
    pickRow('general', 'oldTasksTab', translate('settingsOldTasks'), () =>
      oldTasksChoices(translate),
    ),
    {
      id: 'showOld',
      section: 'general',
      title: translate('settingsShowOld'),
      keywords: [translate('settingsShowOldHint')],
      View: ShowOldRow,
    },
    {
      id: 'todayColor',
      section: 'views',
      title: translate('settingsTodayColor'),
      keywords: [],
      View: TodayColorRow,
    },
    pickRow('views', 'todayOpacity', translate('settingsTodayOpacity'), () =>
      todayOpacityChoices(translate),
    ),
    checkRow('views', 'completedShown', translate('settingsCompleted')),
    checkRow(
      'views',
      'tasksInViews',
      translate('settingsTasksInViews'),
      translate('settingsTasksInViewsHint'),
    ),
    pickRow('newItems', 'defaultReminder', translate('settingsReminder'), () =>
      reminderSettingChoices(translate),
    ),
    pickRow('newItems', 'newEventStart', translate('settingsEventStart'), () =>
      startChoices(translate),
    ),
    pickRow('newItems', 'newTaskStart', translate('settingsTaskStart'), () =>
      startChoices(translate),
    ),
    checkRow(
      'newItems',
      'placesOnline',
      translate('settingsPlacesOnline'),
      translate('settingsPlacesOnlineHint'),
    ),
    pickRow('findTime', 'findTimeDuration', translate('settingsFindDuration'), durationChoices),
    {
      id: 'findTimeDay',
      section: 'findTime',
      title: translate('settingsFindDay'),
      keywords: [translate('settingsFindDayStarts'), translate('settingsFindDayEnds')],
      View: FindDayRow,
    },
    pickRow('findTime', 'findTimeDateFormat', translate('settingsFindDateFormat'), () =>
      tableDateChoices(nowMs),
    ),
    {
      id: 'excerpt',
      section: 'mail',
      title: translate('settingsExcerpt'),
      keywords: [],
      View: ExcerptRow,
    },
  ]
}
