// Texte ohne Unicode in `winmail.dat` stehen im Zeichensatz des Absenders (Windows-Nummer).

const LABELS: Record<number, string> = {
  437: 'ibm866',
  866: 'ibm866',
  874: 'windows-874',
  932: 'shift_jis',
  936: 'gbk',
  949: 'euc-kr',
  950: 'big5',
  20127: 'utf-8',
  20866: 'koi8-r',
  28591: 'windows-1252',
  28592: 'iso-8859-2',
  28605: 'iso-8859-15',
  65001: 'utf-8',
}

const decoders = new Map<number, TextDecoder>()

function decoderFor(codepage: number): TextDecoder {
  const known = decoders.get(codepage)
  if (known) return known
  const label = codepage >= 1250 && codepage <= 1258 ? `windows-${codepage}` : LABELS[codepage]
  let decoder: TextDecoder
  try {
    decoder = new TextDecoder(label ?? 'windows-1252')
  } catch {
    decoder = new TextDecoder('windows-1252')
  }
  decoders.set(codepage, decoder)
  return decoder
}

/** Unbekannte Nummern gelten als Windows-1252 (Westeuropa) */
export const decodeBytes = (bytes: Uint8Array, codepage: number): string =>
  decoderFor(codepage).decode(bytes)

export const decodeUtf16 = (bytes: Uint8Array): string => new TextDecoder('utf-16le').decode(bytes)
