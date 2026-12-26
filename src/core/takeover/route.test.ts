import { describe, expect, it } from 'vitest'
import { routeOf } from './route'

describe('Wohin ein Wunsch an den alten Kalender führt (V180)', () => {
  it('führt den alten Kalender-Tab in den Kalender-Tab, im Bereich, der zuletzt gezeigt war', () => {
    expect(routeOf({ kind: 'calendarTab', isBackground: false, windowId: 3 })).toEqual({
      to: 'tab',
      windowId: 3,
      isBackground: false,
      isUnknown: false,
    })
  })

  it('öffnet für einen wiederhergestellten alten Tab den Kalender-Tab im Hintergrund (V179)', () => {
    expect(routeOf({ kind: 'calendarTab', isBackground: true, windowId: 3 })).toMatchObject({
      to: 'tab',
      isBackground: true,
    })
    expect(routeOf({ kind: 'tasksTab', isBackground: true, windowId: 3 })).toMatchObject({
      to: 'tab',
      isBackground: true,
    })
  })

  it('führt den alten Aufgaben-Tab in den Bereich Planen mit der Aufgabenliste', () => {
    expect(routeOf({ kind: 'tasksTab', isBackground: false, windowId: 3 })).toEqual({
      to: 'command',
      windowId: 3,
      run: { kind: 'tasks' },
    })
  })

  describe('wenn der alte Aufgaben-Tab zu «Linus-Aufgaben» führen soll (K12.7)', () => {
    it('führt er in den Tab «Linus-Aufgaben»', () => {
      expect(routeOf({ kind: 'tasksTab', isBackground: false, windowId: 3 }, 'tasks')).toEqual({
        to: 'tasks',
        windowId: 3,
        isBackground: false,
      })
    })

    it('entsteht für einen wiederhergestellten alten Aufgaben-Tab der Tab «Linus-Aufgaben» im Hintergrund', () => {
      expect(routeOf({ kind: 'tasksTab', isBackground: true, windowId: 3 }, 'tasks')).toEqual({
        to: 'tasks',
        windowId: 3,
        isBackground: true,
      })
    })

    it('bleibt alles andere, wo es war', () => {
      expect(routeOf({ kind: 'calendarTab', isBackground: false, windowId: 3 }, 'tasks')).toEqual(
        routeOf({ kind: 'calendarTab', isBackground: false, windowId: 3 }),
      )
      expect(routeOf({ kind: 'newItem', type: 'task', windowId: 3 }, 'tasks')).toMatchObject({
        to: 'command',
        run: { kind: 'new', type: 'task' },
      })
      expect(routeOf({ kind: 'irgendwas' }, 'tasks')).toMatchObject({ to: 'tab', isUnknown: true })
    })
  })

  it.each(['event', 'task'] as const)('öffnet für «neu» (%s) das seitliche Feld', (type) => {
    expect(routeOf({ kind: 'newItem', type, windowId: null })).toEqual({
      to: 'command',
      windowId: null,
      run: { kind: 'new', type },
    })
  })

  it('zeigt einen Eintrag in seiner Woche, mit offenem Feld', () => {
    expect(
      routeOf({
        kind: 'openItem',
        type: 'event',
        calendarId: 'work',
        id: 'sitzung',
        recurrenceId: '20270114T090000Z',
        startMs: 1_800_000_000_000,
        isReadOnly: false,
        windowId: 5,
      }),
    ).toEqual({
      to: 'item',
      windowId: 5,
      ref: { calendarId: 'work', id: 'sitzung', recurrenceId: '20270114T090000Z' },
      startMs: 1_800_000_000_000,
    })
  })

  it('zeigt eine Aufgabe ohne Datum, ohne die Woche zu wechseln', () => {
    expect(
      routeOf({ kind: 'openItem', type: 'task', calendarId: 'work', id: 'belege', windowId: 1 }),
    ).toEqual({
      to: 'item',
      windowId: 1,
      ref: { calendarId: 'work', id: 'belege', recurrenceId: null },
      startMs: null,
    })
  })

  it.each(['event', 'task'] as const)(
    'führt «Umwandeln in» (%s) ins Fenster bei der Mail',
    (type) => {
      expect(routeOf({ kind: 'fromMail', type, messageId: 42, windowId: 1 })).toEqual({
        to: 'mail',
        messageId: 42,
        type,
      })
    },
  )

  it.each([
    [null],
    ['calendarTab'],
    [{}],
    [{ kind: 'sonstwas', windowId: 2 }],
    [{ kind: 'newItem', type: 'note', windowId: 2 }],
    [{ kind: 'openItem', type: 'event', calendarId: 'work', windowId: 2 }],
    [{ kind: 'openItem', type: 'event', calendarId: null, id: 'x', windowId: 2 }],
    [{ kind: 'fromMail', type: 'event', messageId: null, windowId: 2 }],
    [{ kind: 'fromMail', type: 'brief', messageId: 4, windowId: 2 }],
  ])('holt bei Unbekanntem den Kalender-Tab nach vorn und sagt es (%j)', (request) => {
    expect(routeOf(request)).toMatchObject({ to: 'tab', isBackground: false, isUnknown: true })
  })

  it('behält das Fenster auch bei Unbekanntem und lässt eine unlesbare Nummer weg', () => {
    expect(routeOf({ kind: 'sonstwas', windowId: 2 })).toMatchObject({ windowId: 2 })
    expect(routeOf({ kind: 'calendarTab', windowId: 'vorn' })).toMatchObject({ windowId: null })
  })
})
