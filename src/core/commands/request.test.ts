import { describe, expect, it } from 'vitest'
import { parseMailRequest } from '../mail/request'
import { commandsRequestQuery, parseCommandsRequest, parseTabCommand } from './request'

describe('Wunsch «Befehlsmenü» ans Fenster bei der Mail (V166)', () => {
  it('trägt die Mail, auf die das Befehlsmenü wirkt', () => {
    const query = commandsRequestQuery({ messageId: 42 })

    expect(query).toBe('?mail=42&commands=1')
    expect(parseCommandsRequest(query)).toEqual({ messageId: 42 })
  })

  it('kommt auch ohne Mail aus: «Nichts gewählt» (V167)', () => {
    const query = commandsRequestQuery({ messageId: null })

    expect(query).toBe('?mail=&commands=1')
    expect(parseCommandsRequest(query)).toEqual({ messageId: null })
  })

  it('ist kein Wunsch «Aufgabe / Termin», und umgekehrt', () => {
    expect(parseCommandsRequest('?mail=42&type=task')).toBeNull()
    expect(parseCommandsRequest('')).toBeNull()
    expect(parseMailRequest('?mail=42&commands=1')).toBeNull()
  })

  it('weist eine Mail zurück, die keine Nummer ist', () => {
    expect(parseCommandsRequest('?mail=abc&commands=1')).toBeNull()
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
