// K4.1: einen Ort im Mailtext erkennen (V39, «Ort aus dem Text»). Alle Texte sind erfunden.
import { describe, expect, it } from 'vitest'
import { detectPlace } from './place'

describe('Ort im Mailtext', () => {
  it.each([
    ['Wir treffen uns bei uns im Büro an der Seestrasse 12.', 'Seestrasse 12'],
    ['Treffpunkt: Bahnhofstr. 5a, vor dem Eingang.', 'Bahnhofstr. 5a'],
    ['Kommen Sie an den Lindenweg 3 in Bern.', 'Lindenweg 3'],
    ['Wir sind am Marktplatz 7 zu finden.', 'Marktplatz 7'],
    ['Die Sitzung ist im Sitzungszimmer 2.', 'Sitzungszimmer 2'],
    ['Wir sind in Raum B12.', 'Raum B12'],
    ['The meeting is in Room 204.', 'Room 204'],
    ['Our office is at 12 Main Street, second floor.', '12 Main Street'],
    ['Visit us at 221 Old Mill Road.', '221 Old Mill Road'],
  ])('%s', (text, expected) => {
    expect(detectPlace(text)).toBe(expected)
  })

  it('nennt den ersten Ort im Text', () => {
    expect(detectPlace('Erst an der Seestrasse 12, danach im Sitzungszimmer 2.')).toBe(
      'Seestrasse 12',
    )
  })

  it.each([
    'Im Anhang erhalten Sie die Rechnung.',
    'Wir haben noch Raum für Verbesserungen.',
    'Ein Zimmer ist frei.',
    'Der Weg ist das Ziel, Punkt 3.',
    'Das kostet 12 Franken.',
    '',
  ])('findet keinen in: %s', (text) => {
    expect(detectPlace(text)).toBeNull()
  })

  it('übergeht Zitiertes', () => {
    expect(detectPlace('Einverstanden.\n\n> Wir treffen uns an der Seestrasse 12.')).toBeNull()
    expect(
      detectPlace('Ok.\n\nAm 5. Januar schrieb Marco Brunner:\nTreffpunkt Seestrasse 12.'),
    ).toBeNull()
  })
})
