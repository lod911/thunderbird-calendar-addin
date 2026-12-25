// Erfundene Dateien `winmail.dat` für die Prüfungen, gebaut nach der öffentlichen Beschreibung
// des Formats (MS-OXTNEF, MS-OXRTFCP, MS-OXCICAL). Kein Byte stammt aus einer echten Mail.

export const PT = {
  short: 0x0002,
  long: 0x0003,
  flag: 0x000b,
  string8: 0x001e,
  unicode: 0x001f,
  time: 0x0040,
  binary: 0x0102,
} as const

/** Die zwei Gruppen benannter Angaben, in denen Outlook Termine führt */
export const APPOINTMENT = '00062002-0000-0000-c000-000000000046'
export const MEETING = '6ed8da90-450b-101b-98da-00aa003f1305'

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

class Bytes {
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

const latin1 = (text: string): number[] => [...text].map((char) => char.charCodeAt(0) & 0xff)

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

function guidBytes(guid: string): number[] {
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
      variable(value as Uint8Array)
      break
    default:
      throw new Error(`Art der Angabe nicht vorgesehen: ${type}`)
  }
}

/** Ein Block von Angaben, wie er im Kopf der Datei und je Empfänger steht */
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
  attachData: 0x0006_800f,
  attachTitle: 0x0001_8010,
} as const

export interface TnefAttribute {
  /** 1: zur Nachricht, 2: zu einem Anhang */
  level?: number
  id: number
  data: ArrayLike<number>
  /** Falsche Prüfsumme schreiben */
  badChecksum?: boolean
}

function writeAttribute(out: Bytes, { level = 1, id, data, badChecksum }: TnefAttribute): void {
  let sum = badChecksum ? 1 : 0
  for (let index = 0; index < data.length; index += 1) sum += data[index] ?? 0
  out
    .u8(level)
    .u32(id)
    .u32(data.length)
    .raw(data)
    .u16(sum & 0xffff)
}

export interface TnefParts {
  /** z. B. `IPM.Microsoft Schedule.MtgReq`; ohne Angabe fehlt die Zeile */
  messageClass?: string
  props?: TnefProp[]
  /** Je Empfänger ein Block von Angaben */
  recipients?: TnefProp[][]
  /** Zeichensatz für Texte ohne Unicode */
  codepage?: number
  /** Weitere Zeilen, z. B. ein Anhang */
  extra?: TnefAttribute[]
}

/** Baut die Datei: Kennung, Schlüssel, dann Zeile um Zeile */
export function tnefFile({
  messageClass,
  props,
  recipients,
  codepage = 1252,
  extra = [],
}: TnefParts): Uint8Array {
  const out = new Bytes().u32(0x223e_9f78).u16(0x0001)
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
  for (const attribute of extra) writeAttribute(out, attribute)
  return out.done()
}

/** Ein Anhang in der Datei: Der Leser soll ihn überspringen, nicht auspacken */
export const attachment = (name: string, size: number): TnefAttribute[] => [
  { level: 2, id: ATT.attachRendData, data: new Uint8Array(14) },
  { level: 2, id: ATT.attachTitle, data: latin1(`${name}\0`) },
  { level: 2, id: ATT.attachData, data: new Uint8Array(size).fill(0x41) },
]

const GLOBAL_ID_START = [
  0x04, 0x00, 0x00, 0x00, 0x82, 0x00, 0xe0, 0x00, 0x74, 0xc5, 0xb7, 0x10, 0x1a, 0x82, 0xe0, 0x08,
]

/**
 * Die Kennung des Termins, wie Outlook sie führt. Mit `uid` stammt der Termin aus einem anderen
 * Programm: Dessen Kennung steht dann lesbar darin. `instance`: Tag eines einzelnen Vorkommens.
 */
export function globalObjectId({
  uid,
  data = [0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88],
  instance,
}: {
  uid?: string
  data?: number[]
  instance?: { year: number; month: number; day: number }
} = {}): Uint8Array {
  const payload =
    uid === undefined
      ? data
      : [...latin1('vCal-Uid'), 0x01, 0x00, 0x00, 0x00, ...latin1(`${uid}\0`)]
  const out = new Bytes().raw(GLOBAL_ID_START)
  if (instance)
    out
      .u8(instance.year >>> 8)
      .u8(instance.year)
      .u8(instance.month)
      .u8(instance.day)
  else out.u32(0)
  return out.u32(0x1234_5678).u32(0x01db_0000).u32(0).u32(0).u32(payload.length).raw(payload).done()
}

/**
 * Formatierter Text, verpackt wie in `winmail.dat`, aber ohne zu verdichten: Jedes Zeichen steht
 * für sich, am Schluss die Marke für das Ende.
 */
export function packedRtf(rtf: string): Uint8Array {
  const input = latin1(rtf)
  const body = new Bytes()
  for (let index = 0; index < input.length; index += 8) {
    const chunk = input.slice(index, index + 8)
    // Sind es weniger als acht, folgt im selben Block die Marke für das Ende
    body.u8(chunk.length < 8 ? 1 << chunk.length : 0).raw(chunk)
    if (chunk.length < 8) return finish(body, input.length)
  }
  body.u8(1)
  return finish(body, input.length)
}

const DICTIONARY_LENGTH = 207

function finish(body: Bytes, rawLength: number): Uint8Array {
  // Die Marke: ein Verweis auf die Stelle, an der als Nächstes geschrieben würde
  const position = (DICTIONARY_LENGTH + rawLength) % 4096
  body.u8(position >>> 4).u8((position & 0x0f) << 4)
  const packed = body.done()
  return new Bytes()
    .u32(packed.length + 12)
    .u32(rawLength)
    .u32(0x7546_5a4c)
    .u32(0)
    .raw(packed)
    .done()
}

/** Formatierter Text ohne Verpackung (Art «MELA») */
export function plainRtf(rtf: string): Uint8Array {
  const input = latin1(rtf)
  return new Bytes()
    .u32(input.length + 12)
    .u32(input.length)
    .u32(0x414c_454d)
    .u32(0)
    .raw(input)
    .done()
}
