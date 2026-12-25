// Farben, die als Text auf einer getönten Fläche stehen, müssen in hell und dunkel lesbar sein.
import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrast } from './support/contrast'

const css = fs.readFileSync(new URL('../src/calendar/calendar.css', import.meta.url), 'utf8')
/** Die Werte einer Variable: hell (erstes Vorkommen) und dunkel (zweites) */
const values = (name: string) =>
  [...css.matchAll(new RegExp(`${name}:\\s*(#[0-9a-f]{3,6});`, 'gi'))].map(([, value]) => value)

describe('Kontrast der Farben', () => {
  it('rechnet nach WCAG: Schwarz auf Weiss 21, gleiche Farben 1', () => {
    expect(contrast('#000', '#ffffff')).toBeCloseTo(21)
    expect(contrast('rgb(31, 111, 235)', '#1f6feb')).toBeCloseTo(1)
  })

  it('zeigt Überfälliges auf der Fläche der Auswahl lesbar, hell und dunkel (V200)', () => {
    const text = values('--danger-on-soft')
    const area = values('--accent-soft')

    expect(text).toHaveLength(2)
    expect(contrast(text[0] ?? '', area[0] ?? '')).toBeGreaterThanOrEqual(4.5)
    expect(contrast(text[1] ?? '', area[1] ?? '')).toBeGreaterThanOrEqual(4.5)
  })
})
