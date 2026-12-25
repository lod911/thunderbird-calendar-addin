// Lasche «Allgemein» (V37): Jede Zeile ist eine Auswahlliste, jede Änderung gilt sofort.
import { writableCalendars } from '../../core/calendar/choice'
import { tableDateChoices } from '../../core/find-time/table'
import { EXCERPT_LEVELS, isServerCalendar } from '../../core/mail/excerpt'
import {
  areaChoices,
  type Choice,
  durationChoices,
  findFromChoices,
  findToChoices,
  reminderSettingChoices,
  startChoices,
  viewChoices,
} from '../../core/settings/options'
import type { Settings } from '../../core/settings/settings'
import { hasFailed } from '../../core/takeover/state'
import { t, useApp } from '../app-context'
import { excerptLevelLabel } from '../panel/MailParts'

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

function Row<K extends keyof Settings>({ title, ...pick }: PickProps<K> & { title: string }) {
  return (
    <div class="row">
      <label class="rl" for={`setting-${pick.name}`}>
        {title}
      </label>
      <Pick {...pick} />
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
      <span class="rl">{t('settingsExcerpt')}</span>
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

export function GeneralTab() {
  const { now } = useApp()
  const nowMs = (now ?? Date.now)()
  return (
    <>
      <Row
        title={t('settingsReminder')}
        name="defaultReminder"
        choices={reminderSettingChoices(t)}
      />
      <Row title={t('settingsEventStart')} name="newEventStart" choices={startChoices(t)} />
      <Row title={t('settingsTaskStart')} name="newTaskStart" choices={startChoices(t)} />
      <Row title={t('settingsFindDuration')} name="findTimeDuration" choices={durationChoices()} />
      <div class="row">
        <span class="rl">{t('settingsFindDay')}</span>
        <span class="rc">
          <Pick
            name="findTimeFrom"
            choices={findFromChoices()}
            label={t('settingsFindDayStarts')}
          />
          {t('settingsFindDayTo')}
          <Pick name="findTimeTo" choices={findToChoices()} label={t('settingsFindDayEnds')} />
        </span>
      </div>
      <Row
        title={t('settingsFindDateFormat')}
        name="findTimeDateFormat"
        choices={tableDateChoices(nowMs)}
      />
      <Row title={t('settingsStartArea')} name="startArea" choices={areaChoices(t)} />
      <Row title={t('settingsStartView')} name="startView" choices={viewChoices(t)} />
      <ExcerptRow />
      <p class="hint">{t('settingsHint')}</p>
      <ShowOldRow />
    </>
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
          checked={settings.showOld || isLocked}
          disabled={isLocked}
          aria-describedby={isLocked ? 'show-old-locked' : 'show-old-hint'}
          onChange={(event) => updateSettings({ showOld: event.currentTarget.checked })}
        />
        {t('settingsShowOld')}
      </label>
      <p id="show-old-hint" class="sub">
        {t('settingsShowOldHint')}
      </p>
      {isLocked && (
        <p id="show-old-locked" class="lock" data-note="show-old-locked">
          {t('settingsShowOldLocked')}
        </p>
      )}
    </div>
  )
}
