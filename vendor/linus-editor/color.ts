export type Rgb = readonly [number, number, number]

const NAMED: Record<string, Rgb> = {
  black: [0, 0, 0],
  white: [255, 255, 255],
  red: [255, 0, 0],
  green: [0, 128, 0],
  blue: [0, 0, 255],
  yellow: [255, 255, 0],
  orange: [255, 165, 0],
  gray: [128, 128, 128],
  grey: [128, 128, 128],
  silver: [192, 192, 192],
  navy: [0, 0, 128],
  purple: [128, 0, 128],
  maroon: [128, 0, 0],
  teal: [0, 128, 128],
}

/** Versteht #rgb, #rrggbb, rgb(…), rgba(…) und die gängigsten Namen. */
export function parseColor(text: string): Rgb | null {
  const color = text.trim().toLowerCase()
  const short = /^#([\da-f])([\da-f])([\da-f])$/.exec(color)
  if (short) return short.slice(1).map((digit) => Number.parseInt(digit + digit, 16)) as never
  const long = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/.exec(color)
  if (long) return long.slice(1).map((pair) => Number.parseInt(pair, 16)) as never
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+)%?)?\s*\)$/.exec(color)
  if (rgb) return rgb[4] === '0' ? null : (rgb.slice(1, 4).map(Number) as never)
  return NAMED[color] ?? null
}

export function toHex(color: string): string {
  const rgb = parseColor(color)
  return rgb
    ? `#${rgb.map((value) => Math.min(255, value).toString(16).padStart(2, '0')).join('')}`
    : color
}

/** Relative Helligkeit nach WCAG, 0 (schwarz) bis 1 (weiss). */
export function luminance([r, g, b]: Rgb): number {
  const linear = (value: number) => {
    const channel = value / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

export function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (light + 0.05) / (dark + 0.05)
}

export const TEXT_DARK = '#1f2328'
export const TEXT_LIGHT = '#ffffff'

/** Textfarbe, die auf dem Hintergrund am besten lesbar ist. */
export function readableTextColor(background: string): string {
  const rgb = parseColor(background)
  if (!rgb) return TEXT_DARK
  const onDark = contrast(rgb, parseColor(TEXT_LIGHT) as Rgb)
  return onDark > contrast(rgb, parseColor(TEXT_DARK) as Rgb) ? TEXT_LIGHT : TEXT_DARK
}
