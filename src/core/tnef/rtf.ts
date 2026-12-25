// Der formatierte Text einer Einladung in `winmail.dat`: auspacken (MS-OXRTFCP) und als reinen
// Text lesen. Reine Logik: liest nie über das Ende hinaus und endet bei jedem Inhalt.
import { decodeBytes } from './codepage'

/** Der Vorrat, mit dem das Auspacken beginnt; so steht er in der Beschreibung des Formats */
const DICTIONARY =
  '{\\rtf1\\ansi\\mac\\deff0\\deftab720{\\fonttbl;}{\\f0\\fnil \\froman \\fswiss \\fmodern ' +
  '\\fscript \\fdecor MS Sans SerifSymbolArialTimes New RomanCourier{\\colortbl\\red0\\green0' +
  '\\blue0\r\n\\par \\pard\\plain\\f0\\fs20\\b\\i\\u\\tab\\tx'
const WINDOW = 4096
const HEADER = 16
const PACKED = 0x7546_5a4c
const UNPACKED = 0x414c_454d
/** Grösser ist kein Text einer Einladung */
const MAX_TEXT = 8_000_000

const binary = (bytes: ArrayLike<number>): string => {
  let text = ''
  for (let index = 0; index < bytes.length; index += 1)
    text += String.fromCharCode(bytes[index] ?? 0)
  return text
}

/**
 * Packt den Text aus. Jedes Zeichen des Ergebnisses steht für ein Byte. Liefert `null`, wenn die
 * Art unbekannt ist oder der Inhalt nicht bis zur Marke für das Ende reicht.
 */
export function unpackRtf(bytes: Uint8Array): string | null {
  if (bytes.length < HEADER) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const end = Math.min(bytes.length, view.getUint32(0, true) + 4)
  const rawSize = view.getUint32(4, true)
  const kind = view.getUint32(8, true)
  if (rawSize > MAX_TEXT) return null
  if (kind === UNPACKED) {
    return HEADER + rawSize <= bytes.length
      ? binary(bytes.subarray(HEADER, HEADER + rawSize))
      : null
  }
  if (kind !== PACKED) return null

  const window = new Uint8Array(WINDOW)
  for (let index = 0; index < DICTIONARY.length; index += 1) {
    window[index] = DICTIONARY.charCodeAt(index)
  }
  let write = DICTIONARY.length
  const out: number[] = []
  const put = (byte: number) => {
    out.push(byte)
    window[write] = byte
    write = (write + 1) % WINDOW
  }
  let position = HEADER
  while (position < end) {
    const control = bytes[position] ?? 0
    position += 1
    for (let bit = 0; bit < 8; bit += 1) {
      if ((control & (1 << bit)) === 0) {
        if (position >= end) return null
        put(bytes[position] ?? 0)
        position += 1
      } else {
        if (position + 2 > end) return null
        const reference = ((bytes[position] ?? 0) << 8) | (bytes[position + 1] ?? 0)
        position += 2
        const offset = reference >>> 4
        // Ein Verweis auf die Stelle, an der als Nächstes geschrieben würde, ist das Ende
        if (offset === write) return binary(out)
        const length = (reference & 0x0f) + 2
        for (let index = 0; index < length; index += 1) put(window[(offset + index) % WINDOW] ?? 0)
      }
      if (out.length > rawSize) return null
    }
  }
  return null
}

/** Gruppen, deren Inhalt kein Text der Nachricht ist */
const NOT_TEXT = new Set([
  'fonttbl',
  'colortbl',
  'stylesheet',
  'info',
  'pict',
  'object',
  'header',
  'footer',
  'headerl',
  'headerr',
  'footerl',
  'footerr',
  'generator',
  'listtable',
  'listoverridetable',
  'rsidtbl',
  'themedata',
  'colorschememapping',
  'latentstyles',
  'datastore',
  'xmlnstbl',
  'fldinst',
])
const BREAKS = new Set(['par', 'line', 'sect', 'page', 'row'])
const SIGNS: Record<string, string> = {
  tab: '\t',
  cell: '\t',
  emdash: '—',
  endash: '–',
  lquote: '‘',
  rquote: '’',
  ldblquote: '“',
  rdblquote: '”',
  bullet: '•',
  emspace: ' ',
  enspace: ' ',
}

const isLetter = (char: string | undefined): boolean => char !== undefined && /[a-z]/i.test(char)
const isDigit = (char: string | undefined): boolean =>
  char !== undefined && char >= '0' && char <= '9'

/** Liest formatierten Text (RTF) als reinen Text: Absätze bleiben, Gestaltung fällt weg */
export function rtfToText(source: string): string {
  const rtf = source.length > MAX_TEXT ? source.slice(0, MAX_TEXT) : source
  interface Group {
    isSkipped: boolean
    /** So viele Ersatzzeichen folgen auf ein Unicode-Zeichen */
    replacements: number
  }
  const stack: Group[] = []
  let group: Group = { isSkipped: false, replacements: 1 }
  let codepage = 1252
  let toSkip = 0
  const parts: string[] = []
  const emit = (text: string) => {
    if (!group.isSkipped) parts.push(text)
  }
  /** Ein Zeichen des Textes; nach einem Unicode-Zeichen zählt es als dessen Ersatz und entfällt */
  const emitChar = (code: number) => {
    if (toSkip > 0) {
      toSkip -= 1
      return
    }
    emit(
      code >= 0x80 && code <= 0xff
        ? decodeBytes(Uint8Array.of(code), codepage)
        : String.fromCharCode(code),
    )
  }
  const word = (name: string, value: number | null) => {
    if (NOT_TEXT.has(name)) group.isSkipped = true
    else if (BREAKS.has(name)) emit('\n')
    else if (SIGNS[name] !== undefined) emit(SIGNS[name])
    else if (name === 'uc') group.replacements = Math.max(0, value ?? 1)
    else if (name === 'ansicpg' && value !== null) codepage = value
    else if (name === 'u' && value !== null) {
      emit(String.fromCharCode(value < 0 ? value + 0x1_0000 : value))
      toSkip = group.replacements
    }
  }

  let index = 0
  while (index < rtf.length) {
    const char = rtf[index] ?? ''
    index += 1
    if (char === '{') {
      stack.push(group)
      group = { ...group }
      // «\*» kennzeichnet eine Gruppe, die ein Leser übergehen darf
      if (rtf.startsWith('\\*', index)) {
        group.isSkipped = true
        index += 2
      }
    } else if (char === '}') {
      group = stack.pop() ?? group
      toSkip = 0
    } else if (char === '\r' || char === '\n') {
      // Zeilenwechsel im Quelltext bedeuten nichts
    } else if (char !== '\\') {
      emitChar(char.charCodeAt(0))
    } else {
      const next = rtf[index]
      if (next === undefined) break
      if (isLetter(next)) {
        let end = index
        while (isLetter(rtf[end])) end += 1
        const name = rtf.slice(index, end)
        let digits = end
        if (rtf[digits] === '-') digits += 1
        while (isDigit(rtf[digits])) digits += 1
        const hasValue = isDigit(rtf[digits - 1])
        const value = hasValue ? Number(rtf.slice(end, digits)) : null
        index = hasValue ? digits : end
        if (rtf[index] === ' ') index += 1
        if (name === 'bin') index += Math.max(0, value ?? 0)
        else word(name, value)
      } else {
        index += 1
        if (next === "'") {
          const hex = rtf.slice(index, index + 2)
          index += 2
          if (/^[0-9a-f]{2}$/i.test(hex)) emitChar(Number.parseInt(hex, 16))
        } else if (next === '\\' || next === '{' || next === '}') {
          emitChar(next.charCodeAt(0))
        } else if (next === '~') {
          emit(' ')
        } else if (next === '_') {
          emit('-')
        } else if (next === '\r' || next === '\n') {
          emit('\n')
        }
      }
    }
  }
  return parts
    .join('')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
