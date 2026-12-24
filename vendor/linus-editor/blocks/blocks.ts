import { MONOSPACE } from '../format/styles'

/**
 * Blöcke sind einspaltige Tabellen: Nur so kommen Hintergrund, Innenabstand und Balken auch in
 * Outlook an. `role="presentation"` unterscheidet sie von echten Tabellen, die Klasse sagt,
 * welcher Block es ist.
 */
export const BLOCK_SELECTOR = 'table[role="presentation"]'

export type BlockKind = 'code' | 'quote' | 'callout' | 'divider' | 'button'

export function blockKindOf(table: Element): BlockKind | null {
  const match = /\bblock-(code|quote|callout|divider|button)\b/.exec(table.className)
  return (match?.[1] as BlockKind | undefined) ?? null
}

function presentationTable(kind: BlockKind, style: string): HTMLTableElement {
  const table = document.createElement('table')
  table.setAttribute('role', 'presentation')
  table.className = `block-${kind}`
  for (const name of ['border', 'cellspacing', 'cellpadding']) table.setAttribute(name, '0')
  table.setAttribute('style', style)
  return table
}

const FULL_WIDTH = 'border-collapse: separate; width: 100%; margin: 12px 0px;'

function addCell(row: HTMLTableRowElement, style: string): HTMLTableCellElement {
  const cell = row.insertCell()
  cell.setAttribute('style', style)
  return cell
}

/** Absatz im Block ohne eigenen Abstand; `content` darf bestehende Knoten enthalten. */
function paragraph(content: readonly Node[]): HTMLParagraphElement {
  const p = document.createElement('p')
  p.setAttribute('style', 'margin: 0px;')
  if (content.length > 0) p.append(...content)
  else p.append(document.createElement('br'))
  return p
}

// ---- Code ----

export const CODE_STYLE = `margin: 0px; font-family: ${MONOSPACE}; font-size: 10pt; line-height: 1.45; color: #24292f; white-space: pre-wrap;`

export function createCodeBlock(code: string, language: string): HTMLTableElement {
  const table = presentationTable('code', FULL_WIDTH)
  table.classList.add(`language-${language}`)
  const cell = addCell(
    table.insertRow(),
    'background-color: #f6f8fa; border: 1px solid #d0d7de; border-radius: 6px; padding: 10px 12px;',
  )
  const pre = document.createElement('pre')
  pre.setAttribute('style', CODE_STYLE)
  code.split('\n').forEach((line, index) => {
    if (index > 0) pre.append(document.createElement('br'))
    if (line) pre.append(line)
  })
  if (!pre.hasChildNodes()) pre.append(document.createElement('br'))
  cell.append(pre)
  return table
}

export const codeLanguageOf = (block: Element): string =>
  /\blanguage-([\w-]+)/.exec(block.className)?.[1] ?? 'text'

// ---- Zitat ----

export const QUOTE_COLORS = ['#1f6feb', '#2c7a51', '#b45309', '#8250df', '#57606a'] as const

export function createQuoteBlock(
  content: readonly Node[],
  color: string,
  source: string,
): HTMLTableElement {
  const table = presentationTable('quote', FULL_WIDTH)
  const cell = addCell(
    table.insertRow(),
    `border-left: 4px solid ${color}; padding: 4px 0px 4px 14px; color: #424a53;`,
  )
  cell.append(paragraph(content))
  if (source.trim()) {
    const line = paragraph([document.createTextNode(`– ${source.trim()}`)])
    line.setAttribute('style', 'margin: 4px 0px 0px; font-size: 9pt; color: #57606a;')
    cell.append(line)
  }
  return table
}

// ---- Hinweis-Boxen ----

export interface CalloutStyle {
  id: string
  name: string
  icon: string
  background: string
  accent: string
}

export const CALLOUTS: readonly CalloutStyle[] = [
  { id: 'info', name: 'Info', icon: 'ℹ️', background: '#e8f1fc', accent: '#1f6feb' },
  { id: 'tip', name: 'Tipp', icon: '💡', background: '#f3ecfc', accent: '#8250df' },
  { id: 'warning', name: 'Achtung', icon: '⚠️', background: '#fff5d6', accent: '#bf8700' },
  { id: 'error', name: 'Fehler', icon: '⛔', background: '#fdeaea', accent: '#cf222e' },
  { id: 'done', name: 'Erledigt', icon: '✅', background: '#e6f5ea', accent: '#1a7f37' },
]

export const calloutById = (id: string) =>
  CALLOUTS.find((style) => style.id === id) ?? (CALLOUTS[0] as CalloutStyle)

const calloutCell = ({ background }: CalloutStyle) =>
  `background-color: ${background}; color: #1f2328; padding: 10px 12px; vertical-align: top;`

const calloutIconCell = (style: CalloutStyle) =>
  `${calloutCell(style)} border-left: 4px solid ${style.accent}; padding-right: 0px; width: 22px;`

export function createCallout(content: readonly Node[], style: CalloutStyle): HTMLTableElement {
  const table = presentationTable('callout', FULL_WIDTH)
  table.classList.add(`callout-${style.id}`)
  const row = table.insertRow()
  addCell(row, calloutIconCell(style)).append(style.icon)
  addCell(row, calloutCell(style)).append(paragraph(content))
  return table
}

/** Stil-Werte für das Umschalten einer bestehenden Box, ohne ihren Inhalt anzufassen. */
export const calloutStyles = (style: CalloutStyle): [string, string] => [
  calloutIconCell(style),
  calloutCell(style),
]

export const calloutStyleOf = (block: Element): CalloutStyle =>
  calloutById(/\bcallout-(\w+)/.exec(block.className)?.[1] ?? 'info')

// ---- Trennlinien ----

export interface RuleStyle {
  id: string
  name: string
  line: string
  size: number
  color: string
}

export const RULES: readonly RuleStyle[] = [
  { id: 'thin', name: 'Dünn', line: 'solid', size: 1, color: '#afb8c1' },
  { id: 'thick', name: 'Kräftig', line: 'solid', size: 3, color: '#57606a' },
  { id: 'dashed', name: 'Gestrichelt', line: 'dashed', size: 1, color: '#8c959f' },
  { id: 'dotted', name: 'Gepunktet', line: 'dotted', size: 2, color: '#8c959f' },
  { id: 'blue', name: 'Blau', line: 'solid', size: 2, color: '#1f6feb' },
  { id: 'double', name: 'Doppelt', line: 'double', size: 3, color: '#8c959f' },
]

export function createRule({ line, size, color }: RuleStyle, margin = '16px 0px'): HTMLHRElement {
  const rule = document.createElement('hr')
  // Outlook kennt nur die Attribute, alle anderen nehmen den Rahmen
  rule.setAttribute('size', String(size))
  rule.setAttribute('color', color)
  rule.setAttribute('noshade', '')
  rule.setAttribute(
    'style',
    `border: 0px; border-top: ${size}px ${line} ${color}; height: 0px; margin: ${margin};`,
  )
  return rule
}

export function createLabelledRule(style: RuleStyle, text: string): HTMLTableElement {
  const table = presentationTable('divider', FULL_WIDTH)
  const row = table.insertRow()
  addCell(row, 'width: 50%; vertical-align: middle;').append(createRule(style, '0px'))
  addCell(
    row,
    'padding: 0px 12px; white-space: nowrap; text-align: center; color: #57606a; font-size: 9pt;',
  ).append(text)
  addCell(row, 'width: 50%; vertical-align: middle;').append(createRule(style, '0px'))
  return table
}

// ---- Buttons ----

export interface ButtonStyle {
  id: string
  name: string
  background: string
  color: string
  border: string
}

/** Farben passend zu den Tabellen-Layouts */
export const BUTTON_STYLES: readonly ButtonStyle[] = [
  { id: 'blue', name: 'Blau', background: '#1f5fa8', color: '#ffffff', border: '#1f5fa8' },
  { id: 'green', name: 'Grün', background: '#2c7a51', color: '#ffffff', border: '#2c7a51' },
  { id: 'dark', name: 'Anthrazit', background: '#3d444d', color: '#ffffff', border: '#3d444d' },
  { id: 'red', name: 'Rot', background: '#b42318', color: '#ffffff', border: '#b42318' },
  { id: 'outline', name: 'Umriss', background: '#ffffff', color: '#1f5fa8', border: '#1f5fa8' },
]

export function createButton(text: string, url: string, style: ButtonStyle): HTMLTableElement {
  const table = presentationTable('button', 'border-collapse: separate; margin: 12px 0px;')
  table.classList.add(`button-${style.id}`)
  const cell = addCell(
    table.insertRow(),
    `background-color: ${style.background}; border: 1px solid ${style.border}; border-radius: 6px; padding: 9px 20px; text-align: center;`,
  )
  const link = document.createElement('a')
  link.href = url
  link.setAttribute(
    'style',
    `color: ${style.color}; text-decoration: none; font-weight: bold; display: inline-block;`,
  )
  link.append(text)
  cell.append(link)
  return table
}

export function readButton(block: Element): { text: string; url: string; style: ButtonStyle } {
  const link = block.querySelector('a')
  const id = /\bbutton-(\w+)/.exec(block.className)?.[1]
  return {
    text: link?.textContent?.trim() ?? '',
    url: link?.getAttribute('href') ?? '',
    style: BUTTON_STYLES.find((style) => style.id === id) ?? (BUTTON_STYLES[0] as ButtonStyle),
  }
}
