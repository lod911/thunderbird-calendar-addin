import { describe, expect, it } from 'vitest'
import { contrast } from '../../../tests/support/contrast'
import { inkOn, KEPT_COLOR, keptColor } from './ink'

describe('Schrift auf einer frei gewählten Farbe', () => {
  it('ist dunkel auf Hellem und hell auf Dunklem', () => {
    expect(inkOn(KEPT_COLOR)).toBe('#000000')
    expect(inkOn('#ffffff')).toBe('#000000')
    expect(inkOn('#3d3200')).toBe('#ffffff')
    expect(inkOn('#000000')).toBe('#ffffff')
  })

  it('ist auf jeder Farbe lesbar (Kontrast mindestens 4.5)', () => {
    const steps = ['00', '22', '44', '66', '77', '88', '99', 'bb', 'dd', 'ff']
    const colors = steps.flatMap((r) => steps.flatMap((g) => steps.map((b) => `#${r}${g}${b}`)))

    expect(colors.filter((color) => contrast(color, inkOn(color)) < 4.5)).toEqual([])
  })
})

describe('Farbe der bleibenden Meldung', () => {
  it('nimmt die gewählte Farbe', () => {
    expect(keptColor('#1F6FEB')).toBe('#1F6FEB')
  })

  it('ist helles Gelb, wenn keine oder eine ungültige Farbe gewählt ist', () => {
    expect(KEPT_COLOR).toBe('#fff8c5')
    expect([null, '', 'gelb', '#fff', '#12345g'].map(keptColor)).toEqual(
      Array.from({ length: 5 }, () => KEPT_COLOR),
    )
  })
})
