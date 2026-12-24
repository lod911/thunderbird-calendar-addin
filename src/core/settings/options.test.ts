import { describe, expect, it } from 'vitest'
import { t } from '../../../tests/support/texts'
import {
  areaChoices,
  durationChoices,
  findFromChoices,
  findToChoices,
  reminderSettingChoices,
  startChoices,
  viewChoices,
} from './options'
import { DEFAULT_SETTINGS, parseSettings } from './settings'

const labels = (choices: { label: string }[]) => choices.map(({ label }) => label)
const values = <T>(choices: { value: T }[]) => choices.map(({ value }) => value)

describe('Auswahl in den Einstellungen (V37)', () => {
  it('bietet für den Beginn «Ganztägig» und jede volle Stunde von 06:00 bis 20:00', () => {
    const choices = startChoices(t)

    expect(choices).toHaveLength(16)
    expect(choices[0]).toEqual({ value: 'allDay', label: 'Ganztägig' })
    expect(choices[1]).toEqual({ value: 360, label: '06:00' })
    expect(choices.at(-1)).toEqual({ value: 1200, label: '20:00' })
  })

  it('bietet für die Erinnerung «Keine» und die Vorläufe', () => {
    expect(labels(reminderSettingChoices(t))).toEqual([
      'Keine',
      'Zur gesetzten Zeit',
      '5 Minuten vorher',
      '15 Minuten vorher',
      '30 Minuten vorher',
      '1 Stunde vorher',
      '1 Tag vorher',
    ])
    expect(values(reminderSettingChoices(t))).toEqual([null, 0, 5, 15, 30, 60, 1440])
  })

  it('bietet für «Zeit finden» Dauern und den Tag von … bis …', () => {
    expect(labels(durationChoices())).toEqual([
      '5 Min',
      '15 Min',
      '30 Min',
      '45 Min',
      '1 h',
      '1 h 30',
      '2 h',
    ])
    expect(labels(findFromChoices())).toEqual([
      '05:00',
      '06:00',
      '07:00',
      '08:00',
      '09:00',
      '10:00',
      '11:00',
      '12:00',
    ])
    expect(values(findToChoices())).toEqual([
      780, 840, 900, 960, 1020, 1080, 1140, 1200, 1260, 1320, 1380,
    ])
  })

  it('nennt Bereiche und Ansichten wie die Kopfzeile', () => {
    expect(areaChoices(t)).toEqual([
      { value: 'plan', label: 'Planen' },
      { value: 'findTime', label: 'Zeit finden' },
      { value: 'today', label: 'Heute' },
    ])
    expect(labels(viewChoices(t))).toEqual(['Tagesspalten', 'Woche', 'Monat'])
  })
})

describe('Standard-Dauer bei «Zeit finden»', () => {
  it('ist eine Stunde und nimmt nur, was zur Wahl steht', () => {
    expect(DEFAULT_SETTINGS.findTimeDuration).toBe(60)
    expect(parseSettings({ findTimeDuration: 90 }).findTimeDuration).toBe(90)
    expect(parseSettings({ findTimeDuration: 7 }).findTimeDuration).toBe(60)
    expect(parseSettings({ findTimeDuration: '30' }).findTimeDuration).toBe(60)
  })
})
