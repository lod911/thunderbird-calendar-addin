import { describe, expect, it, vi } from 'vitest'
import { NO_CHOICE, rowClicks, stepChoice } from './menu-choice'

interface Row {
  id: string
  blocked?: true
}
const isBlocked = (row: Row) => row.blocked === true
const rows = (...marks: string[]): Row[] =>
  marks.map((mark, i) => (mark === 'x' ? { id: String(i), blocked: true } : { id: String(i) }))

describe('Pfeiltasten im Befehlsmenü (Q18: keine Vorauswahl)', () => {
  it('ohne gewählte Zeile führt der Pfeil nach unten zur ersten, die sich ausführen lässt', () => {
    expect(stepChoice(rows('x', 'x', '-', '-'), NO_CHOICE, 1, isBlocked)).toBe(2)
    expect(stepChoice(rows('-', 'x'), NO_CHOICE, 1, isBlocked)).toBe(0)
  })

  it('ohne gewählte Zeile führt der Pfeil nach oben zur letzten, die sich ausführen lässt', () => {
    expect(stepChoice(rows('-', '-', 'x'), NO_CHOICE, -1, isBlocked)).toBe(1)
    expect(stepChoice(rows('x', '-'), NO_CHOICE, -1, isBlocked)).toBe(1)
  })

  it('auch ein grosser Schritt beginnt bei der ersten oder letzten', () => {
    expect(stepChoice(rows('x', '-', '-', '-'), NO_CHOICE, 8, isBlocked)).toBe(1)
    expect(stepChoice(rows('-', '-', '-', 'x'), NO_CHOICE, -8, isBlocked)).toBe(2)
  })

  it('lässt sich keine ausführen, gilt die erste oder die letzte Zeile', () => {
    expect(stepChoice(rows('x', 'x', 'x'), NO_CHOICE, 1, isBlocked)).toBe(0)
    expect(stepChoice(rows('x', 'x', 'x'), NO_CHOICE, -1, isBlocked)).toBe(2)
  })

  it('in einer leeren Liste bleibt nichts gewählt', () => {
    expect(stepChoice([], NO_CHOICE, 1, isBlocked)).toBe(NO_CHOICE)
    expect(stepChoice([], NO_CHOICE, -1, isBlocked)).toBe(NO_CHOICE)
  })

  it('von einer gewählten Zeile geht es Zeile um Zeile weiter, auch über gesperrte', () => {
    const list = rows('-', 'x', '-')
    expect(stepChoice(list, 0, 1, isBlocked)).toBe(1)
    expect(stepChoice(list, 2, -1, isBlocked)).toBe(1)
  })

  it('bleibt am Rand stehen, ausser die Liste läuft rundum', () => {
    const list = rows('-', '-', '-')
    expect(stepChoice(list, 2, 1, isBlocked)).toBe(2)
    expect(stepChoice(list, 0, -1, isBlocked)).toBe(0)
    expect(stepChoice(list, 1, 8, isBlocked)).toBe(2)
    expect(stepChoice(list, 2, 1, isBlocked, true)).toBe(0)
    expect(stepChoice(list, 0, -1, isBlocked, true)).toBe(2)
  })
})

describe('Die Maus im Befehlsmenü (Q18: sie wählt nicht)', () => {
  const at = (timeStamp: number) => ({ timeStamp }) as PointerEvent
  /** Die Maus an einer Zeile; `arrive` lässt zur Zeit `now` Zeilen nachkommen */
  function row() {
    let now = 0
    const clicks = rowClicks(() => now)
    const run = vi.fn()
    const arrive = (time: number) => {
      now = time
      clicks.hold()
    }
    return { events: clicks.rowEvents(run), run, arrive }
  }

  it('eine Zeile hört nur auf Drücken und Klick, nicht auf das Überfahren', () => {
    expect(Object.keys(row().events).sort()).toEqual(['onClick', 'onPointerDown'])
  })

  it('ein Klick führt die Zeile aus, auch ohne vorheriges Drücken', () => {
    const { events, run } = row()
    events.onClick()
    expect(run).toHaveBeenCalledTimes(1)

    events.onPointerDown(at(10))
    events.onClick()
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('kurz nachdem Zeilen nachgekommen sind, gilt ein Klick nicht; einen Augenblick später wieder', () => {
    const { events, run, arrive } = row()
    arrive(1000)

    events.onPointerDown(at(1499))
    events.onClick()
    expect(run).not.toHaveBeenCalled()

    events.onPointerDown(at(1500))
    events.onClick()
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('ein zu früher Druck sperrt nur seinen eigenen Klick', () => {
    const { events, run, arrive } = row()
    arrive(1000)
    events.onPointerDown(at(1100))
    events.onClick()

    events.onClick()

    expect(run).toHaveBeenCalledTimes(1)
  })
})
