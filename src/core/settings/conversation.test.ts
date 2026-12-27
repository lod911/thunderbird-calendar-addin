import { describe, expect, it } from 'vitest'
import { isSibling, parseSiblingSettings, SIBLINGS } from './conversation'

const MAIL = 'mail-addin@lod911'
const VIEWER = 'mail-viewer-addin@lod911'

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
const color = { key: 'mark', kind: 'color', label: 'Farbe der Markierung', value: '#ffe08a' }

const answerWith = (...fields: unknown[]) => ({
  name: 'Linus-Mail-Viewer',
  sections: [{ id: 'a', title: 'A', fields }],
})
const fieldsOf = (...fields: unknown[]) =>
  parseSiblingSettings(VIEWER, answerWith(...fields))?.sections[0]?.fields ?? []

describe('Einstellungs-Gespräch: was ein Geschwister-Add-in über seine Einstellungen sagt', () => {
  it('liest Abschnitte mit Auswahl und Haken', () => {
    const answer = {
      name: 'Linus-Editor',
      sections: [{ id: 'send', title: 'Antworten und Senden', fields: [check, select] }],
    }

    expect(parseSiblingSettings(MAIL, answer)).toEqual({
      addonId: MAIL,
      name: 'Linus-Editor',
      sections: [{ id: 'send', title: 'Antworten und Senden', fields: [check, select] }],
    })
  })

  it('nimmt für eine Antwort ohne Namen den bekannten Namen zur Kennung (Linus-Mail bis 2.2.5)', () => {
    const answer = { sections: [{ id: 'a', title: 'A', fields: [check] }] }

    expect(parseSiblingSettings(MAIL, answer)?.name).toBe('Linus-Editor')
    expect(parseSiblingSettings(VIEWER, { ...answer, name: '  ' })?.name).toBe('Linus-Mail-Viewer')
    expect(parseSiblingSettings(VIEWER, { ...answer, name: 7 })?.name).toBe('Linus-Mail-Viewer')
  })

  it('zeigt den Namen, den das Add-in selbst nennt', () => {
    const answer = {
      name: ' Linus-Betrachter ',
      sections: [{ id: 'a', title: 'A', fields: [check] }],
    }

    expect(parseSiblingSettings(VIEWER, answer)?.name).toBe('Linus-Betrachter')
  })

  it('behält den Hinweis unter einem Feld', () => {
    expect(fieldsOf({ ...select, hint: 'Gilt ab der nächsten Mail.' })).toEqual([
      { ...select, hint: 'Gilt ab der nächsten Mail.' },
    ])
  })

  it('behält die Einzelheiten für den Tooltip; anderes als Text fällt weg', () => {
    expect(fieldsOf({ ...select, tip: 'Mo bis So: die Kalenderwoche.' })).toEqual([
      { ...select, tip: 'Mo bis So: die Kalenderwoche.' },
    ])
    expect(fieldsOf({ ...select, tip: 7 })).toEqual([select])
  })

  it('liest ein Farbfeld; ohne Wert gilt die Vorgabe', () => {
    expect(fieldsOf(color, { ...color, key: 'frei', value: '' })).toEqual([
      color,
      { ...color, key: 'frei', value: '' },
    ])
  })

  it('schreibt eine Farbe klein, wie das Farbfeld des Browsers sie verlangt', () => {
    expect(fieldsOf({ ...color, value: '#FFE08A' })).toEqual([color])
  })

  it('lässt ein Farbfeld weg, dessen Wert keine Farbe ist', () => {
    expect(
      fieldsOf(
        check,
        { ...color, value: '#fff' },
        { ...color, value: 'red' },
        { ...color, value: null },
      ),
    ).toEqual([check])
  })

  it('merkt sich, dass ein Feld gesperrt ist; alles andere als «ja» sperrt nicht', () => {
    expect(
      fieldsOf(
        { ...check, disabled: true, hint: 'Gesperrt in dieser Version.' },
        { ...select, disabled: 'nein' },
        { ...color, disabled: false },
      ),
    ).toEqual([{ ...check, disabled: true, hint: 'Gesperrt in dieser Version.' }, select, color])
  })

  it('ist ohne Antwort oder ohne Liste von Abschnitten «nicht vorhanden»', () => {
    expect(parseSiblingSettings(MAIL, null)).toBeNull()
    expect(parseSiblingSettings(MAIL, undefined)).toBeNull()
    expect(parseSiblingSettings(MAIL, 'ja')).toBeNull()
    expect(parseSiblingSettings(MAIL, { version: '2.2.2' })).toBeNull()
    expect(parseSiblingSettings(MAIL, { sections: 'viele' })).toBeNull()
  })

  it('ist auch ohne Einstellungen da: Seine Gruppe zeigt dann nur «Über»', () => {
    expect(parseSiblingSettings(MAIL, { sections: [] })).toEqual({
      addonId: MAIL,
      name: 'Linus-Editor',
      sections: [],
    })
  })

  it('lässt weg, was es nicht zeichnen kann', () => {
    const answer = {
      sections: [
        {
          id: 'a',
          title: 'A',
          fields: [
            check,
            { key: 'neu', kind: 'slider', label: 'Eine Feldart von morgen', value: 3 },
            { key: 'x', kind: 'select', label: 'Ohne Wahl', value: 'a' },
            {
              key: 'y',
              kind: 'select',
              label: 'Falsche Wahl',
              value: 'a',
              options: [{ value: 1 }],
            },
            { key: 'n', kind: 'select', label: 'Zahl statt Text', value: 3, options: [] },
            {
              key: 'w',
              kind: 'select',
              label: 'Wert fehlt in der Auswahl',
              value: 'a',
              options: [{ value: 'b', label: 'B' }],
            },
            { key: 'z', kind: 'check', label: 'Kein Haken', value: 'ja' },
            { kind: 'check', label: 'Ohne Namen', value: true },
            null,
          ],
        },
        { id: 'leer', title: 'Leer', fields: [] },
        { id: 'nur-unbekanntes', title: 'Morgen', fields: [{ key: 'k', kind: 'slider' }] },
        { title: 'Ohne Kennung', fields: [check] },
        'kein Abschnitt',
      ],
    }

    expect(parseSiblingSettings(MAIL, answer)?.sections).toEqual([
      { id: 'a', title: 'A', fields: [check] },
    ])
  })

  it('nimmt von zwei Feldern mit demselben Schlüssel nur das erste, auch über Abschnitte hinweg', () => {
    const answer = {
      sections: [
        { id: 'a', title: 'A', fields: [check, { ...check, label: 'Nochmals' }] },
        { id: 'b', title: 'B', fields: [{ ...select, key: check.key }, select] },
        { id: 'a', title: 'Abschnitt mit schon vergebener Kennung', fields: [color] },
      ],
    }

    expect(parseSiblingSettings(MAIL, answer)?.sections).toEqual([
      { id: 'a', title: 'A', fields: [check] },
      { id: 'b', title: 'B', fields: [select] },
    ])
  })

  it('gibt nichts weiter, was nicht zum Vertrag gehört', () => {
    const [field] = fieldsOf({
      ...check,
      onClick: 'alert(1)',
      options: [{ value: 'a', label: 'A' }],
    })

    expect(field).toEqual(check)
  })
})

describe('Einstellungs-Gespräch: wer mitreden darf', () => {
  it('kennt die drei anderen Linus-Add-ins in fester Reihenfolge, sich selbst nicht', () => {
    expect(SIBLINGS.map(({ id }) => id)).toEqual([
      'mail-addin@lod911',
      'mail-viewer-addin@lod911',
      'search-addin@lod911',
    ])
    expect(isSibling('calendar-addin@lod911')).toBe(false)
  })

  it('erkennt ein Geschwister-Add-in an seiner Kennung', () => {
    expect(isSibling(VIEWER)).toBe(true)
    expect(isSibling('search-addin@lod911')).toBe(true)
    expect(isSibling('fremd@example.com')).toBe(false)
    expect(isSibling(undefined)).toBe(false)
  })

  it('liest von einer fremden Kennung nichts, auch wenn die Antwort stimmt', () => {
    const answer = { name: 'Fremd', sections: [{ id: 'a', title: 'A', fields: [check] }] }

    expect(parseSiblingSettings('fremd@example.com', answer)).toBeNull()
    expect(parseSiblingSettings('calendar-addin@lod911', answer)).toBeNull()
  })
})
