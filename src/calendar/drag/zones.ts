// Ziele unter dem Mauszeiger: Elemente mit `data-drop` (und meist `data-date`).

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
