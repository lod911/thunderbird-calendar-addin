// Ziele unter dem Mauszeiger (Elemente mit `data-drop`, meist mit `data-date`) und der Rahmen,
// der im Raster zeigt, wo der Eintrag landet.
import { formatDuration, formatMinutes } from '../../core/format/format'
import { MINUTES_PER_DAY } from '../../core/time/days'
import { minutesToPx } from '../plan/items'

/** Das oberste Ziel am Punkt; mit `within` nur innerhalb dieses Elements */
export function zoneAt(x: number, y: number, within?: Element | null): HTMLElement | null {
  const hit = document
    .elementsFromPoint(x, y)
    .find(
      (candidate) =>
        candidate instanceof HTMLElement &&
        candidate.dataset.drop &&
        (!within || within.contains(candidate)),
    )
  return (hit as HTMLElement | undefined) ?? null
}

/**
 * Der Rahmen in der Dauer des Eintrags. Reicht der Eintrag über Mitternacht, endet der Rahmen am
 * Tagesende und nennt die Dauer statt des Endes.
 * @param overlaps Zusatz « · überschneidet: …» oder leer
 */
export function previewFrame(
  minute: number,
  duration: number,
  overlaps: string,
  isBad: boolean,
): HTMLElement {
  const frame = document.createElement('div')
  frame.className = `pv${isBad ? ' bad' : ''}`
  frame.style.top = `${minutesToPx(minute)}px`
  frame.style.height = `${minutesToPx(Math.min(duration, MINUTES_PER_DAY - minute)) - 1}px`
  const end = minute + duration
  frame.textContent =
    (end <= MINUTES_PER_DAY
      ? `${formatMinutes(minute)}–${formatMinutes(end)}`
      : `${formatMinutes(minute)} · ${formatDuration(duration)}`) + overlaps
  return frame
}
