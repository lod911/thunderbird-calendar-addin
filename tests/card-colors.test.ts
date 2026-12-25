// Die Einladungskarte sitzt abgeschirmt in der Mail und bringt ihre Farben selbst mit (V145).
// Damit sie nicht von denen des Kalender-Tabs wegdriften, vergleicht diese Prüfung die Werte.
import fs from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (file: string) => fs.readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')

/** Die Farbwerte einer Datei: je Name der Wert für hell (erstes Vorkommen) und dunkel (zweites) */
function colors(css: string): Map<string, string[]> {
  const found = new Map<string, string[]>()
  for (const [, name = '', value = ''] of css.matchAll(/(--[a-z-]+):\s*(#[0-9a-f]{3,8});/gi)) {
    found.set(name, [...(found.get(name) ?? []), value.toLowerCase()])
  }
  return found
}

describe('Farben der Einladungskarte', () => {
  const card = colors(read('card/card.css'))
  const app = colors(read('calendar/calendar.css'))

  it('bringt helle und dunkle Farben mit', () => {
    expect(card.size).toBeGreaterThan(10)
    for (const [name, values] of card) expect(values, name).toHaveLength(2)
  })

  it('verwendet dieselben Werte wie der Kalender-Tab', () => {
    for (const [name, values] of card) expect(values, name).toEqual(app.get(name)?.slice(0, 2))
  })
})
