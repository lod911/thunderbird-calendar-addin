import { describe, expect, it } from 'vitest'
import { rankQuery } from './fuzzy'
import { matchRanges } from './highlight'

/** Die hervorgehobenen Stücke des Textes */
const marked = (text: string, query: string) =>
  matchRanges(text, query).map(([from, to]) => text.slice(from, to))

describe('Fundstellen der Suche hervorheben (K9.6)', () => {
  it('markiert ein zusammenhängendes Suchwort an jeder Stelle, ohne auf Gross und Klein zu achten', () => {
    expect(marked('Startansicht', 'start')).toEqual(['Start'])
    expect(marked('Startbereich beim Start', 'START')).toEqual(['Start', 'Start'])
    expect(matchRanges('Startansicht', 'ansicht')).toEqual([[5, 12]])
  })

  it('achtet nicht auf Umlaute und Akzente; markiert wird der Buchstabe, wie er dasteht', () => {
    expect(marked('Überfällig', 'uber')).toEqual(['Über'])
    expect(marked('Überfällig', 'fall')).toEqual(['fäll'])
    expect(marked('Café Zürich', 'cafe zurich')).toEqual(['Café', 'Zürich'])
  })

  it('markiert bei Anfangsbuchstaben die Anfänge der Wörter', () => {
    expect(marked('Allen antworten', 'aa')).toEqual(['A', 'a'])
    expect(marked('Mit Server synchronisieren', 'mss')).toEqual(['M', 'S', 's'])
  })

  it('markiert bei losen Treffern die Zeichen der kürzesten Strecke', () => {
    expect(marked('Weiterleiten', 'weitl')).toEqual(['Weit', 'l'])
  })

  it('markiert jedes Wort der Suche für sich und legt Angrenzendes zusammen', () => {
    expect(marked('Heutiger Tag: eigene Farbe', 'tag farbe')).toEqual(['Tag', 'Farbe'])
    expect(marked('Startansicht', 'start ansicht')).toEqual(['Startansicht'])
    // Ein Wort, das hier nicht vorkommt, stört die anderen nicht
    expect(marked('Heutiger Tag: eigene Farbe', 'farbe kalender')).toEqual(['Farbe'])
  })

  it('markiert nichts ohne Suche und ohne Treffer', () => {
    expect(matchRanges('Startansicht', '')).toEqual([])
    expect(matchRanges('Startansicht', '   ')).toEqual([])
    expect(matchRanges('Startansicht', 'xyz')).toEqual([])
  })

  it('markiert genau dann etwas, wenn die Suche den Text auch findet', () => {
    const texts = ['Startansicht', 'Allen antworten', 'Weiterleiten', 'Überfällig', 'Löschen']
    for (const text of texts) {
      for (const query of ['st', 'aa', 'weitl', 'wtl', 'uber', 'losch', 'q']) {
        expect(matchRanges(text, query).length > 0, `${text} / ${query}`).toBe(
          rankQuery([text], query) > 0,
        )
      }
    }
  })
})
