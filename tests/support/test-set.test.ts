import { describe, expect, it } from 'vitest'
import { createTestSet } from './test-set'

const count = (text: string, line: string) => text.split(`\r\n${line}\r\n`).length - 1

describe('Testmenge für die Tempo-Messung', () => {
  const calendars = createTestSet()
  const all = calendars.map(({ ics }) => ics).join('')

  it('hat 10 Kalender mit zusammen 20000 Einträgen', () => {
    expect(calendars).toHaveLength(10)
    expect(count(all, 'BEGIN:VEVENT') + count(all, 'BEGIN:VTODO')).toBe(20_000)
    expect(calendars.reduce((sum, { entries }) => sum + entries, 0)).toBe(20_000)
  })

  it('enthält 200 Serien und 500 offene Aufgaben', () => {
    expect(all.match(/\r\nRRULE:/g)).toHaveLength(200)
    expect(count(all, 'BEGIN:VTODO')).toBe(500)
    expect(all).not.toContain('STATUS:COMPLETED')
    expect(calendars.reduce((sum, { series }) => sum + series, 0)).toBe(200)
    expect(calendars.reduce((sum, { tasks }) => sum + tasks, 0)).toBe(500)
  })

  it('trennt Grösse und Serien: es gibt grosse Kalender ohne und kleine mit vielen Serien', () => {
    expect(calendars.some(({ entries, series }) => entries >= 5000 && series === 0)).toBe(true)
    expect(calendars.some(({ entries, series }) => entries <= 500 && series >= 100)).toBe(true)
  })

  it('ist bei jedem Lauf dieselbe', () => {
    expect(createTestSet().map(({ ics }) => ics)).toEqual(calendars.map(({ ics }) => ics))
  })

  it('gibt jedem Eintrag eine eigene Kennung und schliesst jeden Baustein', () => {
    const ids = all.match(/\r\nUID:[^\r]+/g) ?? []
    expect(new Set(ids).size).toBe(20_000)
    expect(count(all, 'END:VEVENT') + count(all, 'END:VTODO')).toBe(20_000)
  })

  it('verteilt die Termine über die Jahre 2024 bis 2028', () => {
    const years = new Set((all.match(/DTSTART[^:]*:(\d{4})/g) ?? []).map((m) => m.slice(-4)))
    expect([...years].sort()).toEqual(['2024', '2025', '2026', '2027', '2028'])
  })
})
