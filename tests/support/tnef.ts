// Erfundene Dateien `winmail.dat` für die Prüfungen, gebaut nach der öffentlichen Beschreibung
// des Formats (MS-OXTNEF, MS-OXRTFCP, MS-OXCICAL). Kein Byte stammt aus einer echten Mail.
// Geschrieben wird mit dem Schreiber des Add-ins; hier steht nur, was allein die Prüfungen
// brauchen: falsche Prüfsummen, lose Zeilen, verpackter Text.
import {
  ATT,
  Bytes,
  latin1,
  PT,
  prop,
  propBlock,
  type TnefAttribute,
  type TnefParts,
  writeAttribute,
  writeMessage,
} from '../../src/core/tnef/write'

export {
  ATT,
  named,
  PT,
  prop,
  propBlock,
  type TnefProp,
  type TnefValue,
} from '../../src/core/tnef/write'

/** Die zwei Gruppen benannter Angaben, in denen Outlook Termine führt */
export const APPOINTMENT = '00062002-0000-0000-c000-000000000046'
export const MEETING = '6ed8da90-450b-101b-98da-00aa003f1305'

export interface LooseAttribute extends TnefAttribute {
  /** Falsche Prüfsumme schreiben */
  badChecksum?: boolean
}

export interface LooseParts extends TnefParts {
  /** Weitere Zeilen, z. B. ein Anhang */
  extra?: LooseAttribute[]
}

/** Baut die Datei: Kennung, Schlüssel, dann Zeile um Zeile */
export function tnefFile({ extra = [], ...parts }: LooseParts): Uint8Array {
  const out = new Bytes()
  writeMessage(out, parts)
  for (const { badChecksum, ...attribute } of extra) {
    writeAttribute(out, attribute, badChecksum ? 1 : 0)
  }
  return out.done()
}

/** Ein Anhang in der Datei: Der Leser soll ihn überspringen, nicht auspacken */
export const attachment = (name: string, size: number): LooseAttribute[] => [
  { level: 2, id: ATT.attachRendData, data: new Uint8Array(14) },
  { level: 2, id: ATT.attachTitle, data: latin1(`${name}\0`) },
  { level: 2, id: ATT.attachData, data: new Uint8Array(size).fill(0x41) },
]

/**
 * Eine Datei im `winmail.dat`, wie Outlook sie anhängt: mit ihren Angaben. `hidden`: ein Bild im
 * Text. Ein leerer `name` lässt den langen Namen weg.
 */
export const fileAttachment = (
  name: string,
  { short, display, hidden = false }: { short?: string; display?: string; hidden?: boolean } = {},
): LooseAttribute[] => [
  { level: 2, id: ATT.attachRendData, data: new Uint8Array(14) },
  { level: 2, id: ATT.attachData, data: new Uint8Array(32).fill(0x41) },
  {
    level: 2,
    id: ATT.attachment,
    data: propBlock([
      prop(PT.long, 0x3705, 1),
      ...(name ? [prop(PT.unicode, 0x3707, name)] : []),
      ...(short ? [prop(PT.string8, 0x3704, short)] : []),
      ...(display ? [prop(PT.unicode, 0x3001, display)] : []),
      ...(hidden ? [prop(PT.flag, 0x7ffe, true)] : []),
    ]),
  },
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
