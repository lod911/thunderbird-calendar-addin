import { describe, expect, it } from 'vitest'
import { dayMark, pickDay } from './range'

const EMPTY = { from: '', to: '' }

describe('Zeitraum wählen', () => {
  it('setzt mit dem ersten Klick den Anfang, mit dem zweiten das Ende', () => {
    const first = pickDay(EMPTY, '2027-01-14')
    const second = pickDay(first.range, '2027-02-03')

    expect(first).toEqual({ range: { from: '2027-01-14', to: '' }, isDone: false })
    expect(second).toEqual({ range: { from: '2027-01-14', to: '2027-02-03' }, isDone: true })
  })

  it('nimmt zweimal denselben Tag als Zeitraum von einem Tag', () => {
    expect(pickDay({ from: '2027-01-14', to: '' }, '2027-01-14')).toEqual({
      range: { from: '2027-01-14', to: '2027-01-14' },
      isDone: true,
    })
  })

  it('beginnt neu, wenn der zweite Klick vor dem Anfang liegt', () => {
    expect(pickDay({ from: '2027-01-14', to: '' }, '2027-01-10')).toEqual({
      range: { from: '2027-01-10', to: '' },
      isDone: false,
    })
  })

  it('beginnt neu, wenn schon ein ganzer Zeitraum oder nur ein Ende gewählt ist', () => {
    expect(pickDay({ from: '2027-01-14', to: '2027-01-20' }, '2027-03-01').range).toEqual({
      from: '2027-03-01',
      to: '',
    })
    expect(pickDay({ from: '', to: '2027-01-20' }, '2027-01-05').range).toEqual({
      from: '2027-01-05',
      to: '',
    })
  })
})

describe('Tag im Overlay des Zeitraums', () => {
  const range = { from: '2027-01-14', to: '2027-01-20' }

  it('kennt Anfang, Ende und die Tage dazwischen', () => {
    expect(dayMark(range, null, '2027-01-14')).toBe('start')
    expect(dayMark(range, null, '2027-01-17')).toBe('in')
    expect(dayMark(range, null, '2027-01-20')).toBe('end')
    expect(dayMark(range, null, '2027-01-13')).toBeNull()
    expect(dayMark(range, null, '2027-01-21')).toBeNull()
  })

  it('zeigt einen Zeitraum von einem Tag als Anfang und Ende zugleich', () => {
    expect(dayMark({ from: '2027-01-14', to: '2027-01-14' }, null, '2027-01-14')).toBe('single')
  })

  it('färbt nach dem ersten Klick bis zum Tag unter dem Zeiger', () => {
    const open = { from: '2027-01-14', to: '' }

    expect(dayMark(open, null, '2027-01-14')).toBe('single')
    expect(dayMark(open, '2027-01-16', '2027-01-14')).toBe('start')
    expect(dayMark(open, '2027-01-16', '2027-01-15')).toBe('in')
    expect(dayMark(open, '2027-01-16', '2027-01-16')).toBe('end')
    expect(dayMark(open, '2027-01-16', '2027-01-17')).toBeNull()
    // Vor dem Anfang gibt es kein Ende: Der Klick dort begänne neu
    expect(dayMark(open, '2027-01-10', '2027-01-12')).toBeNull()
    expect(dayMark(open, '2027-01-10', '2027-01-14')).toBe('single')
  })

  it('lässt den Zeiger in Ruhe, solange ein ganzer Zeitraum steht', () => {
    expect(dayMark(range, '2027-01-25', '2027-01-22')).toBeNull()
  })

  it('färbt bei «nur bis» alles davor', () => {
    const until = { from: '', to: '2027-01-20' }

    expect(dayMark(until, null, '2027-01-03')).toBe('in')
    expect(dayMark(until, null, '2027-01-20')).toBe('end')
    expect(dayMark(until, null, '2027-01-21')).toBeNull()
  })

  it('färbt ohne Zeitraum nichts', () => {
    expect(dayMark(EMPTY, '2027-01-16', '2027-01-16')).toBeNull()
  })
})
