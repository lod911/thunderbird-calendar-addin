// Prüfungen für das, was ein anderes Linus-Add-in über die Quick Actions sagt, und die Zeitgrenze
// beim Fragen.
import { HEX_COLOR } from './settings'

const MAX_ID = 100
/** So lang darf ein gewöhnlicher Text höchstens sein */
export const MAX_TEXT = 1000

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
export const isText = (value: unknown, max = MAX_TEXT): value is string =>
  typeof value === 'string' && value !== '' && value.length <= max
/** Wie im Speicher von Linus-Mail: Die Kennung wird Teil von Namen in Thunderbirds Leiste */
export const isId = (value: unknown): value is string =>
  isText(value, MAX_ID) && /^[\w-]+$/.test(value)
export const isColor = (value: unknown): value is string =>
  typeof value === 'string' && HEX_COLOR.test(value)

/** Kennungen benennen Zeilen und Knöpfe: Was nicht passt, fällt weg, und jede gilt nur einmal */
export function parseList<T extends { id: string }>(
  values: unknown[],
  parse: (value: unknown) => T | null,
): T[] {
  const found = new Map<string, T>()
  for (const value of values) {
    const entry = parse(value)
    if (entry && !found.has(entry.id)) found.set(entry.id, entry)
  }
  return [...found.values()]
}

/** `null`, wenn bis dahin nichts kommt */
export async function inTime(work: Promise<unknown>, limitMs: number): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), limitMs)
  })
  try {
    return await Promise.race([work, limit])
  } finally {
    clearTimeout(timer)
  }
}
