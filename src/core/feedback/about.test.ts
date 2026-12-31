import { describe, expect, it } from 'vitest'
import { type AboutMessage, WriteLog, withAdded, withoutOvertaken, withoutUndo } from './about'

interface Message extends AboutMessage {
  text: string
}
const undo = () => {}
const done = (text: string, ...about: string[]): Message => ({ text, about, isError: false, undo })
const failed = (text: string, ...about: string[]): Message => ({ text, about, isError: true })
const texts = (shown: Message[]) => shown.map(({ text }) => text)
const undoable = (shown: Message[]) => texts(shown.filter((message) => message.undo))

describe('«Rückgängig» gilt nur, solange nichts Späteres denselben Eintrag berührt', () => {
  it('nimmt den Knopf weg, wenn eine spätere Aktion denselben Eintrag berührt', () => {
    const shown = withoutUndo([done('Verschoben', 'sitzung')], ['sitzung'])

    expect(texts(shown)).toEqual(['Verschoben'])
    expect(undoable(shown)).toEqual([])
  })

  it('lässt den Knopf stehen, wenn die spätere Aktion andere Einträge betrifft', () => {
    const before = [done('Verschoben', 'sitzung')]

    const shown = withoutUndo(before, ['kunde'])

    expect(undoable(shown)).toEqual(['Verschoben'])
    // Unberührtes bleibt dasselbe Objekt: Nichts wird deswegen neu gezeichnet
    expect(shown[0]).toBe(before[0])
  })

  it('nimmt den Knopf einer Gruppe weg, sobald einer ihrer Einträge berührt wird', () => {
    expect(undoable(withoutUndo([done('Alle gelöscht', 'a', 'b', 'c')], ['b']))).toEqual([])
  })

  it('erkennt einen umgezogenen Eintrag an der alten und an der neuen Kennung', () => {
    const moved = done('Umgezogen', 'alt', 'neu')

    expect(undoable(withoutUndo([moved], ['alt']))).toEqual([])
    expect(undoable(withoutUndo([moved], ['neu']))).toEqual([])
  })

  it('nimmt den Knopf auch, wenn erst die gelungene Meldung vom Berühren erfährt', () => {
    const shown = withAdded([done('Um 1 Stunde', 'sitzung')], done('Auf morgen', 'sitzung'))

    expect(texts(shown)).toEqual(['Auf morgen', 'Um 1 Stunde'])
    expect(undoable(shown)).toEqual(['Auf morgen'])
  })
})

describe('Was eine fremde Aktion berührt, während die eigene noch schreibt', () => {
  /** Schreibt wie der Speicher: Er meldet die Einträge, bevor er auf Thunderbird wartet */
  const writing = (log: WriteLog, ...keys: string[]) => {
    log.note(keys)
    return Promise.resolve()
  }

  it('ist nichts, solange nur die eigene Aktion schreibt, auch zweimal an derselben Serie', async () => {
    const log = new WriteLog()
    await writing(log, 'serie')
    const own = log.track(['serie'])
    await own.run(['serie'], () => writing(log, 'serie'))
    await own.run(['serie'], () => writing(log, 'serie'))

    expect(own.overtaken()).toEqual([])
  })

  it('gilt als überholt, wenn es nach dem eigenen Schreiben berührt wird', async () => {
    const log = new WriteLog()
    const own = log.track(['a', 'b'])
    await own.run(['a'], () => writing(log, 'a'))
    await writing(log, 'a')
    await own.run(['b'], () => writing(log, 'b'))
    await writing(log, 'fremd')

    expect(own.overtaken()).toEqual(['a'])
  })

  it('gilt auch unter der neuen Kennung als überholt', async () => {
    const log = new WriteLog()
    const own = log.track(['alt'])
    await own.run(['alt'], () => writing(log, 'alt'))
    own.follow('neu')
    expect(own.overtaken()).toEqual([])
    await writing(log, 'neu')

    expect(own.overtaken()).toEqual(['neu'])
  })

  it('bleibt überholt, wenn die eigene Aktion danach noch einmal daran schreibt', async () => {
    const log = new WriteLog()
    const own = log.track(['a'])
    await writing(log, 'a')
    await own.run(['a'], () => writing(log, 'a'))

    expect(own.overtaken()).toEqual(['a'])
  })

  it('nimmt nur der Meldung der älteren Aktion «Rückgängig», nicht jener der Bearbeitung', () => {
    const group = withoutOvertaken(done('Gruppe umgezogen', 'a', 'b'), ['a'])
    const shown = withAdded([done('A bearbeitet', 'a')], group)

    expect(texts(shown)).toEqual(['Gruppe umgezogen', 'A bearbeitet'])
    expect(undoable(shown)).toEqual(['A bearbeitet'])
  })

  it('lässt den neueren Fehler zum überholten Eintrag stehen', () => {
    const group = withoutOvertaken(done('Gruppe umgezogen', 'a', 'b'), ['a'])

    expect(texts(withAdded([failed('A nicht gespeichert', 'a')], group))).toEqual([
      'Gruppe umgezogen',
      'A nicht gespeichert',
    ])
  })

  it('lässt eine Meldung ohne Überholtes, wie sie ist', () => {
    const message = done('Verschoben', 'a')

    expect(withoutOvertaken(message, [])).toBe(message)
  })
})

describe('Eine neue Meldung ersetzt den früheren Fehler zum selben Vorgang', () => {
  it('entfernt den Fehler, wenn das Speichern danach gelingt', () => {
    expect(
      texts(withAdded([failed('Nicht gespeichert', 'sitzung')], done('Gespeichert', 'sitzung'))),
    ).toEqual(['Gespeichert'])
  })

  it('entfernt den Fehler, wenn derselbe Vorgang noch einmal scheitert', () => {
    expect(
      texts(withAdded([failed('Erster Fehler', 'sitzung')], failed('Zweiter', 'sitzung'))),
    ).toEqual(['Zweiter'])
  })

  it('lässt Fehler zu anderem und Fehler ohne Bezug stehen', () => {
    const shown = [failed('Zu anderem', 'kunde'), failed('Ohne Bezug')]

    expect(texts(withAdded(shown, done('Gespeichert', 'sitzung')))).toEqual([
      'Gespeichert',
      'Zu anderem',
      'Ohne Bezug',
    ])
  })

  it('lässt einen Fehler zu mehreren Einträgen stehen, bis jeder erledigt ist', () => {
    const one = withAdded([failed('2 nicht gespeichert', 'a', 'b')], done('A', 'a'))
    expect(texts(one)).toEqual(['A', '2 nicht gespeichert'])

    expect(texts(withAdded(one, done('B', 'b')))).toEqual(['B', 'A'])
  })

  it('lässt gewöhnliche und bleibende Meldungen zum selben Eintrag stehen', () => {
    const kept: Message = { ...failed('Angefangen', 'sitzung'), keep: {} }

    expect(
      texts(withAdded([done('Verschoben', 'sitzung'), kept], done('Gespeichert', 'sitzung'))),
    ).toEqual(['Gespeichert', 'Verschoben', 'Angefangen'])
  })
})
