import type { Edit } from '../editing/edit'
import { FORMAT_ATTRIBUTE, readFormat, recalculate, setCellText } from './content'
import { cellText } from './grid'
import {
  formatDate,
  formatLongDate,
  type NumberStyle,
  parseDate,
  parseNumber,
  writeNumber,
} from './values'

/** Vorgaben wie in Excel; die Beispiele stehen so im Menü. */
export const NUMBER_FORMATS = [
  { id: 'integer', label: 'Ganzzahl', example: "1'235", keywords: ['integer', 'runden', 'round'] },
  { id: 'decimal', label: 'Zahl', example: "1'234.50", keywords: ['number', 'tausender'] },
  { id: 'general', label: 'Standard', example: '1234.5', keywords: ['general', 'zurücksetzen'] },
  { id: 'chf', label: 'Franken', example: "CHF 1'234.50", keywords: ['currency', 'währung'] },
  { id: 'eur', label: 'Euro', example: "€ 1'234.50", keywords: ['currency', 'währung', 'eur'] },
  { id: 'percent', label: 'Prozent', example: '0.125 → 12.5 %', keywords: ['percent'] },
  { id: 'percentSign', label: 'Prozentzeichen', example: '12.5 → 12.5 %', keywords: ['percent'] },
  { id: 'moreDecimals', label: 'Mehr Nachkommastellen', example: '', keywords: ['decimals'] },
  { id: 'fewerDecimals', label: 'Weniger Nachkommastellen', example: '', keywords: ['decimals'] },
  { id: 'date', label: 'Datum kurz', example: '19.12.2026', keywords: ['date'] },
  { id: 'dateLong', label: 'Datum lang', example: '19. Dezember 2026', keywords: ['date'] },
] as const

export type NumberFormatId = (typeof NUMBER_FORMATS)[number]['id']

/** Genauer Wert hinter einer gerundeten Anzeige: `Wert|Anzeige`; gilt nur, solange die Anzeige stimmt */
const VALUE_ATTRIBUTE = 'data-value'
const MAX_DECIMALS = 8
const CURRENCY_OR_PERCENT = /^\s?(CHF|EUR|USD|GBP|Fr\.?|€|\$|£|%|‰)\s?$/

function numberStyle(id: NumberFormatId, current: NumberStyle): NumberStyle {
  // Einheiten wie «kg» gehören zum Inhalt; Währung und Prozent ersetzt das neue Format
  const suffix = CURRENCY_OR_PERCENT.test(current.suffix) ? '' : current.suffix
  const isPercent = current.suffix.trim() === '%'
  const plain = { decimals: current.decimals, group: "'", decimal: '.', prefix: '', suffix }
  switch (id) {
    case 'integer':
      return { ...plain, decimals: 0 }
    case 'decimal':
      return { ...plain, decimals: 2 }
    case 'general':
      return { ...plain, group: '' }
    case 'chf':
      return { ...plain, decimals: 2, prefix: 'CHF\u00a0', suffix: '' }
    case 'eur':
      return { ...plain, decimals: 2, prefix: '€\u00a0', suffix: '' }
    case 'percent': {
      if (isPercent) return current
      const decimals = Math.max(0, current.decimals - 2)
      return { ...plain, decimals, suffix: '\u00a0%', scale: 100 }
    }
    case 'percentSign':
      return isPercent ? current : { ...plain, suffix: '\u00a0%' }
    case 'moreDecimals':
      return { ...current, decimals: Math.min(MAX_DECIMALS, current.decimals + 1) }
    case 'fewerDecimals':
      return { ...current, decimals: Math.max(0, current.decimals - 1) }
    default:
      return current
  }
}

function exactValue(cell: Element, shown: string, parsed: number): number {
  const [value, text] = cell.getAttribute(VALUE_ATTRIBUTE)?.split('|') ?? []
  return text === shown ? Number(value) : parsed
}

// Betrag und Einheit sollen in schmalen Spalten nicht getrennt werden
const unbroken = (text: string) => text.replaceAll(' ', '\u00a0')

const isDateFormat = (id: NumberFormatId) => id === 'date' || id === 'dateLong'

/** Steht in der Zelle ein Wert, den dieses Format darstellen kann? */
export const canFormat = (cell: Element, id: NumberFormatId): boolean =>
  (isDateFormat(id) ? parseDate : parseNumber)(cellText(cell)) !== null

/** Schreibt die Werte der Zellen im gewählten Format. Andere Inhalte bleiben stehen. */
export function formatCells(
  edit: Edit,
  table: HTMLTableElement,
  cells: readonly HTMLTableCellElement[],
  id: NumberFormatId,
): void {
  for (const cell of cells) {
    const shown = cellText(cell)
    if (isDateFormat(id)) {
      const date = parseDate(shown)
      if (date) setCellText(edit, cell, id === 'date' ? formatDate(date) : formatLongDate(date))
      continue
    }
    const parsed = parseNumber(shown)
    if (!parsed) continue
    const { value, decimals, group, decimal } = parsed
    const before = cell.hasAttribute('data-calc') ? readFormat(cell) : null
    const style = numberStyle(id, {
      decimals,
      group,
      decimal,
      prefix: unbroken(parsed.prefix),
      suffix: unbroken(parsed.suffix),
      ...(before?.scale ? { scale: before.scale } : {}),
    })
    if (cell.hasAttribute('data-calc')) {
      edit.setAttribute(cell, FORMAT_ATTRIBUTE, JSON.stringify(style))
      continue
    }
    const exact = exactValue(cell, shown, value)
    setCellText(edit, cell, writeNumber(exact, style))
    const stored = exact * (style.scale ?? 1)
    edit.setAttribute(cell, VALUE_ATTRIBUTE, `${stored}|${cellText(cell)}`)
  }
  recalculate(edit, table)
}
