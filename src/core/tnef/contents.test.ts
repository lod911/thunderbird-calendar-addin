import { describe, expect, it } from 'vitest'
import { attachment, fileAttachment, PT, prop, tnefFile } from '../../../tests/support/tnef'
import { containedFiles, winmailNote } from './contents'
import { readTnef, type TnefFile } from './tnef'
import { tnefFile as writeTnef } from './write'

const read = (bytes: Uint8Array): TnefFile => {
  const file = readTnef(bytes)
  if (!file) throw new Error('Datei nicht gelesen')
  return file
}

describe('Was ein winmail.dat ohne Einladung enthält (K8.10)', () => {
  it('nennt die Dateien mit ihrem langen Namen, in der Reihenfolge der Datei', () => {
    const file = read(
      tnefFile({
        messageClass: 'IPM.Microsoft Mail.Note',
        extra: [
          ...fileAttachment('Protokoll 2026.pdf', { short: 'PROTOK~1.PDF' }),
          ...fileAttachment('Bilanz.pdf'),
        ],
      }),
    )

    expect(containedFiles(file)).toEqual(['Protokoll 2026.pdf', 'Bilanz.pdf'])
  })

  it('nimmt sonst den kurzen Namen, den Titel der Zeile oder den Anzeigenamen', () => {
    const file = read(
      tnefFile({
        extra: [
          ...fileAttachment('', { short: 'LISTE.XLS' }),
          ...attachment('alt.doc', 20),
          ...fileAttachment('', { display: 'Skizze' }),
        ],
      }),
    )

    expect(containedFiles(file)).toEqual(['LISTE.XLS', 'alt.doc', 'Skizze'])
  })

  it('zählt Bilder im Text nicht mit, namenlose Dateien aber schon', () => {
    const file = read(
      tnefFile({
        extra: [
          ...fileAttachment('logo.png', { hidden: true }),
          ...fileAttachment(''),
          ...fileAttachment('Offerte.pdf'),
        ],
      }),
    )

    expect(containedFiles(file)).toEqual(['', 'Offerte.pdf'])
  })

  it('nennt eine eingebettete Nachricht mit ihrem Titel', () => {
    const file = read(
      writeTnef({
        messageClass: 'IPM.Note',
        embedded: [{ title: 'Weitergeleitet', message: { messageClass: 'IPM.Note' } }],
      }),
    )

    expect(containedFiles(file)).toEqual(['Weitergeleitet'])
  })

  it('findet nichts, wo nur der gestaltete Text drin ist', () => {
    expect(containedFiles(read(tnefFile({ props: [prop(PT.unicode, 0x0037, 'Hallo')] })))).toEqual(
      [],
    )
  })
})

describe('Der Hinweis in der Mail (K8.10)', () => {
  const t = (key: string, ...values: (string | number)[]) => [key, ...values].join('|')

  it('sagt ohne Dateien, dass nur die Gestaltung des Texts darin steckt', () => {
    expect(winmailNote([], t)).toBe('cardWinmailPlain')
  })

  it('nennt eine Datei', () => {
    expect(winmailNote(['Bilanz.pdf'], t)).toBe('cardWinmailFile|«Bilanz.pdf»')
  })

  it('nennt mehrere Dateien mit ihrer Zahl', () => {
    expect(winmailNote(['a.pdf', 'b.pdf', 'c.pdf'], t)).toBe(
      'cardWinmailFiles|3|«a.pdf», «b.pdf», «c.pdf»',
    )
  })

  it('nennt höchstens fünf Namen und zählt den Rest', () => {
    const names = ['1.pdf', '2.pdf', '3.pdf', '4.pdf', '5.pdf', '6.pdf', '7.pdf']

    expect(winmailNote(names, t)).toBe(
      'cardWinmailFiles|7|«1.pdf», «2.pdf», «3.pdf», «4.pdf», «5.pdf» cardWinmailMore|2',
    )
  })

  it('schreibt für eine Datei ohne Namen «ohne Namen»', () => {
    expect(winmailNote(['', 'b.pdf'], t)).toBe('cardWinmailFiles|2|cardWinmailUnnamed, «b.pdf»')
  })
})
