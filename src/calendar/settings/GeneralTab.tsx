// Lasche «Allgemein» (V37): Jede Zeile ist eine Auswahlliste, jede Änderung gilt sofort.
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
import { t, useApp } from '../app-context'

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

export function GeneralTab() {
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
      <Row title={t('settingsStartArea')} name="startArea" choices={areaChoices(t)} />
      <Row title={t('settingsStartView')} name="startView" choices={viewChoices(t)} />
      <p class="hint">{t('settingsHint')}</p>
    </>
  )
}
