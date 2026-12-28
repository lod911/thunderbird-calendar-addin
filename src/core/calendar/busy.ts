// Was «besetzt» heisst (V151): eine Regel für «Zeit finden», das Overlay «Wann?», den Streifen
// der Einladung und «Überschneidet sich mit» im seitlichen Feld.
import { DAY_MS } from '../time/days'
import type { Item } from './types'

/** Eine Einladung, die der User abgesagt hat: Sie erscheint in keiner Ansicht */
export const isDeclined = (item: Item): boolean =>
  item.isInvitation && item.ownStatus === 'declined'

/** Gestrichelt: provisorisch, vorläufig zugesagt oder noch unbeantwortet (V42) */
export const isTentative = (item: Item): boolean =>
  item.isInvitation
    ? item.ownStatus === 'tentative' || item.ownStatus === 'pending'
    : item.isProvisional

/**
 * Besetzt ist ein Termin mit Uhrzeit, auch vorläufig zugesagt oder unbeantwortet. Nicht besetzt
 * sind Aufgaben, Ganztägiges, Termine ab 24 Stunden (sie stehen als Balken über dem Tag), als
 * «frei» Markiertes, Abgesagtes und Einladungen, die der User abgesagt hat.
 */
export const isBusy = (item: Item): boolean => isTaken(item) && !isLong(item)

/**
 * Belegt den ganzen Tag: ein Termin, der ganztägig ist oder 24 Stunden und länger dauert, ausser
 * er ist als «frei» markiert oder abgesagt. Das zählt nur, wo ein ganzer Tag vorgeschlagen wird.
 */
export const blocksDay = (item: Item): boolean => isTaken(item) && isLong(item)

const isLong = (item: Item): boolean =>
  item.isAllDay || (item.endMs ?? 0) - (item.startMs ?? 0) >= DAY_MS

/** Ein Termin mit Datum, der Zeit beansprucht */
const isTaken = (item: Item): boolean =>
  item.type === 'event' &&
  item.startMs !== null &&
  item.endMs !== null &&
  !item.isFree &&
  !item.isCancelled &&
  !isDeclined(item)
