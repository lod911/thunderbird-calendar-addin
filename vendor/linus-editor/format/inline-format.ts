import { isFormatElement } from '../editing/dom'
import { INLINE_CODE_STYLE } from './styles'

/** Zeichenformat eines Textstücks, unabhängig davon, wie es im HTML geschrieben war. */
export interface InlineFormat {
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  code: boolean
  script: 'super' | 'sub' | null
  link: string | null
  /** Übrige CSS-Eigenschaften: Schrift, Grösse, Farbe, Marker … */
  styles: Readonly<Record<string, string>>
}

export const PLAIN_FORMAT: InlineFormat = {
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  code: false,
  script: null,
  link: null,
  styles: {},
}

type Flag = 'bold' | 'italic' | 'underline' | 'strike' | 'code'

const TAG_FLAGS: Record<string, Flag> = {
  B: 'bold',
  STRONG: 'bold',
  I: 'italic',
  EM: 'italic',
  CITE: 'italic',
  VAR: 'italic',
  U: 'underline',
  INS: 'underline',
  S: 'strike',
  STRIKE: 'strike',
  DEL: 'strike',
  CODE: 'code',
  KBD: 'code',
  TT: 'code',
}

const KEPT_STYLES = new Set([
  'background-color',
  'color',
  'font-family',
  'font-size',
  'letter-spacing',
  'text-transform',
])

/** Schriftgrössen von <font size="1…7"> */
const FONT_SIZES = ['', '7.5pt', '10pt', '12pt', '13.5pt', '18pt', '24pt', '36pt']

/** Liest das Zeichenformat aus den umgebenden Format-Elementen (das innerste gewinnt). */
export function readInlineFormat(node: Node): InlineFormat {
  const found: { -readonly [K in keyof InlineFormat]?: InlineFormat[K] } = {}
  const styles: Record<string, string> = {}
  const setStyle = (name: string, value: string | undefined | null) => {
    if (value && !(name in styles)) styles[name] = value
  }

  for (let element = node.parentNode; isFormatElement(element); element = element.parentNode) {
    const tag = element.tagName.toUpperCase()
    // Der Stil von Inline-Code gehört zum Code, nicht zum Text darin
    if (TAG_FLAGS[tag] !== 'code') {
      const { style } = element as HTMLElement
      for (const name of style) {
        const value = style.getPropertyValue(name)
        switch (name) {
          case 'font-weight':
            found.bold ??= value === 'bold' || value === 'bolder' || Number(value) >= 600
            break
          case 'font-style':
            found.italic ??= value !== 'normal'
            break
          case 'text-decoration-line':
            if (value.includes('underline')) found.underline ??= true
            if (value.includes('line-through')) found.strike ??= true
            break
          case 'text-decoration-color':
          case 'text-decoration-style':
          case 'text-decoration-thickness':
            break
          case 'vertical-align':
            if (value === 'super' || value === 'sub') found.script ??= value
            break
          default:
            // Alles Übrige (mso-…, orphans, Kurzschreibweisen) sind versteckte Formatreste
            if (KEPT_STYLES.has(name)) setStyle(name, value)
        }
      }
    }
    const flag = TAG_FLAGS[tag]
    if (flag) found[flag] ??= true
    else if (tag === 'SUP') found.script ??= 'super'
    else if (tag === 'SUB') found.script ??= 'sub'
    else if (tag === 'A') found.link ??= element.getAttribute('href')
    else if (tag === 'MARK') setStyle('background-color', '#fff2a8')
    else if (tag === 'BIG') setStyle('font-size', 'larger')
    else if (tag === 'SMALL') setStyle('font-size', 'smaller')
    else if (tag === 'FONT') {
      setStyle('color', element.getAttribute('color'))
      setStyle('font-family', element.getAttribute('face'))
      setStyle('font-size', FONT_SIZES[Number(element.getAttribute('size'))])
    }
  }
  return { ...PLAIN_FORMAT, ...found, styles }
}

/** Feste Reihenfolge von aussen nach innen: Gleiches Format ergibt immer gleiches HTML. */
export function createFormatElements(format: InlineFormat, doc: Document): HTMLElement[] {
  const elements: HTMLElement[] = []
  const add = (tag: string) => {
    const element = doc.createElement(tag)
    elements.push(element)
    return element
  }
  if (format.link) add('a').setAttribute('href', format.link)
  const names = Object.keys(format.styles).sort()
  if (names.length > 0) {
    const span = add('span')
    for (const name of names) span.style.setProperty(name, format.styles[name] ?? '')
    if (span.style.length === 0) elements.pop()
  }
  if (format.bold) add('strong')
  if (format.italic) add('em')
  if (format.underline) add('u')
  if (format.strike) add('s')
  if (format.script) add(format.script === 'super' ? 'sup' : 'sub')
  if (format.code) add('code').setAttribute('style', INLINE_CODE_STYLE)
  return elements
}

export function isSameFormat(a: InlineFormat, b: InlineFormat): boolean {
  const key = (format: InlineFormat) =>
    JSON.stringify([
      format.bold,
      format.italic,
      format.underline,
      format.strike,
      format.code,
      format.script,
      format.link,
      Object.entries(format.styles).sort(([x], [y]) => x.localeCompare(y)),
    ])
  return key(a) === key(b)
}
