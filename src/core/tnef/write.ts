// Schreiber für `winmail.dat` (TNEF), nach der öffentlichen Beschreibung des Formats (MS-OXTNEF).
// Reine Logik, ohne Paket (V171). Er schreibt, was der Leser nebenan liest: Kopf, Angaben,
// Empfänger und Anhänge mit eingebetteter Nachricht.

export const PT = {
  short: 0x0002,
  long: 0x0003,
  double: 0x0005,
  flag: 0x000b,
  object: 0x000d,
  string8: 0x001e,
  unicode: 0x001f,
  time: 0x0040,
  binary: 0x0102,
} as const

export type TnefValue = number | boolean | string | Uint8Array | Date

export interface TnefProp {
  type: number
  /** Nummer der Angabe; bei benannten Angaben die Nummer innerhalb ihrer Gruppe */
  id: number
  /** Gruppe einer benannten Angabe */
  guid?: string
  /** Benannte Angabe mit Namen statt Nummer */
  name?: string
  value: TnefValue
}

export const prop = (type: number, id: number, value: TnefValue): TnefProp => ({ type, id, value })
export const named = (guid: string, type: number, id: number, value: TnefValue): TnefProp => ({
  type,
  id,
  guid,
  value,
})

/** Sammelt Bytes; Zahlen stehen mit dem niedrigsten Byte voran */
export class Bytes {
  private readonly parts: number[] = []

  u8(value: number): this {
    this.parts.push(value & 0xff)
    return this
  }

  u16(value: number): this {
    return this.u8(value).u8(value >>> 8)
  }

  u32(value: number): this {
    return this.u16(value & 0xffff).u16(value >>> 16)
  }

  raw(bytes: ArrayLike<number>): this {
    for (let index = 0; index < bytes.length; index += 1) this.u8(bytes[index] ?? 0)
    return this
  }

  /** Füllt auf ein Vielfaches von vier Bytes auf */
  pad(): this {
    while (this.parts.length % 4 !== 0) this.u8(0)
    return this
  }

  get length(): number {
    return this.parts.length
  }

  done(): Uint8Array {
    return Uint8Array.from(this.parts)
  }
}

/** Ein Byte je Zeichen; was darin keinen Platz hat, wird zum Fragezeichen */
export const latin1 = (text: string): number[] =>
  [...text].map((char) => {
    const code = char.charCodeAt(0)
    return code > 0xff || char.length > 1 ? 0x3f : code
  })

const utf16 = (text: string): number[] => {
  const bytes: number[] = []
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    bytes.push(code & 0xff, code >>> 8)
  }
  return bytes
}

/** Windows-Zeit: 100 Nanosekunden seit 1601, als zwei Zahlen zu 32 Bit */
function fileTime(date: Date): [number, number] {
  const ticks = (BigInt(date.getTime()) + 11_644_473_600_000n) * 10_000n
  return [Number(ticks & 0xffff_ffffn), Number(ticks >> 32n)]
}

export function guidBytes(guid: string): number[] {
  const hex = guid.replaceAll('-', '')
  const byte = (index: number) => Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16)
  // Die ersten drei Gruppen stehen mit dem niedrigsten Byte voran
  return [3, 2, 1, 0, 5, 4, 7, 6, 8, 9, 10, 11, 12, 13, 14, 15].map(byte)
}

function writeProp(out: Bytes, { type, id, guid, name, value }: TnefProp): void {
  out.u16(type)
  if (guid === undefined) {
    out.u16(id)
  } else {
    out.u16(0x8000 + (id & 0x0fff)).raw(guidBytes(guid))
    if (name === undefined) {
      out.u32(0).u32(id)
    } else {
      const text = utf16(`${name}\0`)
      out.u32(1).u32(text.length).raw(text).pad()
    }
  }
  const variable = (bytes: ArrayLike<number>) => out.u32(1).u32(bytes.length).raw(bytes).pad()
  switch (type) {
    case PT.short:
      out.u16(Number(value)).u16(0)
      break
    case PT.long:
      out.u32(Number(value))
      break
    case PT.double:
      out.raw(new Uint8Array(new Float64Array([Number(value)]).buffer))
      break
    case PT.flag:
      out.u16(value ? 1 : 0).u16(0)
      break
    case PT.time: {
      const [low, high] = fileTime(value as Date)
      out.u32(low).u32(high)
      break
    }
    case PT.string8:
      variable(latin1(`${String(value)}\0`))
      break
    case PT.unicode:
      variable(utf16(`${String(value)}\0`))
      break
    case PT.binary:
    case PT.object:
      variable(value as Uint8Array)
      break
    default:
      throw new Error(`Art der Angabe nicht vorgesehen: ${type}`)
  }
}

/** Ein Block von Angaben, wie er im Kopf der Datei, je Empfänger und je Anhang steht */
export function propBlock(props: TnefProp[]): Uint8Array {
  const out = new Bytes().u32(props.length)
  for (const each of props) writeProp(out, each)
  return out.done()
}

export const ATT = {
  from: 0x0000_8000,
  subject: 0x0001_8004,
  dateSent: 0x0003_8005,
  messageClass: 0x0007_8008,
  body: 0x0002_800c,
  dateStart: 0x0003_0006,
  dateEnd: 0x0003_0007,
  version: 0x0008_9006,
  codepage: 0x0006_9007,
  props: 0x0006_9003,
  recipients: 0x0006_9004,
  attachRendData: 0x0006_9002,
  attachment: 0x0006_9005,
  attachData: 0x0006_800f,
  attachTitle: 0x0001_8010,
} as const

export interface TnefAttribute {
  /** 1: zur Nachricht, 2: zu einem Anhang */
  level?: number
  id: number
  data: ArrayLike<number>
}

/** Eine Zeile der Datei: Stufe, Nummer, Länge, Inhalt, Prüfsumme */
export function writeAttribute(out: Bytes, { level = 1, id, data }: TnefAttribute, sum = 0): void {
  let checksum = sum
  for (let index = 0; index < data.length; index += 1) checksum += data[index] ?? 0
  out
    .u8(level)
    .u32(id)
    .u32(data.length)
    .raw(data)
    .u16(checksum & 0xffff)
}

const SIGNATURE = 0x223e_9f78
/** Kennung «Nachricht» (IID_IMessage): So beginnt eine eingebettete Nachricht in einem Anhang */
export const MESSAGE_IID = '00020307-0000-0000-c000-000000000046'
const PR_ATTACH_DATA_OBJECT = 0x3701
const PR_ATTACH_METHOD = 0x3705
const PR_RENDERING_POSITION = 0x370b
const PR_DISPLAY_NAME = 0x3001
const ATTACH_EMBEDDED_MESSAGE = 5

export interface TnefParts {
  /** z. B. `IPM.Microsoft Schedule.MtgReq`; ohne Angabe fehlt die Zeile */
  messageClass?: string
  props?: TnefProp[]
  /** Je Empfänger ein Block von Angaben */
  recipients?: TnefProp[][]
  /** Zeichensatz für Texte ohne Unicode */
  codepage?: number
  /** Eingebettete Nachrichten, je eine als Anhang */
  embedded?: { title: string; message: TnefParts }[]
}

/** Schreibt Kennung, Schlüssel und die Zeilen der Nachricht in `out` */
export function writeMessage(out: Bytes, parts: TnefParts): void {
  const { messageClass, props, recipients, codepage = 1252 } = parts
  out.u32(SIGNATURE).u16(0x0001)
  writeAttribute(out, { id: ATT.version, data: new Bytes().u32(0x0001_0000).done() })
  writeAttribute(out, { id: ATT.codepage, data: new Bytes().u32(codepage).u32(0).done() })
  if (messageClass !== undefined) {
    writeAttribute(out, { id: ATT.messageClass, data: latin1(`${messageClass}\0`) })
  }
  if (props) writeAttribute(out, { id: ATT.props, data: propBlock(props) })
  if (recipients) {
    const table = new Bytes().u32(recipients.length)
    for (const each of recipients) table.raw(propBlock(each))
    writeAttribute(out, { id: ATT.recipients, data: table.done() })
  }
}

/** Die Zeilen eines Anhangs, der eine ganze Nachricht enthält */
function writeEmbedded(out: Bytes, title: string, message: TnefParts): void {
  // Art «Datei», ohne Platz im Text, ohne Bild
  const rendering = new Bytes().u16(1).u32(0xffff_ffff).u16(0).u16(0).u32(0).done()
  writeAttribute(out, { level: 2, id: ATT.attachRendData, data: rendering })
  const inner = new Bytes().raw(guidBytes(MESSAGE_IID)).raw(tnefFile(message)).done()
  writeAttribute(out, {
    level: 2,
    id: ATT.attachment,
    data: propBlock([
      prop(PT.long, PR_ATTACH_METHOD, ATTACH_EMBEDDED_MESSAGE),
      prop(PT.long, PR_RENDERING_POSITION, 0xffff_ffff),
      prop(PT.unicode, PR_DISPLAY_NAME, title),
      prop(PT.object, PR_ATTACH_DATA_OBJECT, inner),
    ]),
  })
}

/** Baut die Datei: Kennung, Schlüssel, dann Zeile um Zeile; Anhänge zuletzt */
export function tnefFile(parts: TnefParts): Uint8Array {
  const out = new Bytes()
  writeMessage(out, parts)
  for (const { title, message } of parts.embedded ?? []) writeEmbedded(out, title, message)
  return out.done()
}
