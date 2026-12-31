import { vi } from 'vitest'

/**
 * Fängt die Fristen dieser Länge ab, statt sie laufen zu lassen; alle anderen laufen wie sonst.
 * Der Aufrufer stellt `setTimeout` mit `vi.restoreAllMocks()` wieder her.
 * @returns Die gestellten Fristen in ihrer Reihenfolge; `run` lässt eine ablaufen
 */
export function catchDeadlines(delayMs: number): { run(): void }[] {
  const caught: { run(): void }[] = []
  const original = window.setTimeout.bind(window)
  vi.spyOn(window, 'setTimeout').mockImplementation(((run: () => void, delay = 0) => {
    if (delay !== delayMs) return original(run, delay)
    caught.push({ run })
    return 0
  }) as typeof window.setTimeout)
  return caught
}
