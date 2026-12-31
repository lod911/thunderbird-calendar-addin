// Lesbare Schrift auf einer Farbe, die der User frei wählt.

/** Vorgabe für die bleibende Meldung: helles Gelb, in hellem wie dunklem Design */
export const KEPT_COLOR = '#fff8c5'

/** Relative Helligkeit nach WCAG 2, von 0 (Schwarz) bis 1 (Weiss) */
function luminance(color: string): number {
  const part = (at: number) => {
    const value = Number.parseInt(color.slice(at, at + 2), 16) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * part(1) + 0.7152 * part(3) + 0.0722 * part(5)
}

/**
 * Schwarz oder Weiss, je nachdem, was auf `#rrggbb` stärker absticht. Bei dieser Schwelle sind
 * beide gleich stark (4.58): So ist der Kontrast auf jeder Farbe mindestens 4.5.
 */
export const inkOn = (color: string): string => (luminance(color) > 0.179 ? '#000000' : '#ffffff')

/** Die gewählte Farbe der bleibenden Meldung; fehlt sie oder ist sie ungültig, die Vorgabe */
export const keptColor = (chosen: string | null): string =>
  chosen !== null && /^#[0-9a-f]{6}$/i.test(chosen) ? chosen : KEPT_COLOR
