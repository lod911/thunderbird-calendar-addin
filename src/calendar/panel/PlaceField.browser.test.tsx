import { afterEach, describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import { press, release } from '../../../tests/support/pointer'
import { at, type RenderedApp, renderApp } from '../../../tests/support/render-app'
import type { Place } from '../../core/places/places'

let app: RenderedApp
afterEach(() => app?.unmount())

const LOCAL: Place[] = [
  { text: 'Sitzungszimmer Nord', source: 'used' },
  { text: 'Musterweg 1, 3000 Bern', source: 'contact', detail: 'Erika Beispiel' },
  { text: 'Sitzungszimmer Süd', source: 'used' },
]
const ONLINE: Place[] = [
  { text: 'Musterweg 10, 3000 Bern', source: 'swisstopo' },
  { text: 'Restaurant Beispiel, Marktgasse 7, 3000 Bern', source: 'osm' },
]

const input = (): HTMLInputElement => {
  const found = app.$<HTMLInputElement>('.panel [data-f="location"]')
  if (!found) throw new Error('Feld «Ort» fehlt')
  return found
}
async function type(value: string): Promise<void> {
  const field = input()
  field.focus()
  field.value = value
  field.dispatchEvent(new InputEvent('input', { bubbles: true }))
  await app.settled()
}
async function key(name: string): Promise<KeyboardEvent> {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })
  input().dispatchEvent(event)
  await app.settled()
  return event
}
const options = () => app.$$('.panel .places [role="option"]').map((o) => o.textContent)
const list = () => app.$('.panel .places')
/** Wartet, bis die verzögerte Anfrage ans Netz durch ist */
const online = async () => {
  await new Promise((resolve) => setTimeout(resolve, 450))
  await app.settled()
}

async function newEvent(options: Parameters<typeof renderApp>[0] = {}): Promise<void> {
  app = await renderApp({ places: { local: LOCAL, online: ONLINE }, ...options })
  await app.click('[data-act="new-event"]')
}

describe('Vorschläge im Feld «Ort» (K10.4)', () => {
  it('zeigt beim Tippen die passenden Orte ohne Netz, mit Herkunft und Namen', async () => {
    await newEvent()
    expect(list()).toBeNull()

    await type('sitz')

    expect(options()).toEqual([
      'Sitzungszimmer Nordschon verwendet',
      'Sitzungszimmer Südschon verwendet',
    ])
    expect(input().getAttribute('aria-expanded')).toBe('true')
    expect(app.placeQueries).toEqual([])

    await type('erika')
    expect(options()).toEqual(['Musterweg 1, 3000 BernErika Beispiel · Adressbuch'])
  })

  it('hebt die Fundstellen hervor', async () => {
    await newEvent()
    await type('nord')

    expect(app.$$('.panel .places mark').map((mark) => mark.textContent)).toEqual(['Nord'])
  })

  it('übernimmt mit Pfeil und Eingabetaste, ohne den Eintrag zu speichern', async () => {
    await newEvent()
    await type('sitz')

    await key('ArrowDown')
    await key('ArrowDown')
    expect(app.$('.panel .places [aria-selected="true"]')?.textContent).toContain('Süd')
    const enter = await key('Enter')

    expect(enter.defaultPrevented).toBe(true)
    expect(input().value).toBe('Sitzungszimmer Süd')
    expect(list()).toBeNull()
    expect(app.source.callsOf('addItem')).toEqual([])
  })

  it('übernimmt mit einem Klick', async () => {
    await newEvent()
    await type('muster')

    await app.click('.panel .places [role="option"]')

    expect(input().value).toBe('Musterweg 1, 3000 Bern')
    expect(list()).toBeNull()
  })

  it('schliesst mit Esc nur die Liste, das Feld bleibt offen', async () => {
    await newEvent()
    await type('sitz')

    await key('Escape')

    expect(list()).toBeNull()
    expect(app.$('.panel')).not.toBeNull()
    expect(input().value).toBe('sitz')
  })

  it('fragt das Netz nicht, solange es nicht eingeschaltet ist', async () => {
    await newEvent()
    await type('musterweg')
    await online()

    expect(app.placeQueries).toEqual([])
    expect(options()).toEqual(['Musterweg 1, 3000 BernErika Beispiel · Adressbuch'])
  })

  it('fragt eingeschaltet ab drei Zeichen, einmal je Pause, und hängt die Treffer an', async () => {
    await newEvent({ settings: { placesOnline: true } })

    await type('mu')
    await online()
    expect(app.placeQueries).toEqual([])

    await type('mus')
    await type('must')
    await type('muster')
    await online()

    expect(app.placeQueries).toEqual(['muster'])
    expect(options()).toEqual([
      'Musterweg 1, 3000 BernErika Beispiel · Adressbuch',
      'Musterweg 10, 3000 Berngeo.admin.ch',
      'Restaurant Beispiel, Marktgasse 7, 3000 BernOpenStreetMap',
    ])
    expect(app.text('.panel .places .credit')).toBe(
      'Daten: © swisstopo, © OpenStreetMap-Mitwirkende',
    )
  })

  it('bleibt bei den Orten ohne Netz, wenn die Dienste nicht antworten', async () => {
    await newEvent({
      settings: { placesOnline: true },
      places: { local: LOCAL, online: new Error('offline') },
    })

    await type('muster')
    await online()

    expect(options()).toEqual(['Musterweg 1, 3000 BernErika Beispiel · Adressbuch'])
    expect(app.$('.panel .places .credit')).toBeNull()
  })

  it('schlägt bei einem bestehenden Termin erst vor, wenn getippt wird', async () => {
    app = await renderApp({
      places: { local: LOCAL },
      items: [
        item({
          id: 'sitzung',
          title: 'Sitzung',
          startMs: at(12, 9),
          endMs: at(12, 10),
          location: 'Sitzungszimmer',
        }),
      ],
    })
    const card = app.$('[data-item="sitzung"]')
    if (!card) throw new Error('Eintrag fehlt')
    release(press(card))
    await app.settled()
    input().focus()
    await app.settled()

    expect(list()).toBeNull()
  })

  it('rollt die Liste mit den Pfeiltasten nach, bis der gewählte Vorschlag zu sehen ist', async () => {
    const many: Place[] = Array.from({ length: 6 }, (_, index) => ({
      text: `Musterweg ${index + 1}, 3000 Bern`,
      source: 'used' as const,
    }))
    const more: Place[] = Array.from({ length: 5 }, (_, index) => ({
      text: `Musterweg ${index + 20}, 3000 Bern`,
      source: 'swisstopo' as const,
    }))
    await newEvent({ places: { local: many, online: more }, settings: { placesOnline: true } })
    await type('muster')
    await online()
    expect(options()).toHaveLength(10)
    const box = app.$('.panel .places .pl')
    if (!box) throw new Error('Liste fehlt')
    // Die Liste ist höher als ihr Fenster, sonst prüft der Test nichts
    expect(box.scrollHeight).toBeGreaterThan(box.clientHeight)
    const isInView = () => {
      const chosen = app.$('.panel .places [aria-selected="true"]')?.getBoundingClientRect()
      const frame = box.getBoundingClientRect()
      return Boolean(chosen && chosen.top >= frame.top - 1 && chosen.bottom <= frame.bottom + 1)
    }

    for (let step = 0; step < 10; step += 1) {
      await key('ArrowDown')
      expect(isInView()).toBe(true)
    }
    expect(app.$('.panel .places [aria-selected="true"]')?.textContent).toContain('Musterweg 23')

    // Vom letzten wieder zum ersten, und rückwärts zum letzten
    await key('ArrowDown')
    expect(isInView()).toBe(true)
    await key('ArrowUp')
    expect(isInView()).toBe(true)
  })

  it('setzt bei einer Strasse ohne Hausnummer die Schreibmarke an deren Stelle und sucht weiter', async () => {
    await newEvent({
      places: {
        local: [],
        online: [
          { text: 'Musterweg #, 3000 Bern', source: 'swisstopo' },
          { text: 'Musterweg 1, 3000 Bern', source: 'swisstopo' },
        ],
      },
      settings: { placesOnline: true },
    })
    await type('musterweg')
    await online()
    expect(options()).toEqual([
      'Musterweg #, 3000 BernHausnummer ergänzen · geo.admin.ch',
      'Musterweg 1, 3000 Berngeo.admin.ch',
    ])

    await key('ArrowDown')
    await key('Enter')

    // Die Lücke steht, wo die Nummer hingehört; getippt wird gleich dort
    expect(input().value).toBe('Musterweg , 3000 Bern')
    expect([input().selectionStart, input().selectionEnd]).toEqual([10, 10])
    expect(document.activeElement).toBe(input())
    expect(app.source.callsOf('addItem')).toEqual([])

    // Die Suche geht mit der Strasse weiter; dieselbe Strasse ohne Nummer kommt nicht nochmals
    await online()
    expect(app.placeQueries.at(-1)).toBe('Musterweg , 3000 Bern')
    expect(options()).toEqual(['Musterweg 1, 3000 Berngeo.admin.ch'])

    await type('Musterweg 12, 3000 Bern')
    await online()
    expect(app.placeQueries.at(-1)).toBe('Musterweg 12, 3000 Bern')
  })
})
