import { describe, expect, it } from 'vitest'
import { t } from '../../../tests/support/texts'
import { atMinutes } from '../time/days'
import type { Slot } from './slots'
import {
  TABLE_DATE_FORMATS,
  tableDate,
  tableDateChoices,
  tableHtml,
  tableRows,
  tableText,
  withTable,
} from './table'

const day = (date: number) => new Date(2027, 0, date).getTime()
const slot = (date: number, from: number, to: number): Slot => ({
  startMs: atMinutes(day(date), from),
  endMs: atMinutes(day(date), to),
})

describe('Datumsformat der Tabelle (V156)', () => {
  const monday = new Date(2027, 11, 27).getTime()

  it('kennt fünf Formate; das erste ist der Standard', () => {
    expect(TABLE_DATE_FORMATS.map((format) => tableDate(monday, format))).toEqual([
      'Mo. 27. Dezember 2027',
      'Montag, 27. Dezember 2027',
      'Montag, 27.12.2027',
      'Mo. 27.12.2027',
      '27.12.2027',
    ])
  })

  it('schreibt Tag und Monat in Ziffern immer zweistellig', () => {
    expect(tableDate(new Date(2027, 2, 5).getTime(), 'numeric')).toBe('05.03.2027')
    expect(tableDate(new Date(2027, 2, 5).getTime(), 'shortNumeric')).toBe('Fr. 05.03.2027')
  })

  it('zeigt in der Auswahl der Einstellungen den heutigen Tag als Beispiel', () => {
    expect(tableDateChoices(day(12))).toEqual([
      { value: 'shortMonth', label: 'Di. 12. Januar 2027' },
      { value: 'longDay', label: 'Dienstag, 12. Januar 2027' },
      { value: 'longNumeric', label: 'Dienstag, 12.01.2027' },
      { value: 'shortNumeric', label: 'Di. 12.01.2027' },
      { value: 'numeric', label: '12.01.2027' },
    ])
  })
})

describe('Zeilen der Tabelle (V154)', () => {
  it('nennt je Vorschlag Datum und Zeit mit «Uhr», nach Zeit sortiert', () => {
    const rows = tableRows([slot(19, 780, 825), slot(18, 600, 660)], 'shortMonth', t)

    expect(rows).toEqual([
      { date: 'Mo. 18. Januar 2027', time: '10:00–11:00 Uhr' },
      { date: 'Di. 19. Januar 2027', time: '13:00–13:45 Uhr' },
    ])
  })

  it('folgt dem gewählten Datumsformat', () => {
    expect(tableRows([slot(18, 600, 660)], 'numeric', t)).toEqual([
      { date: '18.01.2027', time: '10:00–11:00 Uhr' },
    ])
  })
})

describe('Nur Startzeit, nur Datum, Liste (K13.4, K13.5)', () => {
  const range = slot(18, 600, 660)
  const start: Slot = { ...slot(19, 780, 825), shape: 'start' }
  const date: Slot = { ...slot(20, 480, 1020), shape: 'date' }

  it('schreibt jeden Vorschlag in seiner eigenen Form', () => {
    expect(tableRows([range, start, date], 'shortMonth', t)).toEqual([
      { date: 'Mo. 18. Januar 2027', time: '10:00–11:00 Uhr' },
      { date: 'Di. 19. Januar 2027', time: '13:00 Uhr' },
      { date: 'Mi. 20. Januar 2027', time: '' },
    ])
    expect(tableText([start, date], 'shortMonth', t, { withIntro: false })).toBe(
      'Di. 19. Januar 2027, 13:00 Uhr\nMi. 20. Januar 2027',
    )
  })

  it('lässt die Spalte «Zeit» weg, wenn kein Vorschlag eine Uhrzeit nennt', () => {
    expect(tableHtml([date], 'shortMonth', t)).not.toContain('>Zeit<')
    expect(tableHtml([start, date], 'shortMonth', t)).toContain('>Zeit<')
  })

  it('gibt die Vorschläge auf Wunsch als Liste aus', () => {
    const options = { output: 'list' } as const
    expect(tableHtml([range, date], 'shortMonth', t, options)).toBe(
      '<p>Folgende Zeiten wären bei mir möglich:</p>' +
        '<ul><li>Mo. 18. Januar 2027, 10:00–11:00 Uhr</li><li>Mi. 20. Januar 2027</li></ul>',
    )
    expect(tableText([range, date], 'shortMonth', t, options)).toBe(
      'Folgende Zeiten wären bei mir möglich:\n\n' +
        '- Mo. 18. Januar 2027, 10:00–11:00 Uhr\n- Mi. 20. Januar 2027',
    )
  })

  it('lässt zum Kopieren den Satz weg', () => {
    const copied = tableHtml([range], 'shortMonth', t, { withIntro: false })
    expect(copied.startsWith('<table')).toBe(true)
    expect(tableText([range], 'shortMonth', t, { withIntro: false })).toBe(
      'Mo. 18. Januar 2027, 10:00–11:00 Uhr',
    )
  })
})

describe('Tabelle als HTML (V154)', () => {
  const html = tableHtml([slot(18, 600, 660), slot(19, 780, 825)], 'shortMonth', t)

  it('beginnt mit dem Satz, ohne Anrede und ohne Gruss', () => {
    expect(html.startsWith('<p>Folgende Zeiten wären bei mir möglich:</p><table')).toBe(true)
    expect(html.endsWith('</table>')).toBe(true)
    expect(html).not.toContain('Guten Tag')
    expect(html).not.toContain('Grüsse')
  })

  it('hat die Spalten «Datum» und «Zeit» und je Vorschlag eine Zeile', () => {
    const cells = [...html.matchAll(/<(th|td)[^>]*>([^<]*)</g)].map((match) => match[2])

    expect(cells).toEqual([
      'Datum',
      'Zeit',
      'Mo. 18. Januar 2027',
      '10:00–11:00 Uhr',
      'Di. 19. Januar 2027',
      '13:00–13:45 Uhr',
    ])
  })

  it('bringt Rahmen und Abstände selbst mit, damit jedes Mailprogramm eine Tabelle zeigt', () => {
    expect(html).toContain('border-collapse:collapse')
    expect(html).toMatch(/<td style="[^"]*border:1px solid[^"]*padding:/)
    expect(html).not.toContain('class=')
  })
})

describe('Zeiten als reiner Text (V154)', () => {
  it('schreibt je Vorschlag eine Zeile mit Datum und Zeit', () => {
    expect(tableText([slot(19, 780, 825), slot(18, 600, 660)], 'shortMonth', t)).toBe(
      [
        'Folgende Zeiten wären bei mir möglich:',
        '',
        'Mo. 18. Januar 2027, 10:00–11:00 Uhr',
        'Di. 19. Januar 2027, 13:00–13:45 Uhr',
      ].join('\n'),
    )
  })
})

describe('Tabelle über dem Zitat einer Antwort (V154)', () => {
  const table = { html: '<p>Satz</p><table></table>', text: 'Satz\n\nZeile' }

  it('setzt die Tabelle an den Anfang des Textes; Zitat und Signatur bleiben', () => {
    const body =
      '<html><head><meta charset="UTF-8"></head><body text="#000000"><p><br></p>' +
      '<div class="moz-cite-prefix">Am 10.01.27 schrieb Rita:</div>' +
      '<blockquote type="cite">Hallo</blockquote><div class="moz-signature">-- <br>Ben</div>' +
      '</body></html>'

    expect(withTable({ isPlainText: false, body, plainTextBody: '' }, table)).toEqual({
      body:
        '<html><head><meta charset="UTF-8"></head><body text="#000000">' +
        '<p>Satz</p><table></table><p><br></p>' +
        '<div class="moz-cite-prefix">Am 10.01.27 schrieb Rita:</div>' +
        '<blockquote type="cite">Hallo</blockquote><div class="moz-signature">-- <br>Ben</div>' +
        '</body></html>',
    })
  })

  it('setzt bei reinem Text die Zeilen vor das Zitat', () => {
    const details = {
      isPlainText: true,
      body: '',
      plainTextBody: '\nAm 10.01.27 schrieb Rita:\n> Hallo\n',
    }

    expect(withTable(details, table)).toEqual({
      plainTextBody: 'Satz\n\nZeile\n\nAm 10.01.27 schrieb Rita:\n> Hallo\n',
    })
  })

  it('meldet, wenn sich der Anfang des Textes nicht finden lässt', () => {
    expect(
      withTable({ isPlainText: false, body: '<p>ohne Rumpf</p>', plainTextBody: '' }, table),
    ).toBe(null)
  })
})
