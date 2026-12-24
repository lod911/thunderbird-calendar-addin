// Was «besetzt» heisst (V151): eine Regel für «Zeit finden», das Overlay «Wann?», den Streifen
// der Einladung und «Überschneidet sich mit» im seitlichen Feld.
import { DAY_MS } from '../time/days'
import type { Item } from './types'

/** Eine Einladung, die der User abgesagt hat: Sie erscheint in keiner Ansicht */
export const isDeclined = (item: Item): boolean =>
  item.isInvitation && item.ownStatus === 'declined'

/** Vorläufig zugesagt oder noch unbeantwortet: gestrichelt (V42) */
export const isTentative = (item: Item): boolean =>
  item.isInvitation && (item.ownStatus === 'tentative' || item.ownStatus === 'pending')

/**
 * Besetzt ist ein Termin mit Uhrzeit, auch vorläufig zugesagt oder unbeantwortet. Nicht besetzt
 * sind Aufgaben, Ganztägiges, Termine ab 24 Stunden (sie stehen als Balken über dem Tag), als
 * «frei» Markiertes, Abgesagtes und Einladungen, die der User abgesagt hat.
 */
export const isBusy = (item: Item): boolean =>
  item.type === 'event' &&
  item.startMs !== null &&
  item.endMs !== null &&
  !item.isAllDay &&
  item.endMs - item.startMs < DAY_MS &&
  !item.isFree &&
  !item.isCancelled &&
  !isDeclined(item)
