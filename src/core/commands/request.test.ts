import { describe, expect, it } from 'vitest'
import { parseMailRequest } from '../mail/request'
import {
  commandsRequestQuery,
  parseCommandsRequest,
  parseMenuRequest,
  parseTabCommand,
} from './request'

describe('Wunsch «Befehlsmenü» ans Fenster bei der Mail (V166)', () => {
  it('trägt die Mail, auf die das Befehlsmenü wirkt', () => {
    const request = { messageId: 42, windowId: 3, mailCount: 1, selection: 'a+b/c=' }
    const query = commandsRequestQuery(request)

    expect(query).toBe('?mail=42&commands=1&window=3&count=1&selection=a%2Bb%2Fc%3D')
    expect(parseCommandsRequest(query)).toEqual(request)
  })

  it('kommt auch ohne Mail aus: «Nichts gewählt» (V167)', () => {
    const request = { messageId: null, windowId: null, mailCount: 0, selection: '' }
    const query = commandsRequestQuery(request)

    expect(query).toBe('?mail=&commands=1&window=&count=0&selection=')
    expect(parseCommandsRequest(query)).toEqual(request)
  })

  it('kennt ohne brauchbare Angabe weder das Hauptfenster noch die Zahl der Mails', () => {
    const unknown = { messageId: 42, windowId: null, mailCount: 0, selection: '' }
    expect(parseCommandsRequest('?mail=42&commands=1&window=x&count=-3')).toEqual(unknown)
    expect(parseCommandsRequest('?mail=42&commands=1')).toEqual(unknown)
  })

  it('ist kein Wunsch «Termin / Aufgabe», und umgekehrt', () => {
    expect(parseCommandsRequest('?mail=42&type=task')).toBeNull()
    expect(parseCommandsRequest('')).toBeNull()
    expect(parseMailRequest('?mail=42&commands=1')).toBeNull()
  })

  it('weist eine Mail zurück, die keine Nummer ist', () => {
    expect(parseCommandsRequest('?mail=abc&commands=1')).toBeNull()
  })
})

describe('Wunsch «Befehlsmenü öffnen» an den Tab «Linus-Aufgaben» (K12.9)', () => {
  const now = 1_000_000

  it('nimmt einen frischen Wunsch an und reicht nur weiter, was dazugehört', () => {
    expect(parseMenuRequest({ at: now - 500, more: 1 }, now)).toEqual({ at: now - 500 })
  })

  it('überhört einen Wunsch aus einer früheren Sitzung und alles Unbrauchbare', () => {
    expect(parseMenuRequest({ at: now - 61_000 }, now)).toBeNull()
    expect(parseMenuRequest({ at: 'eben' }, now)).toBeNull()
    expect(parseMenuRequest({}, now)).toBeNull()
    expect(parseMenuRequest(null, now)).toBeNull()
  })
})

describe('Befehl an den Kalender-Tab (V168)', () => {
  const now = 1_000_000

  it.each([
    [{ kind: 'new', type: 'task' }],
    [{ kind: 'new', type: 'event' }],
    [{ kind: 'area', area: 'plan' }],
    [{ kind: 'area', area: 'findTime' }],
    [{ kind: 'area', area: 'today' }],
    [{ kind: 'settings' }],
    [{ kind: 'sync' }],
    [{ kind: 'open' }],
    [{ kind: 'tasks' }],
  ])('nimmt %j an', (run) => {
    expect(parseTabCommand({ run, at: now - 500 }, now)).toEqual({ run, at: now - 500 })
  })

  it.each([
    [{ kind: 'new', type: 'note' }],
    [{ kind: 'area', area: 'mail' }],
    [{ kind: 'item', command: { id: 'edit' } }],
    [{ kind: 'quick' }],
    [null],
    ['settings'],
  ])('weist %j zurück', (run) => {
    expect(parseTabCommand({ run, at: now }, now)).toBeNull()
  })

  it('überhört einen Befehl aus einer früheren Sitzung', () => {
    expect(parseTabCommand({ run: { kind: 'settings' }, at: now - 61_000 }, now)).toBeNull()
    expect(parseTabCommand({ run: { kind: 'settings' } }, now)).toBeNull()
    expect(parseTabCommand(null, now)).toBeNull()
  })

  it('reicht nur weiter, was zum Befehl gehört', () => {
    const parsed = parseTabCommand({ run: { kind: 'settings', more: 1 }, at: now }, now)

    expect(parsed).toEqual({ run: { kind: 'settings' }, at: now })
  })
})
