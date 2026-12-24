/** Feste Gestaltungswerte für erzeugtes HTML (inline, damit sie in jedem Client ankommen). */

/** Schriften mit Ersatzschriften, damit nie Courier erscheint. `safe`: überall vorhanden. */
export const FONTS: readonly { name: string; stack: string; safe: boolean }[] = [
  { name: 'Arial', stack: 'Arial, Helvetica, sans-serif', safe: true },
  { name: 'Calibri', stack: 'Calibri, Carlito, Arial, sans-serif', safe: false },
  { name: 'Segoe UI', stack: '"Segoe UI", Tahoma, Arial, sans-serif', safe: false },
  { name: 'Tahoma', stack: 'Tahoma, Verdana, Arial, sans-serif', safe: true },
  { name: 'Trebuchet MS', stack: '"Trebuchet MS", Tahoma, Arial, sans-serif', safe: true },
  { name: 'Verdana', stack: 'Verdana, Geneva, Arial, sans-serif', safe: true },
  { name: 'Georgia', stack: 'Georgia, "Times New Roman", serif', safe: true },
  { name: 'Times New Roman', stack: '"Times New Roman", Times, serif', safe: true },
  { name: 'Cambria', stack: 'Cambria, Georgia, "Times New Roman", serif', safe: false },
  { name: 'Consolas', stack: 'Consolas, Menlo, "Courier New", monospace', safe: false },
  { name: 'Courier New', stack: '"Courier New", Courier, monospace', safe: true },
]

export const FONT_SIZES = [
  '8pt',
  '9pt',
  '10pt',
  '10.5pt',
  '11pt',
  '12pt',
  '14pt',
  '16pt',
  '18pt',
  '24pt',
  '36pt',
]

export const MONOSPACE = 'Consolas, Menlo, "Courier New", monospace'

export const INLINE_CODE_STYLE = `font-family: ${MONOSPACE}; font-size: 0.92em; background-color: #eff1f3; color: #24292f; padding: 1px 4px; border-radius: 4px;`

/** Ergänzt Ersatzschriften: bekannte Schrift → ihre Kette, unbekannte → sichere Kette. */
export function withFallbackFonts(family: string): string {
  const names = family.split(',').map((name) => name.trim().replace(/^["']|["']$/g, ''))
  const first = names[0] ?? ''
  const known = FONTS.find((font) => font.name.toLowerCase() === first.toLowerCase())
  if (known && names.length === 1) return known.stack
  const generic = ['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui']
  if (names.some((name) => generic.includes(name.toLowerCase()))) return family
  return `${family}, ${known ? known.stack : 'Arial, Helvetica, sans-serif'}`
}
