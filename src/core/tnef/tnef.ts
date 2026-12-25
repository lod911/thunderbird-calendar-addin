// Leser für `winmail.dat` (TNEF), nach der öffentlichen Beschreibung des Formats (MS-OXTNEF).
// Reine Logik, ohne Paket (V43, V149): liest nie über das Ende der Datei, endet bei jedem Inhalt
// und wirft nichts nach aussen. Die Daten von Anhängen werden übersprungen, nicht ausgepackt;
// gelesen werden nur ihre Angaben und eine darin eingebettete Nachricht.
import { decodeBytes, decodeUtf16 } from './codepage'

export type MapiValue = number | boolean | string | Uint8Array
/** Die Angaben eines Blocks; mehrfache Werte als Liste */
export type MapiProps = Map<string, MapiValue | MapiValue[]>

export interface TnefAttachment {
  props: MapiProps
  embedded: TnefFile | null
  /** Der Name aus der eigenen Zeile des Anhangs; leer, wenn sie fehlt */
  title: string
}

export interface TnefFile {
  /** Art der Nachricht, z. B. `IPM.Microsoft Schedule.MtgReq`; leer, wenn sie fehlt */
  messageClass: string
  props: MapiProps
  recipients: MapiProps[]
  /** Je Anhang seine Angaben und, wenn er eine ganze Nachricht enthält, diese */
  attachments: TnefAttachment[]
  /** Zeichensatz für Texte ohne Unicode (Windows-Nummer) */
  codepage: number
  /** Die Zeilen der Nachricht, roh; Zeilen von Anhängen fehlen */
  attributes: Map<number, Uint8Array>
  /** Die Datei endet mitten in einer Zeile oder ein Block liess sich nicht ganz lesen */
  isTruncated: boolean
}

/** Schlüssel einer Angabe mit fester Nummer */
export const propKey = (id: number): string => id.toString(16).padStart(4, '0')
/** Schlüssel einer benannten Angabe: Gruppe und Nummer oder Name */
export const namedKey = (guid: string, id: number | string): string =>
  `${guid}:${typeof id === 'number' ? id.toString(16).padStart(4, '0') : id}`

/** Die Datei ist zu Ende oder der Inhalt passt nicht zum Format; verlässt dieses Modul nie */
class End extends Error {}

/** Liest Zahlen mit dem niedrigsten Byte voran und geht nie über das Ende hinaus */
class Reader {
  private position = 0

  constructor(private readonly bytes: Uint8Array) {}

  get left(): number {
    return this.bytes.length - this.position
  }

  take(count: number): Uint8Array {
    if (count < 0 || count > this.left) throw new End()
    const taken = this.bytes.subarray(this.position, this.position + count)
    this.position += count
    return taken
  }

  u8(): number {
    return this.take(1)[0] ?? 0
  }

  u16(): number {
    const [low = 0, high = 0] = this.take(2)
    return low | (high << 8)
  }

  u32(): number {
    const low = this.u16()
    return low + this.u16() * 0x1_0000
  }

  /** Was eine freie Länge hat, ist auf ein Vielfaches von vier Bytes aufgefüllt */
  pad(length: number): void {
    this.take((4 - (length % 4)) % 4)
  }
}

const SIGNATURE = 0x223e_9f78
const ATT_MESSAGE_CLASS = 0x0007_8008
const ATT_CODEPAGE = 0x0006_9007
const ATT_PROPS = 0x0006_9003
const ATT_RECIPIENTS = 0x0006_9004
const ATT_ATTACH_REND = 0x0006_9002
const ATT_ATTACHMENT = 0x0006_9005
const ATT_ATTACH_TITLE = 0x0001_8010
const PR_MESSAGE_CLASS = 0x001a
const PR_ATTACH_DATA_OBJECT = 0x3701
/** Kennung «Nachricht» (IID_IMessage): So beginnt eine eingebettete Nachricht */
const MESSAGE_IID = '00020307-0000-0000-c000-000000000046'
/** So tief folgt der Leser eingebetteten Nachrichten; tiefer liegt nichts, was er braucht */
const MAX_DEPTH = 3

const PT_SHORT = 0x0002
const PT_LONG = 0x0003
const PT_FLAG = 0x000b
const PT_OBJECT = 0x000d
const PT_STRING8 = 0x001e
const PT_UNICODE = 0x001f
const PT_TIME = 0x0040
const PT_BINARY = 0x0102
const MULTIPLE = 0x1000
/** Arten mit fester Länge und wie viele Bytes sie in der Datei belegen */
const FIXED: Record<number, number> = {
  1: 0,
  [PT_SHORT]: 4,
  [PT_LONG]: 4,
  4: 4,
  5: 8,
  6: 8,
  7: 8,
  10: 4,
  [PT_FLAG]: 4,
  20: 8,
  [PT_TIME]: 8,
  72: 16,
}
const FREE = new Set([PT_OBJECT, PT_STRING8, PT_UNICODE, PT_BINARY])

/** Millisekunden zwischen 1601 (Windows) und 1970 */
const EPOCH_GAP_MS = 11_644_473_600_000

const untilNull = (text: string): string => {
  const end = text.indexOf('\0')
  return end === -1 ? text : text.slice(0, end)
}

function fixedValue(type: number, bytes: Uint8Array): MapiValue {
  const [b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, b7 = 0] = bytes
  const low = b0 + b1 * 0x100 + b2 * 0x1_0000 + b3 * 0x100_0000
  switch (type) {
    case PT_SHORT:
      return b0 | (b1 << 8)
    case PT_LONG:
      return low | 0
    case PT_FLAG:
      return (b0 | b1) !== 0
    case PT_TIME: {
      const high = b4 + b5 * 0x100 + b6 * 0x1_0000 + b7 * 0x100_0000
      // 100 Nanosekunden seit 1601; auf die Millisekunde genau reicht
      return Math.round((high * 0x1_0000_0000 + low) / 10_000) - EPOCH_GAP_MS
    }
    default:
      return bytes.slice()
  }
}

function freeValue(type: number, bytes: Uint8Array, codepage: number): MapiValue {
  if (type === PT_STRING8) return untilNull(decodeBytes(bytes, codepage))
  if (type === PT_UNICODE) return untilNull(decodeUtf16(bytes))
  return bytes.slice()
}

function guidText(bytes: Uint8Array): string {
  const hex = (order: number[]) =>
    order.map((index) => (bytes[index] ?? 0).toString(16).padStart(2, '0')).join('')
  // Die ersten drei Gruppen stehen mit dem niedrigsten Byte voran
  return [
    hex([3, 2, 1, 0]),
    hex([5, 4]),
    hex([7, 6]),
    hex([8, 9]),
    hex([10, 11, 12, 13, 14, 15]),
  ].join('-')
}

/** Liest einen Block von Angaben in `props`; was gelesen ist, bleibt, auch wenn er früh endet */
function readBlock(reader: Reader, codepage: number, props: MapiProps): void {
  const count = reader.u32()
  for (let index = 0; index < count; index += 1) {
    const fullType = reader.u16()
    const id = reader.u16()
    let key = propKey(id)
    if (id >= 0x8000) {
      const guid = guidText(reader.take(16))
      const kind = reader.u32()
      if (kind === 0) {
        key = namedKey(guid, reader.u32())
      } else if (kind === 1) {
        const length = reader.u32()
        key = namedKey(guid, untilNull(decodeUtf16(reader.take(length))))
        reader.pad(length)
      } else {
        throw new End()
      }
    }
    const type = fullType & ~MULTIPLE
    const isMultiple = (fullType & MULTIPLE) !== 0
    const values: MapiValue[] = []
    if (FREE.has(type)) {
      const parts = reader.u32()
      for (let part = 0; part < parts; part += 1) {
        const length = reader.u32()
        values.push(freeValue(type, reader.take(length), codepage))
        reader.pad(length)
      }
    } else if (FIXED[type] !== undefined) {
      const parts = isMultiple ? reader.u32() : 1
      for (let part = 0; part < parts; part += 1) {
        values.push(fixedValue(type, reader.take(FIXED[type])))
      }
    } else {
      // Unbekannte Art: Ihre Länge ist nicht bekannt, der Rest des Blocks nicht lesbar
      throw new End()
    }
    const [first] = values
    if (isMultiple || values.length > 1) props.set(key, values)
    else if (first !== undefined) props.set(key, first)
  }
}

/**
 * Liest die Datei. Liefert `null`, wenn sie nicht mit der Kennung von `winmail.dat` beginnt.
 * Eine abgeschnittene oder verfälschte Datei liefert, was bis dahin lesbar war.
 */
export const readTnef = (bytes: Uint8Array): TnefFile | null => readNested(bytes, 0)

/** Die eingebettete Nachricht eines Anhangs; `null`, wenn er keine enthält oder zu tief liegt */
function embeddedIn(props: MapiProps, depth: number): TnefFile | null {
  const object = bytesOf(props, propKey(PR_ATTACH_DATA_OBJECT))
  if (!object || depth >= MAX_DEPTH || object.length <= 16) return null
  if (guidText(object.subarray(0, 16)) !== MESSAGE_IID) return null
  return readNested(object.subarray(16), depth + 1)
}

function readNested(bytes: Uint8Array, depth: number): TnefFile | null {
  const reader = new Reader(bytes)
  const file: TnefFile = {
    messageClass: '',
    props: new Map(),
    recipients: [],
    attachments: [],
    codepage: 1252,
    attributes: new Map(),
    isTruncated: false,
  }
  /** Führt `read` aus; scheitert es am Inhalt, ist die Datei als unvollständig vermerkt */
  const guarded = (read: () => void) => {
    try {
      read()
    } catch {
      file.isTruncated = true
    }
  }
  try {
    if (reader.u32() !== SIGNATURE) return null
    reader.u16()
  } catch {
    return null
  }
  guarded(() => {
    while (reader.left > 0) {
      const level = reader.u8()
      const id = reader.u32()
      const length = reader.u32()
      if (level !== 1 && level !== 2) throw new End()
      const data = reader.take(length)
      // Die Prüfsumme wird nicht geprüft: Manche Programme schreiben sie falsch
      reader.u16()
      if (level === 2) {
        // Jeder Anhang beginnt mit dieser Zeile; seine Daten werden nicht ausgepackt
        if (id === ATT_ATTACH_REND) {
          file.attachments.push({ props: new Map(), embedded: null, title: '' })
        }
        const current = file.attachments.at(-1)
        if (id === ATT_ATTACH_TITLE && current) {
          current.title = untilNull(decodeBytes(data, file.codepage))
        }
        if (id === ATT_ATTACHMENT && current) {
          guarded(() => readBlock(new Reader(data), file.codepage, current.props))
          current.embedded = embeddedIn(current.props, depth)
        }
        continue
      }
      file.attributes.set(id, data)
      if (id === ATT_CODEPAGE && data.length >= 4) {
        file.codepage = new Reader(data).u32() || file.codepage
      } else if (id === ATT_MESSAGE_CLASS) {
        file.messageClass = untilNull(decodeBytes(data, 1252))
      } else if (id === ATT_PROPS) {
        guarded(() => readBlock(new Reader(data), file.codepage, file.props))
      } else if (id === ATT_RECIPIENTS) {
        guarded(() => {
          const table = new Reader(data)
          const count = table.u32()
          for (let index = 0; index < count; index += 1) {
            const recipient: MapiProps = new Map()
            file.recipients.push(recipient)
            readBlock(table, file.codepage, recipient)
          }
        })
      }
    }
  })
  file.messageClass ||= textOf(file.props, propKey(PR_MESSAGE_CLASS)) ?? ''
  return file
}

const firstOf = (props: MapiProps, key: string): MapiValue | undefined => {
  const value = props.get(key)
  return Array.isArray(value) ? value[0] : value
}

export function textOf(props: MapiProps, key: string): string | null {
  const value = firstOf(props, key)
  return typeof value === 'string' ? value : null
}

export function numberOf(props: MapiProps, key: string): number | null {
  const value = firstOf(props, key)
  return typeof value === 'number' ? value : null
}

export function flagOf(props: MapiProps, key: string): boolean | null {
  const value = firstOf(props, key)
  return typeof value === 'boolean' ? value : null
}

/** Ein Zeitpunkt, in Millisekunden seit 1970 */
export const timeOf = numberOf

export function bytesOf(props: MapiProps, key: string): Uint8Array | null {
  const value = firstOf(props, key)
  return value instanceof Uint8Array ? value : null
}
