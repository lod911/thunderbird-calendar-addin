import { describe, expect, it } from 'vitest'
import { parseMailSections } from './mail-settings'

const select = {
  key: 'sendCheck',
  kind: 'select',
  label: 'Prüfung beim Senden',
  value: 'errors',
  options: [
    { value: 'errors', label: 'Nur bei schweren Problemen anhalten' },
    { value: 'off', label: 'Aus' },
  ],
}
const check = {
  key: 'replyHeader',
  kind: 'check',
  label: 'Antwortkopf wie in Outlook',
  value: true,
}

describe('Einstellungen von Linus-Mail, wie es sie über die Brücke beschreibt (K8.8)', () => {
  it('liest Abschnitte mit Auswahl und Haken', () => {
    const answer = {
      sections: [{ id: 'send', title: 'Antworten und Senden', fields: [check, select] }],
    }

    expect(parseMailSections(answer)).toEqual([
      { id: 'send', title: 'Antworten und Senden', fields: [check, select] },
    ])
  })

  it('behält den Hinweis unter einem Feld', () => {
    const field = { ...select, hint: 'Gilt ab der nächsten Mail.' }

    const [section] =
      parseMailSections({ sections: [{ id: 'a', title: 'A', fields: [field] }] }) ?? []

    expect(section?.fields[0]?.hint).toBe('Gilt ab der nächsten Mail.')
  })

  it('ist ohne Antwort oder ohne Abschnitte «nicht vorhanden»', () => {
    expect(parseMailSections(null)).toBeNull()
    expect(parseMailSections({ version: '2.2.2' })).toBeNull()
    expect(parseMailSections({ sections: 'viele' })).toBeNull()
    expect(parseMailSections({ sections: [] })).toBeNull()
  })

  it('lässt weg, was es nicht zeichnen kann', () => {
    const answer = {
      sections: [
        {
          id: 'a',
          title: 'A',
          fields: [
            check,
            { key: 'farbe', kind: 'color', label: 'Farbe', value: '#fff' },
            { key: 'x', kind: 'select', label: 'Ohne Wahl', value: 'a' },
            {
              key: 'y',
              kind: 'select',
              label: 'Falsche Wahl',
              value: 'a',
              options: [{ value: 1 }],
            },
            { key: 'z', kind: 'check', label: 'Kein Haken', value: 'ja' },
            { kind: 'check', label: 'Ohne Namen', value: true },
            null,
          ],
        },
        { id: 'leer', title: 'Leer', fields: [] },
        { title: 'Ohne Kennung', fields: [check] },
        'kein Abschnitt',
      ],
    }

    expect(parseMailSections(answer)).toEqual([{ id: 'a', title: 'A', fields: [check] }])
  })
})
