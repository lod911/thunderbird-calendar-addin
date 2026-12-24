import { describe, expect, it } from 'vitest'
import { htmlOfText, isFormatted } from './description'

describe('isFormatted', () => {
  it('nennt Absätze und Zeilenumbrüche unformatiert', () => {
    expect(isFormatted('')).toBe(false)
    expect(isFormatted('<p>Eins</p><p>Zwei<br>Drei</p>')).toBe(false)
    expect(isFormatted('<div>Eins</div><P>Zwei</P><br/>')).toBe(false)
  })

  it('erkennt Auszeichnung, Listen und Tabellen', () => {
    expect(isFormatted('<p>Mit <b>Nachdruck</b></p>')).toBe(true)
    expect(isFormatted('<ul><li>Punkt</li></ul>')).toBe(true)
    expect(isFormatted('<table><tr><td>A</td></tr></table>')).toBe(true)
    expect(isFormatted('<p><span style="font-weight: bold">Fett</span></p>')).toBe(true)
  })

  it('erkennt einen gestalteten Absatz', () => {
    expect(isFormatted('<p style="text-align: center">Mitte</p>')).toBe(true)
  })

  it('lässt sich von spitzen Klammern im Text nicht täuschen', () => {
    expect(isFormatted('<p>3 &lt; 4 und a &lt;b&gt;</p>')).toBe(false)
  })
})

describe('htmlOfText', () => {
  it('macht aus jeder Zeile einen Absatz', () => {
    expect(htmlOfText('Eins\nZwei')).toBe('<p>Eins</p><p>Zwei</p>')
  })

  it('hält leere Zeilen offen', () => {
    expect(htmlOfText('Eins\n\nDrei')).toBe('<p>Eins</p><p><br></p><p>Drei</p>')
  })

  it('schützt Zeichen, die HTML bedeuten', () => {
    expect(htmlOfText('a < b & "c"')).toBe('<p>a &lt; b &amp; "c"</p>')
  })

  it('kennt auch Zeilenenden von Windows und liefert für nichts nichts', () => {
    expect(htmlOfText('Eins\r\nZwei')).toBe('<p>Eins</p><p>Zwei</p>')
    expect(htmlOfText('')).toBe('')
  })
})
