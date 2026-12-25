import { describe, expect, it } from 'vitest'
import { fold, RANK, rankQuery, rankText, sortedByRank } from './fuzzy'

describe('Unscharfe Suche: ein Wort', () => {
  it('faltet Gross und Klein, Umlaute und Akzente', () => {
    expect(fold('Übersicht Café')).toBe('ubersicht cafe')
  })

  it('stuft ab: gleich, Anfang, Wortanfang, enthalten, Anfangsbuchstaben, Zeichen der Reihe nach', () => {
    expect(rankText('Woche', 'woche')).toBe(RANK.equal)
    expect(rankText('Wochenansicht', 'woche')).toBe(RANK.startsWith)
    expect(rankText('Neue Woche', 'woche')).toBe(RANK.wordStartsWith)
    expect(rankText('Arbeitswoche', 'woche')).toBe(RANK.contains)
    expect(rankText('Zeit finden: Datumsformat', 'zfd')).toBe(RANK.acronym)
    const loose = rankText('Startansicht', 'stans')
    expect(loose).toBeGreaterThan(RANK.none)
    expect(loose).toBeLessThan(RANK.acronym)
  })

  it('findet nichts, wenn ein Zeichen fehlt oder die Reihenfolge nicht stimmt', () => {
    expect(rankText('Woche', 'wochx')).toBe(RANK.none)
    expect(rankText('Woche', 'ehcow')).toBe(RANK.none)
  })

  it('zieht bei losen Treffern die enger beieinander liegenden Zeichen vor', () => {
    expect(rankText('Startansicht', 'strt')).toBeGreaterThan(rankText('Startansicht', 'stht'))
  })

  it('nimmt keine Zufallstreffer: Die Zeichen dürfen nicht weit auseinander liegen', () => {
    expect(rankText('Verschieben: nächste Woche', 'in')).toBe(RANK.none)
    expect(rankText('Verschieben: in 3 Tagen', 'vsch')).toBeGreaterThan(RANK.none)
  })

  it('misst die engste Stelle, nicht die erste', () => {
    expect(rankText('Start: Startansicht', 'stans')).toBe(rankText('Startansicht', 'stans'))
  })

  it('findet mit leerer Suche alles', () => {
    expect(rankText('Woche', '  ')).toBe(RANK.equal)
  })

  it('sieht über Tippfehler bei Umlauten hinweg', () => {
    expect(rankText('Rückgängig', 'ruckgangig')).toBe(RANK.equal)
    expect(rankText('Einstellungen', 'EINST')).toBe(RANK.startsWith)
  })
})

describe('Unscharfe Suche: mehrere Wörter und mehrere Texte', () => {
  it('verlangt jedes Wort, in beliebiger Reihenfolge und in irgendeinem der Texte', () => {
    expect(rankQuery(['Datumsformat der Tabelle', 'Zeit finden'], 'zeit datum')).toBeGreaterThan(0)
    expect(rankQuery(['Datumsformat der Tabelle', 'Zeit finden'], 'datum zeit')).toBeGreaterThan(0)
    expect(rankQuery(['Datumsformat der Tabelle', 'Zeit finden'], 'zeit xyz')).toBe(0)
  })

  it('zählt je Wort den besten Text', () => {
    const exact = rankQuery(['Startansicht'], 'startansicht')
    const start = rankQuery(['Startansicht', 'Allgemein'], 'start')
    expect(exact).toBeGreaterThan(start)
  })

  it('ordnet die besten Treffer zuoberst und lässt weg, was nicht passt', () => {
    const list = ['Arbeitswoche', 'Monat', 'Woche', 'Neue Woche', 'Wochenansicht']
    expect(sortedByRank(list, 'woche', (text) => [text])).toEqual([
      'Woche',
      'Wochenansicht',
      'Neue Woche',
      'Arbeitswoche',
    ])
  })

  it('behält bei gleichem Rang und bei leerer Suche die Reihenfolge der Liste', () => {
    const list = ['Neue Aufgabe', 'Neuer Termin', 'Gehe zu']
    expect(sortedByRank(list, '', (text) => [text])).toEqual(list)
    expect(sortedByRank(list, 'neu', (text) => [text])).toEqual(['Neue Aufgabe', 'Neuer Termin'])
  })
})
