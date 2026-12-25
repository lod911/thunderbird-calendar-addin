import { describe, expect, it } from 'vitest'
import {
  APPOINTMENT,
  ATT,
  attachment,
  MEETING,
  named,
  PT,
  prop,
  propBlock,
  tnefFile,
} from '../../../tests/support/tnef'
import { bytesOf, flagOf, namedKey, numberOf, propKey, readTnef, textOf, timeOf } from './tnef'
import { guidBytes, MESSAGE_IID, type TnefParts, tnefFile as writeTnef } from './write'

const REQUEST = 'IPM.Microsoft Schedule.MtgReq'
const start = new Date(Date.UTC(2027, 3, 13, 8, 0))

describe('winmail.dat lesen: der Behälter (MS-OXTNEF)', () => {
  it('liest die Art der Nachricht und Angaben jeder Art', () => {
    const file = readTnef(
      tnefFile({
        messageClass: REQUEST,
        props: [
          prop(PT.unicode, 0x0037, 'Workshop «Zürich»'),
          prop(PT.string8, 0x0042, 'Rita Müller'),
          prop(PT.long, 0x0062, 123456),
          prop(PT.short, 0x0026, 7),
          prop(PT.flag, 0x0063, true),
          prop(PT.time, 0x0060, start),
          prop(PT.binary, 0x1009, Uint8Array.of(1, 2, 3)),
        ],
      }),
    )

    expect(file).toMatchObject({ messageClass: REQUEST, codepage: 1252, isTruncated: false })
    const props = file?.props ?? new Map()
    expect(textOf(props, propKey(0x0037))).toBe('Workshop «Zürich»')
    expect(textOf(props, propKey(0x0042))).toBe('Rita Müller')
    expect(numberOf(props, propKey(0x0062))).toBe(123456)
    expect(numberOf(props, propKey(0x0026))).toBe(7)
    expect(flagOf(props, propKey(0x0063))).toBe(true)
    expect(timeOf(props, propKey(0x0060))).toBe(start.getTime())
    expect(bytesOf(props, propKey(0x1009))).toEqual(Uint8Array.of(1, 2, 3))
  })

  it('gibt nichts zurück, wenn eine Angabe fehlt oder von anderer Art ist', () => {
    const props = readTnef(tnefFile({ props: [prop(PT.long, 0x0062, 5)] }))?.props ?? new Map()

    expect(textOf(props, propKey(0x0062))).toBeNull()
    expect(timeOf(props, propKey(0x0037))).toBeNull()
    expect(numberOf(props, propKey(0x0037))).toBeNull()
    expect(flagOf(props, propKey(0x0037))).toBeNull()
    expect(bytesOf(props, propKey(0x0037))).toBeNull()
  })

  it('liest benannte Angaben, mit Nummer und mit Namen', () => {
    const file = readTnef(
      tnefFile({
        props: [
          named(APPOINTMENT, PT.unicode, 0x8208, 'Raum 4'),
          named(MEETING, PT.binary, 0x0003, Uint8Array.of(9, 9)),
          { type: PT.unicode, id: 0, guid: MEETING, name: 'Eigenes', value: 'Wert' },
          prop(PT.unicode, 0x0037, 'Danach'),
        ],
      }),
    )
    const props = file?.props ?? new Map()

    expect(textOf(props, namedKey(APPOINTMENT, 0x8208))).toBe('Raum 4')
    expect(bytesOf(props, namedKey(MEETING, 0x0003))).toEqual(Uint8Array.of(9, 9))
    expect(textOf(props, namedKey(MEETING, 'Eigenes'))).toBe('Wert')
    expect(textOf(props, propKey(0x0037))).toBe('Danach')
  })

  it('liest Texte ohne Unicode im Zeichensatz der Datei', () => {
    const file = readTnef(
      tnefFile({ codepage: 1250, props: [prop(PT.string8, 0x0037, 'Sch\u00f8n')] }),
    )

    // Byte F8 ist in Windows-1250 ein «ř», in Windows-1252 ein «ø»
    expect(file?.codepage).toBe(1250)
    expect(textOf(file?.props ?? new Map(), propKey(0x0037))).toBe('Schřn')
  })

  it('liest die Empfänger', () => {
    const file = readTnef(
      tnefFile({
        recipients: [
          [prop(PT.unicode, 0x3001, 'Ben Muster'), prop(PT.unicode, 0x39fe, 'ben@example.com')],
          [prop(PT.unicode, 0x3001, 'Anna Beispiel'), prop(PT.long, 0x0c15, 2)],
        ],
      }),
    )

    expect(file?.recipients.map((each) => textOf(each, propKey(0x3001)))).toEqual([
      'Ben Muster',
      'Anna Beispiel',
    ])
    expect(numberOf(file?.recipients[1] ?? new Map(), propKey(0x0c15))).toBe(2)
  })

  it('führt die Zeilen der Nachricht auch roh', () => {
    const file = readTnef(tnefFile({ extra: [{ id: ATT.subject, data: [0x48, 0x69, 0] }] }))

    expect(file?.attributes.get(ATT.subject)).toEqual(Uint8Array.of(0x48, 0x69, 0))
  })

  it('überspringt Anhänge, ohne sie auszupacken', () => {
    const file = readTnef(
      tnefFile({
        messageClass: REQUEST,
        extra: [...attachment('bild.png', 200_000), { id: ATT.subject, data: [0x48, 0] }],
      }),
    )

    expect(file?.isTruncated).toBe(false)
    expect(file?.attributes.has(ATT.attachData)).toBe(false)
    expect(file?.attributes.has(ATT.subject)).toBe(true)
  })

  it('führt Anhänge ohne eigene Angaben mit dem Titel ihrer Zeile', () => {
    const file = readTnef(tnefFile({ extra: attachment('bild.png', 10) }))

    expect(file?.attachments).toEqual([{ props: new Map(), embedded: null, title: 'bild.png' }])
  })

  it('liest den Titel eines Anhangs im Zeichensatz der Datei', () => {
    const file = readTnef(
      tnefFile({
        codepage: 1252,
        extra: [
          { level: 2, id: ATT.attachRendData, data: new Uint8Array(14) },
          // «Grüsse.txt» in Windows-1252
          {
            level: 2,
            id: ATT.attachTitle,
            data: [0x47, 0x72, 0xfc, 0x73, 0x73, 0x65, 0x2e, 0x74, 0x78, 0x74, 0],
          },
        ],
      }),
    )

    expect(file?.attachments[0]?.title).toBe('Grüsse.txt')
  })

  it('liest eine eingebettete Nachricht aus einem Anhang', () => {
    const inner = { messageClass: 'IPM.Task', props: [prop(PT.unicode, 0x0037, 'Belege')] }
    const file = readTnef(
      writeTnef({
        messageClass: 'IPM.TaskRequest',
        embedded: [
          { title: 'Belege', message: inner },
          { title: 'Zweite', message: { messageClass: 'IPM.Note' } },
        ],
      }),
    )

    expect(file?.isTruncated).toBe(false)
    expect(file?.attachments).toHaveLength(2)
    const [first, second] = file?.attachments ?? []
    expect(textOf(first?.props ?? new Map(), propKey(0x3001))).toBe('Belege')
    expect(numberOf(first?.props ?? new Map(), propKey(0x3705))).toBe(5)
    expect(first?.embedded).toMatchObject({ messageClass: 'IPM.Task', isTruncated: false })
    expect(textOf(first?.embedded?.props ?? new Map(), propKey(0x0037))).toBe('Belege')
    expect(second?.embedded?.messageClass).toBe('IPM.Note')
    // Die Zeilen der Anhänge zählen nicht zu denen der Nachricht
    expect(file?.attributes.has(ATT.attachment)).toBe(false)
  })

  it('packt nur aus, was sich als Nachricht ausweist', () => {
    const rendering = { level: 2, id: ATT.attachRendData, data: new Uint8Array(14) }
    const withObject = (data: Uint8Array) =>
      readTnef(
        tnefFile({
          extra: [
            rendering,
            { level: 2, id: ATT.attachment, data: propBlock([prop(PT.object, 0x3701, data)]) },
          ],
        }),
      )?.attachments[0]

    // Eine andere Kennung als «Nachricht»; zu kurz für eine Kennung; Kennung ohne Datei
    expect(withObject(new Uint8Array(40).fill(7))?.embedded).toBeNull()
    expect(withObject(Uint8Array.of(1, 2, 3))?.embedded).toBeNull()
    expect(withObject(Uint8Array.from(guidBytes(MESSAGE_IID)))?.embedded).toBeNull()
  })

  it('folgt eingebetteten Nachrichten nur wenige Stufen tief', () => {
    let message: TnefParts = { messageClass: 'IPM.Note' }
    for (let depth = 0; depth < 8; depth += 1) {
      message = { messageClass: 'IPM.Note', embedded: [{ title: 'x', message }] }
    }
    let file = readTnef(writeTnef(message))
    let depth = 0
    while (file?.attachments[0]?.embedded) {
      file = file.attachments[0].embedded
      depth += 1
    }

    expect(depth).toBe(3)
  })

  it('stört sich nicht an einer falschen Prüfsumme', () => {
    const file = readTnef(
      tnefFile({ extra: [{ id: ATT.subject, data: [0x48, 0], badChecksum: true }] }),
    )

    expect(file?.attributes.has(ATT.subject)).toBe(true)
    expect(file?.isTruncated).toBe(false)
  })
})

describe('winmail.dat lesen: kaputte Dateien', () => {
  const whole = tnefFile({
    messageClass: REQUEST,
    props: [prop(PT.unicode, 0x0037, 'Workshop'), prop(PT.time, 0x0060, start)],
  })

  it('erkennt, was kein winmail.dat ist', () => {
    expect(readTnef(new Uint8Array(0))).toBeNull()
    expect(readTnef(Uint8Array.of(0x78, 0x9f, 0x3e))).toBeNull()
    expect(readTnef(new TextEncoder().encode('BEGIN:VCALENDAR'))).toBeNull()
  })

  it('liest eine abgeschnittene Datei, so weit sie reicht, und vermerkt es', () => {
    for (let length = 6; length < whole.length; length += 1) {
      expect(readTnef(whole.slice(0, length)), `Länge ${length}`).not.toBeNull()
    }
    // Mitten in den Angaben abgeschnitten: Die Art der Nachricht stand schon davor
    expect(readTnef(whole.slice(0, whole.length - 5))).toMatchObject({
      messageClass: REQUEST,
      isTruncated: true,
    })
    expect(readTnef(whole.slice(0, 8))).toMatchObject({ messageClass: '', isTruncated: true })
  })

  it('glaubt keiner Länge, die über das Ende der Datei hinausgeht', () => {
    const lying = whole.slice()
    // Länge der ersten Zeile (Fassung) auf vier Milliarden
    lying.set([0xff, 0xff, 0xff, 0xff], 6 + 5)

    expect(readTnef(lying)).toMatchObject({ isTruncated: true, messageClass: '' })
  })

  it('bricht einen Block von Angaben ab, der mehr verspricht, als er hat', () => {
    const block = propBlock([prop(PT.unicode, 0x0037, 'Workshop')])
    block.set([0xff, 0xff, 0xff, 0x7f], 0)
    const file = readTnef(tnefFile({ extra: [{ id: ATT.props, data: block }] }))

    expect(textOf(file?.props ?? new Map(), propKey(0x0037))).toBe('Workshop')
    expect(file?.isTruncated).toBe(true)
  })

  it('behält bei einer unbekannten Art von Angabe, was davor stand', () => {
    const good = propBlock([prop(PT.unicode, 0x0037, 'Workshop')])
    const block = new Uint8Array(good.length + 8)
    block.set(good)
    block.set([2, 0, 0, 0], 0)
    // Art 0x7777 gibt es nicht
    block.set([0x77, 0x77, 0x01, 0x00, 1, 2, 3, 4], good.length)
    const file = readTnef(tnefFile({ extra: [{ id: ATT.props, data: block }] }))

    expect(textOf(file?.props ?? new Map(), propKey(0x0037))).toBe('Workshop')
    expect(file?.isTruncated).toBe(true)
  })

  it('endet bei jedem Inhalt, ohne zu werfen', () => {
    let seed = 20270413
    const random = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fff_ffff
      return seed
    }
    for (let round = 0; round < 300; round += 1) {
      const noisy = whole.slice()
      // Einige Bytes hinter der Kennung verfälschen
      for (let change = 0; change < 1 + (round % 6); change += 1) {
        noisy[6 + (random() % (noisy.length - 6))] = random() & 0xff
      }
      expect(() => readTnef(noisy)).not.toThrow()
    }
    const garbage = Uint8Array.from({ length: 4000 }, () => random() & 0xff)
    garbage.set([0x78, 0x9f, 0x3e, 0x22], 0)
    expect(() => readTnef(garbage)).not.toThrow()
  })
})
