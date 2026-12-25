// Kontrast zweier Farben nach WCAG 2 (1 bis 21). Für normalen Text verlangt Stufe AA 4.5.
export type Rgb = [number, number, number]

/** Versteht `#rgb`, `#rrggbb` und `rgb(r, g, b)` */
export function parseColor(value: string): Rgb {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim())?.[1]
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join('') : hex
    return [0, 2, 4].map((index) => Number.parseInt(full.slice(index, index + 2), 16)) as Rgb
  }
  const parts = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(value.trim())
  if (!parts) throw new Error(`Keine deckende Farbe: ${value}`)
  return [Number(parts[1]), Number(parts[2]), Number(parts[3])]
}

function luminance(color: Rgb): number {
  const [r, g, b] = color.map((value) => {
    const part = value / 255
    return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  }) as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(first: string, second: string): number {
  const [light, dark] = [luminance(parseColor(first)), luminance(parseColor(second))].sort(
    (a, b) => b - a,
  ) as [number, number]
  return (light + 0.05) / (dark + 0.05)
}
