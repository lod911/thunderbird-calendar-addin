import { describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import { isBusy, isDeclined, isTentative } from './busy'

const at = (day: number, hour = 0) => new Date(2027, 0, day, hour).getTime()
const invitation = (ownStatus: 'accepted' | 'declined' | 'tentative' | 'pending') =>
  item({ isInvitation: true, ownStatus })

describe('Was «besetzt» heisst (V151)', () => {
  it('besetzt ist ein Termin mit Uhrzeit', () => {
    expect(isBusy(item())).toBe(true)
  })

  it('besetzt ist auch eine vorläufig zugesagte und eine unbeantwortete Einladung', () => {
    expect(isBusy(invitation('tentative'))).toBe(true)
    expect(isBusy(invitation('pending'))).toBe(true)
    expect(isBusy(invitation('accepted'))).toBe(true)
  })

  it('nicht besetzt sind Aufgaben, Ganztägiges und Termine ab 24 Stunden', () => {
    expect(isBusy(item({ type: 'task' }))).toBe(false)
    expect(isBusy(item({ startMs: at(12), endMs: at(13), isAllDay: true }))).toBe(false)
    expect(isBusy(item({ startMs: at(12, 9), endMs: at(13, 9) }))).toBe(false)
    expect(isBusy(item({ type: 'task', startMs: null, endMs: null }))).toBe(false)
  })

  it('nicht besetzt ist, was als «frei» markiert oder abgesagt ist', () => {
    expect(isBusy(item({ isFree: true }))).toBe(false)
    expect(isBusy(item({ isCancelled: true }))).toBe(false)
  })

  it('nicht besetzt ist eine Einladung, die der User abgesagt hat', () => {
    expect(isBusy(invitation('declined'))).toBe(false)
  })
})

describe('Die eigene Antwort auf eine Einladung', () => {
  it('abgesagt ist nur eine Einladung mit der eigenen Antwort «abgesagt»', () => {
    expect(isDeclined(invitation('declined'))).toBe(true)
    expect(isDeclined(invitation('pending'))).toBe(false)
    expect(isDeclined(item({ ownStatus: null }))).toBe(false)
  })

  it('gestrichelt sind vorläufig zugesagte und unbeantwortete Einladungen (V42)', () => {
    expect(isTentative(invitation('tentative'))).toBe(true)
    expect(isTentative(invitation('pending'))).toBe(true)
    expect(isTentative(invitation('accepted'))).toBe(false)
    expect(isTentative(item())).toBe(false)
  })
})

describe('Provisorische Termine (K15.5)', () => {
  it('sind gestrichelt und besetzen ihre Zeit', () => {
    expect(isTentative(item({ isProvisional: true }))).toBe(true)
    expect(isBusy(item({ isProvisional: true }))).toBe(true)
  })

  it('bei einer Einladung zählt nur die eigene Antwort, nicht der Status des Organisators', () => {
    const fields = { isInvitation: true, isProvisional: true }
    expect(isTentative(item({ ...fields, ownStatus: 'accepted' }))).toBe(false)
  })
})
