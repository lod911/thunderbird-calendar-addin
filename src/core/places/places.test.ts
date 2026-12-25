import { describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import {
  contactPlaces,
  houseNumberGap,
  mergePlaces,
  ONLINE_MIN_LENGTH,
  type Place,
  parsePhoton,
  parseSwisstopo,
  photonUrl,
  suggestPlaces,
  swisstopoUrl,
  usedPlaces,
} from './places'

const at = (d: number) => new Date(2027, 0, d, 9).getTime()
const texts = (places: Place[]) => places.map((place) => place.text)

describe('Orte aus bisherigen Terminen (K10.4)', () => {
  it('nennt jeden Ort einmal, den häufigsten zuerst, bei Gleichstand den jüngsten', () => {
    const items = [
      item({ location: 'Sitzungszimmer Nord', startMs: at(3) }),
      item({ location: 'Musterweg 1, 3000 Bern', startMs: at(5) }),
      item({ location: 'Sitzungszimmer Nord', startMs: at(7) }),
      item({ location: 'Bahnhof Beispielwil', startMs: at(9) }),
      item({ location: '' }),
      item({ location: '   ' }),
    ]

    expect(usedPlaces(items)).toEqual([
      { text: 'Sitzungszimmer Nord', source: 'used' },
      { text: 'Bahnhof Beispielwil', source: 'used' },
      { text: 'Musterweg 1, 3000 Bern', source: 'used' },
    ])
  })

  it('nimmt gleich Geschriebenes zusammen, in der jüngsten Schreibweise', () => {
    const items = [
      item({ location: 'sitzungszimmer  nord', startMs: at(3) }),
      item({ location: ' Sitzungszimmer Nord ', startMs: at(7) }),
    ]

    expect(texts(usedPlaces(items))).toEqual(['Sitzungszimmer Nord'])
  })
})

describe('Anschriften aus dem Adressbuch (K10.4)', () => {
  const card = (lines: string[]) =>
    ['BEGIN:VCARD', 'VERSION:4.0', ...lines, 'END:VCARD'].join('\r\n')

  it('liest Strasse, Postleitzahl und Ort; der Name steht daneben', () => {
    const cards = [
      card(['FN:Erika Beispiel', 'ADR;TYPE=home:;;Musterweg 1;Bern;BE;3000;Schweiz']),
      card(['FN:Ohne Anschrift', 'EMAIL:ohne@beispiel.example']),
    ]

    expect(contactPlaces(cards)).toEqual([
      { text: 'Musterweg 1, 3000 Bern', source: 'contact', detail: 'Erika Beispiel' },
    ])
  })

  it('nennt jede Anschrift einer Karte, löst Maskierungen und gefaltete Zeilen auf', () => {
    const cards = [
      card([
        'FN:Beispiel AG',
        'ADR;TYPE=work:;;Industriestrasse 5\\, Haus B;Beispielwil;;9999;',
        'ADR;TYPE=home:;;Seeweg 12;Muster',
        ' dorf;;8888;',
      ]),
    ]

    expect(texts(contactPlaces(cards))).toEqual([
      'Industriestrasse 5, Haus B, 9999 Beispielwil',
      'Seeweg 12, 8888 Musterdorf',
    ])
  })

  it('nimmt das Land dazu, wenn es nicht die Schweiz ist, und lässt Leeres weg', () => {
    const cards = [
      card(['FN:Fern', 'ADR:;;Hauptstrasse 3;Beispielstadt;;12345;Deutschland']),
      card(['FN:Nur Ort', 'ADR:;;;Beispielwil;;;']),
      card(['FN:Leer', 'ADR:;;;;;;']),
    ]

    expect(texts(contactPlaces(cards))).toEqual([
      'Hauptstrasse 3, 12345 Beispielstadt, Deutschland',
      'Beispielwil',
    ])
  })

  it('nimmt statt des Namens die Firma, wenn der Name fehlt', () => {
    const cards = [card(['ORG:Beispiel GmbH;Verkauf', 'ADR:;;Marktplatz 2;Beispielwil;;9999;'])]

    expect(contactPlaces(cards)[0]?.detail).toBe('Beispiel GmbH')
  })
})

describe('Vorschläge zur Eingabe (K10.4)', () => {
  const places: Place[] = [
    { text: 'Sitzungszimmer Nord', source: 'used' },
    { text: 'Musterweg 1, 3000 Bern', source: 'contact', detail: 'Erika Beispiel' },
    { text: 'Bahnhof Beispielwil', source: 'used' },
  ]

  it('sucht unscharf im Ort und im Namen daneben', () => {
    expect(texts(suggestPlaces(places, 'sitz'))).toEqual(['Sitzungszimmer Nord'])
    expect(texts(suggestPlaces(places, 'erika'))).toEqual(['Musterweg 1, 3000 Bern'])
    expect(texts(suggestPlaces(places, 'bahn bei'))).toEqual(['Bahnhof Beispielwil'])
  })

  it('schlägt nichts vor ohne Eingabe und nichts, was schon genau so dasteht', () => {
    expect(suggestPlaces(places, '  ')).toEqual([])
    expect(suggestPlaces(places, 'Sitzungszimmer Nord')).toEqual([])
  })

  it('begrenzt die Zahl', () => {
    const many = Array.from(
      { length: 20 },
      (_, index): Place => ({
        text: `Saal ${index + 1}`,
        source: 'used',
      }),
    )

    expect(suggestPlaces(many, 'saal', 6)).toHaveLength(6)
  })
})

describe('Strasse ohne Hausnummer', () => {
  it('liest von geo.admin.ch die Raute als Platz für die Hausnummer', () => {
    const answer = { results: [{ attrs: { label: 'Musterweg # <b>3000 Bern</b>', num: 0 } }] }

    const [street] = parseSwisstopo(answer)

    expect(street).toEqual({ text: 'Musterweg #, 3000 Bern', source: 'swisstopo' })
    // «Musterweg » ist zehn Zeichen lang: Dort steht danach die Schreibmarke
    expect(houseNumberGap(street as Place)).toEqual({ text: 'Musterweg , 3000 Bern', caret: 10 })
  })

  it('kennt die Lücke auch am Ende und lässt alles andere, wie es ist', () => {
    expect(houseNumberGap({ text: 'Musterweg #', source: 'swisstopo' })).toEqual({
      text: 'Musterweg ',
      caret: 10,
    })
    expect(houseNumberGap({ text: 'Musterweg 1, 3000 Bern', source: 'swisstopo' })).toBeNull()
    // Nur geo.admin.ch schreibt so; anderswo gehört die Raute zum Ort
    expect(houseNumberGap({ text: 'Zimmer #, Haus 3', source: 'used' })).toBeNull()
    expect(houseNumberGap({ text: 'Raum #12', source: 'swisstopo' })).toBeNull()
  })
})

describe('Antworten der Dienste (K10.4)', () => {
  it('liest die Adressen von geo.admin.ch ohne Auszeichnung', () => {
    const answer = {
      results: [
        { attrs: { label: 'Musterweg 1 <b>3000 Bern</b>', origin: 'address' } },
        { attrs: { label: '<b>3000 Bern</b>', origin: 'zipcode' } },
        { attrs: { label: '<b>Beispielwil</b> (BE)', origin: 'gg25' } },
        { attrs: { origin: 'address' } },
      ],
    }

    expect(parseSwisstopo(answer)).toEqual([
      { text: 'Musterweg 1, 3000 Bern', source: 'swisstopo' },
      { text: '3000 Bern', source: 'swisstopo' },
      { text: 'Beispielwil (BE)', source: 'swisstopo' },
    ])
  })

  it('setzt die Orte von Photon aus Name, Strasse und Ort zusammen', () => {
    const answer = {
      features: [
        {
          properties: {
            name: 'Restaurant Beispiel',
            street: 'Marktgasse',
            housenumber: '7',
            postcode: '3000',
            city: 'Bern',
            country: 'Schweiz',
            countrycode: 'CH',
          },
        },
        {
          properties: {
            name: 'Beispielturm',
            city: 'Beispielstadt',
            country: 'Deutschland',
            countrycode: 'DE',
          },
        },
        {
          properties: { street: 'Seeweg', postcode: '8888', city: 'Musterdorf', countrycode: 'CH' },
        },
        { properties: {} },
      ],
    }

    expect(parsePhoton(answer)).toEqual([
      { text: 'Restaurant Beispiel, Marktgasse 7, 3000 Bern', source: 'osm' },
      { text: 'Beispielturm, Beispielstadt, Deutschland', source: 'osm' },
      { text: 'Seeweg, 8888 Musterdorf', source: 'osm' },
    ])
  })

  it('übersteht Antworten in fremder Form', () => {
    for (const answer of [null, 'x', {}, { results: 'x' }, { features: [null, 3] }]) {
      expect(parseSwisstopo(answer)).toEqual([])
      expect(parsePhoton(answer)).toEqual([])
    }
  })

  it('fragt beide Dienste mit der Eingabe und einer kleinen Zahl an Treffern', () => {
    const swisstopo = new URL(swisstopoUrl('Musterweg 1 Bern'))
    expect(swisstopo.origin + swisstopo.pathname).toBe(
      'https://api3.geo.admin.ch/rest/services/api/SearchServer',
    )
    expect(swisstopo.searchParams.get('searchText')).toBe('Musterweg 1 Bern')
    expect(swisstopo.searchParams.get('type')).toBe('locations')
    expect(swisstopo.searchParams.get('origins')).toBe('address,zipcode,gg25')
    expect(swisstopo.searchParams.get('limit')).toBe('5')

    const photon = new URL(photonUrl('Restaurant Beispiel'))
    expect(photon.origin + photon.pathname).toBe('https://photon.komoot.io/api/')
    expect(photon.searchParams.get('q')).toBe('Restaurant Beispiel')
    expect(photon.searchParams.get('lang')).toBe('de')
    expect(photon.searchParams.get('limit')).toBe('5')
  })

  it('fragt erst ab drei Zeichen', () => {
    expect(ONLINE_MIN_LENGTH).toBe(3)
  })
})

describe('Listen zusammenführen (K10.4)', () => {
  it('behält die Reihenfolge, nennt Gleiches einmal und begrenzt die Zahl', () => {
    const local: Place[] = [{ text: 'Musterweg 1, 3000 Bern', source: 'used' }]
    const online: Place[] = [
      { text: 'musterweg 1,  3000 bern', source: 'swisstopo' },
      { text: 'Musterweg 10, 3000 Bern', source: 'swisstopo' },
      { text: 'Musterweg 11, 3000 Bern', source: 'osm' },
    ]

    expect(mergePlaces([local, online], 2)).toEqual([
      { text: 'Musterweg 1, 3000 Bern', source: 'used' },
      { text: 'Musterweg 10, 3000 Bern', source: 'swisstopo' },
    ])
  })
})
