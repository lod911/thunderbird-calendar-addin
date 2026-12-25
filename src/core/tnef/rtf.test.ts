import { describe, expect, it } from 'vitest'
import { packedRtf, plainRtf } from '../../../tests/support/tnef'
import { rtfToText, unpackRtf } from './rtf'

const bytes = (hex: string) =>
  Uint8Array.from(hex.split(/\s+/).filter(Boolean), (byte) => Number.parseInt(byte, 16))

describe('Verpackten formatierten Text auspacken (MS-OXRTFCP)', () => {
  // Das Beispiel aus der Beschreibung des Formats, Byte für Byte
  const example = bytes(`
    2d 00 00 00 2b 00 00 00 4c 5a 46 75 f1 c5 c7 a7
    03 00 0a 00 72 63 70 67 31 32 35 42 32 0a f3 20
    68 65 6c 09 00 20 62 77 05 b0 6c 64 7d 0a 80 0f
    a0`)

  it('packt das Beispiel der Formatbeschreibung aus', () => {
    expect(unpackRtf(example)).toBe('{\\rtf1\\ansi\\ansicpg1252\\pard hello world}\r\n')
  })

  it('packt aus, was die Testhilfe verpackt hat', () => {
    for (const text of ['', 'a', '12345678', '{\\rtf1 Grüsse aus Zürich\\par}', 'x'.repeat(5000)]) {
      expect(unpackRtf(packedRtf(text))).toBe(text)
    }
  })

  it('liest die unverpackte Art', () => {
    expect(unpackRtf(plainRtf('{\\rtf1 Hallo}'))).toBe('{\\rtf1 Hallo}')
  })

  it('liefert nichts bei unbekannter Art, zu kurzem Kopf oder abgeschnittenem Inhalt', () => {
    const unknown = example.slice()
    unknown[8] = 0x58

    expect(unpackRtf(unknown)).toBeNull()
    expect(unpackRtf(example.slice(0, 10))).toBeNull()
    expect(unpackRtf(new Uint8Array(0))).toBeNull()
    // Abgeschnitten: Was bis dahin lesbar war, zählt nicht als ganzer Text
    expect(unpackRtf(example.slice(0, 30))).toBeNull()
  })

  it('endet auch bei einem Verweis, der im Kreis läuft', () => {
    const endless = bytes('10 00 00 00 ff ff 00 00 4c 5a 46 75 00 00 00 00 ff 00 0f 00 0f')

    expect(unpackRtf(endless)).toBeNull()
  })
})

describe('Formatierten Text als reinen Text lesen', () => {
  it('liest Absätze, Zeilenwechsel und Tabulatoren', () => {
    const rtf =
      '{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}\\pard Hallo Ben\\par\\par Bis\\tab bald\\line Rita\\par}'

    expect(rtfToText(rtf)).toBe('Hallo Ben\n\nBis\tbald\nRita')
  })

  it('lässt Schriften, Farben, Vorlagen und Bilder weg', () => {
    const rtf =
      '{\\rtf1{\\fonttbl{\\f0\\fswiss Arial;}}{\\colortbl;\\red0\\green0\\blue0;}' +
      '{\\stylesheet{\\s0 Normal;}}{\\info{\\author Niemand}}{\\*\\generator Irgendwas;}' +
      'Text{\\pict\\wmetafile8 010203}{\\*\\htmltag64 <p>} bleibt}'

    expect(rtfToText(rtf)).toBe('Text bleibt')
  })

  it('liest Umlaute als Hexzahl im Zeichensatz des Textes und als Unicode', () => {
    expect(rtfToText("{\\rtf1\\ansi\\ansicpg1252 Gr\\'fcsse \\u8364?5 \\u-10179?\\u-8704?}")).toBe(
      'Grüsse €5 😀',
    )
    expect(rtfToText('{\\rtf1\\uc2 \\u228??hnlich}')).toBe('ähnlich')
  })

  it('liest maskierte Klammern, Striche und Anführungszeichen', () => {
    expect(rtfToText('{\\rtf1 a\\{b\\}c\\\\d \\endash  \\ldblquote x\\rdblquote \\~y}')).toBe(
      'a{b}c\\d – “x” y',
    )
  })

  it('übergeht Zeilenwechsel im Quelltext und binäre Stücke', () => {
    expect(rtfToText('{\\rtf1 ab\r\ncd{\\bin3 }{x}e}')).toBe('abcde')
  })

  it('räumt auf: keine Leerzeilen am Rand, höchstens eine dazwischen', () => {
    expect(rtfToText('{\\rtf1 \\par\\par A\\par\\par\\par\\par B \\par }')).toBe('A\n\nB')
  })

  it('endet bei jedem Inhalt', () => {
    expect(rtfToText('')).toBe('')
    expect(rtfToText('}}}{{{\\')).toBe('')
    expect(rtfToText("{\\rtf1 a\\'")).toBe('a')
    expect(rtfToText('{\\rtf1 a\\u')).toBe('a')
    expect(rtfToText('kein RTF')).toBe('kein RTF')
  })
})
