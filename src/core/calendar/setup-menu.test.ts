import { describe, expect, it } from 'vitest'
import { calendar } from '../../../tests/support/items'
import { t } from '../../../tests/support/texts'
import { setupMenu } from './setup-menu'

const work = calendar({ id: 'work', name: 'Arbeit' })
const home = calendar({ id: 'home', name: 'Privat' })
const lines = (calendars = [work, home]) =>
  setupMenu(calendars, t).groups.map((group) => [
    group.label ?? '',
    ...group.entries.map((entry) => entry.label),
  ])

describe('Menü «Kalender einrichten …» (V177)', () => {
  it('bietet zuerst einen neuen Kalender an, dann je Kalender Eigenschaften und Entfernen', () => {
    expect(setupMenu([work, home], t).title).toBe('Kalender einrichten')
    expect(lines()).toEqual([
      ['', 'Neuer Kalender …', 'Mit Server synchronisieren'],
      ['Arbeit', 'Eigenschaften …', 'Entfernen …'],
      ['Privat', 'Eigenschaften …', 'Entfernen …'],
    ])
  })

  it('gleicht mit der zweiten Zeile alle Kalender ab, ohne einen zu nennen (V193)', () => {
    const [first] = setupMenu([work, home], t).groups

    expect(first?.entries[1]).toEqual({
      command: { id: 'refresh' },
      label: 'Mit Server synchronisieren',
      icon: 'repeat',
    })
  })

  it('nennt zu jedem Befehl den Kalender', () => {
    const [first, second] = setupMenu([work, home], t).groups

    expect(first?.entries[0]?.command).toEqual({ id: 'new' })
    expect(second?.entries.map((entry) => entry.command)).toEqual([
      { id: 'properties', calendarId: 'work' },
      { id: 'remove', calendarId: 'work' },
    ])
  })

  it('führt auch abgeschaltete Kalender: Nur in den Eigenschaften gehen sie wieder an', () => {
    const off = calendar({ id: 'off', name: 'Verein', isDisabled: true })

    expect(lines([work, off])[2]).toEqual(['Verein', 'Eigenschaften …', 'Entfernen …'])
  })

  it('bietet beim letzten Kalender kein Entfernen an: Thunderbird behält immer einen', () => {
    expect(lines([work])).toEqual([
      ['', 'Neuer Kalender …', 'Mit Server synchronisieren'],
      ['Arbeit', 'Eigenschaften …'],
    ])
  })
})
