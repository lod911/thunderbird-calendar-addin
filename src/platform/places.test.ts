import { afterEach, describe, expect, it, vi } from 'vitest'
import { item } from '../../tests/support/items'
import { photonUrl, swisstopoUrl } from '../core/places/places'
import manifest from '../manifest.json'
import { localPlaces, onlinePlaces } from './places'

afterEach(() => vi.unstubAllGlobals())

const NOW = new Date(2027, 0, 12, 9).getTime()
const YEAR_MS = 365 * 24 * 60 * 60 * 1000
const card = (name: string, adr: string) =>
  ['BEGIN:VCARD', 'VERSION:4.0', `FN:${name}`, `ADR:${adr}`, 'END:VCARD'].join('\r\n')

function stubAddressBooks(books: { id: string; remote?: boolean; cards: string[] | Error }[]) {
  const asked: string[] = []
  vi.stubGlobal('messenger', {
    addressBooks: {
      list: async () => books.map(({ id, remote = false }) => ({ id, remote })),
      contacts: {
        list: async (id: string) => {
          asked.push(id)
          const found = books.find((book) => book.id === id)?.cards ?? []
          if (found instanceof Error) throw found
          return found.map((vCard) => ({ vCard }))
        },
      },
    },
  })
  return asked
}

describe('Orte ohne Netz (K10.4)', () => {
  it('liest die Termine eines Jahres zurück und voraus und die Anschriften der Adressbücher', async () => {
    stubAddressBooks([
      { id: 'privat', cards: [card('Erika Beispiel', ';;Musterweg 1;Bern;;3000;')] },
    ])
    const getItems = vi.fn(async () => [
      {
        calendarId: 'work',
        items: [item({ location: 'Sitzungszimmer Nord' })],
        durationMs: 1,
        error: null,
      },
    ])

    expect(await localPlaces(getItems, NOW)).toEqual([
      { text: 'Sitzungszimmer Nord', source: 'used' },
      { text: 'Musterweg 1, 3000 Bern', source: 'contact', detail: 'Erika Beispiel' },
    ])
    expect(getItems).toHaveBeenCalledExactlyOnceWith(NOW - YEAR_MS, NOW + YEAR_MS)
  })

  it('lässt Adressbücher aus, die nur auf einem Server nachschlagen, und übersteht ein unlesbares', async () => {
    const asked = stubAddressBooks([
      { id: 'ldap', remote: true, cards: [card('Fern', ';;Fernweg 9;Beispielwil;;9999;')] },
      { id: 'kaputt', cards: new Error('nicht lesbar') },
      { id: 'privat', cards: [card('Erika Beispiel', ';;Musterweg 1;Bern;;3000;')] },
    ])

    const places = await localPlaces(async () => [], NOW)

    expect(asked).toEqual(['kaputt', 'privat'])
    expect(places.map((place) => place.text)).toEqual(['Musterweg 1, 3000 Bern'])
  })

  it('bleibt bei den Adressbüchern, wenn die Kalender nicht lesbar sind, und umgekehrt', async () => {
    stubAddressBooks([
      { id: 'privat', cards: [card('Erika Beispiel', ';;Musterweg 1;Bern;;3000;')] },
    ])
    const broken = async () => {
      throw new Error('nicht lesbar')
    }
    expect((await localPlaces(broken, NOW)).map((place) => place.source)).toEqual(['contact'])

    vi.stubGlobal('messenger', {})
    const getItems = async () => [
      { calendarId: 'work', items: [item({ location: 'Saal' })], durationMs: 1, error: null },
    ]
    expect(await localPlaces(getItems, NOW)).toEqual([{ text: 'Saal', source: 'used' }])
  })
})

describe('Orte aus dem Netz (K10.4)', () => {
  const swisstopo = { results: [{ attrs: { label: 'Musterweg 10 <b>3000 Bern</b>' } }] }
  const photon = { features: [{ properties: { name: 'Restaurant Beispiel', city: 'Bern' } }] }
  const answers = (bySite: Record<string, () => Response | Promise<Response>>) =>
    vi.fn(async (url: string) => {
      const site = Object.keys(bySite).find((key) => url.startsWith(key))
      if (!site) throw new Error(`Unerwartete Adresse: ${url}`)
      return (bySite[site] as () => Response)()
    })

  it('fragt beide Dienste, ohne etwas über den User zu verraten: erst geo.admin.ch, dann Photon', async () => {
    const fetchMock = answers({
      'https://api3.geo.admin.ch/': () => Response.json(swisstopo),
      'https://photon.komoot.io/': () => Response.json(photon),
    })
    vi.stubGlobal('fetch', fetchMock)

    expect(await onlinePlaces('muster', new AbortController().signal)).toEqual([
      { text: 'Musterweg 10, 3000 Bern', source: 'swisstopo' },
      { text: 'Restaurant Beispiel, Bern', source: 'osm' },
    ])
    const privacy = expect.objectContaining({ credentials: 'omit', referrerPolicy: 'no-referrer' })
    expect(fetchMock).toHaveBeenCalledWith(swisstopoUrl('muster'), privacy)
    expect(fetchMock).toHaveBeenCalledWith(photonUrl('muster'), privacy)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('nimmt die Treffer des einen Dienstes, wenn der andere ausfällt', async () => {
    vi.stubGlobal(
      'fetch',
      answers({
        'https://api3.geo.admin.ch/': () => new Response('', { status: 503 }),
        'https://photon.komoot.io/': () => Response.json(photon),
      }),
    )

    expect(await onlinePlaces('muster', new AbortController().signal)).toEqual([
      { text: 'Restaurant Beispiel, Bern', source: 'osm' },
    ])
  })

  it('bricht mit der Eingabe ab', async () => {
    const signals: AbortSignal[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        if (init.signal) signals.push(init.signal)
        return Response.json({})
      }),
    )
    const abort = new AbortController()

    await onlinePlaces('muster', abort.signal)
    abort.abort()

    expect(signals).toHaveLength(2)
    expect(signals.every((signal) => signal.aborted)).toBe(true)
  })

  it('darf laut Manifest genau diese zwei Adressen und den Change-Log erreichen', () => {
    const csp = manifest.content_security_policy.extension_pages
    const allowed = /connect-src ([^;]+)/.exec(csp)?.[1]?.split(' ') ?? []
    expect(allowed).toHaveLength(4)
    for (const url of [swisstopoUrl('x'), photonUrl('x')]) {
      expect(allowed.some((prefix) => url.startsWith(prefix))).toBe(true)
    }
  })
})
