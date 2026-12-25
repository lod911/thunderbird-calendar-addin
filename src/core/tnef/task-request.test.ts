import { describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import type { Item } from '../calendar/types'
import { COMMON, TASK, taskRequestTnef } from './task-request'
import { bytesOf, flagOf, namedKey, numberOf, propKey, readTnef, textOf, timeOf } from './tnef'

const at = (day: number, hour = 0, minute = 0) => new Date(2027, 0, day, hour, minute).getTime()
const task = (fields: Partial<Item> = {}): Item =>
  item({
    id: 'belege-7',
    type: 'task',
    title: 'Belege prüfen «Q4»',
    startMs: at(14, 8),
    endMs: at(14, 8, 30),
    descriptionText: 'Bitte bis Ende Monat.\nDanke',
    ...fields,
  })
const TO = ['Erika Muster <erika@example.org>', 'max@example.org']
const read = (entry: Item, to = TO) => {
  const file = readTnef(taskRequestTnef(entry, to))
  if (!file) throw new Error('Nicht lesbar')
  const embedded = file.attachments[0]?.embedded
  if (!embedded) throw new Error('Keine eingebettete Aufgabe')
  return { file, embedded, inner: embedded.props }
}

describe('Aufgabenanfrage im Outlook-Format (V171, MS-OXOTASK)', () => {
  it('ist eine Aufgabenanfrage mit genau einer eingebetteten Aufgabe', () => {
    const { file, embedded } = read(task())

    expect(file).toMatchObject({ messageClass: 'IPM.TaskRequest', isTruncated: false })
    expect(textOf(file.props, propKey(0x001a))).toBe('IPM.TaskRequest')
    // Die Anfrage sagt, dass die eingebettete Aufgabe zugewiesen wird
    expect(numberOf(file.props, namedKey(COMMON, 0x8518))).toBe(1)
    expect(file.attachments).toHaveLength(1)
    expect(numberOf(file.attachments[0]?.props ?? new Map(), propKey(0x3705))).toBe(5)
    expect(textOf(file.attachments[0]?.props ?? new Map(), propKey(0x3001))).toBe(
      'Belege prüfen «Q4»',
    )
    expect(embedded).toMatchObject({ messageClass: 'IPM.Task', isTruncated: false })
  })

  it('sagt auch an der eingebetteten Aufgabe, dass sie in einer Anfrage steckt (V173)', () => {
    // MS-OXOTASK 2.2.3.2: 1 = «Embedded in a task request»
    expect(numberOf(read(task()).inner, namedKey(COMMON, 0x8518))).toBe(1)
  })

  it('trägt Titel, eigene Notiz, Beginn, Fällig und Dauer der Aufgabe', () => {
    const { inner } = read(task())

    expect(textOf(inner, propKey(0x001a))).toBe('IPM.Task')
    expect(textOf(inner, propKey(0x0037))).toBe('Belege prüfen «Q4»')
    expect(textOf(inner, propKey(0x1000))).toBe('Bitte bis Ende Monat.\r\nDanke')
    // Der genaue Zeitpunkt …
    expect(timeOf(inner, namedKey(COMMON, 0x8516))).toBe(at(14, 8))
    expect(timeOf(inner, namedKey(COMMON, 0x8517))).toBe(at(14, 8, 30))
    // … und der Tag, wie Outlook ihn führt: Mitternacht des Tages, ohne Zeitzone
    expect(timeOf(inner, namedKey(TASK, 0x8104))).toBe(Date.UTC(2027, 0, 14))
    expect(timeOf(inner, namedKey(TASK, 0x8105))).toBe(Date.UTC(2027, 0, 14))
    expect(numberOf(inner, namedKey(TASK, 0x8111))).toBe(30)
  })

  it('ist offen, nicht begonnen und dem ersten Empfänger zugewiesen', () => {
    const { inner } = read(task())

    expect(numberOf(inner, namedKey(TASK, 0x8101))).toBe(0)
    expect(bytesOf(inner, namedKey(TASK, 0x8102))).toEqual(new Uint8Array(8))
    expect(flagOf(inner, namedKey(TASK, 0x811c))).toBe(false)
    expect(textOf(inner, namedKey(TASK, 0x811f))).toBe('Erika Muster')
    // Exemplar des Empfängers, zugewiesen, Antwort offen
    expect(numberOf(inner, namedKey(TASK, 0x8113))).toBe(2)
    expect(numberOf(inner, namedKey(TASK, 0x8129))).toBe(2)
    expect(numberOf(inner, namedKey(TASK, 0x812a))).toBe(1)
    expect(flagOf(inner, namedKey(TASK, 0x8126))).toBe(false)
  })

  it('gibt derselben Aufgabe jedes Mal dieselbe Kennung, einer anderen eine andere', () => {
    const id = (entry: Item) => bytesOf(read(entry).inner, namedKey(COMMON, 0x8519))

    expect(id(task())).toHaveLength(16)
    expect(id(task())).toEqual(id(task({ title: 'Anders' })))
    expect(id(task())).not.toEqual(id(task({ id: 'belege-8' })))
  })

  it('lässt weg, was die Aufgabe nicht hat', () => {
    const { inner } = read(task({ startMs: null, endMs: null, descriptionText: '  ' }), [
      'max@example.org',
    ])

    expect(inner.has(propKey(0x1000))).toBe(false)
    for (const key of [0x8104, 0x8105, 0x8111]) expect(inner.has(namedKey(TASK, key))).toBe(false)
    for (const key of [0x8516, 0x8517]) expect(inner.has(namedKey(COMMON, key))).toBe(false)
    expect(textOf(inner, namedKey(TASK, 0x811f))).toBe('max@example.org')
  })

  it('schreibt bei einer ganztägigen Aufgabe den letzten Tag als Fällig, ohne Dauer', () => {
    const { inner } = read(task({ isAllDay: true, startMs: at(14), endMs: at(16) }))

    expect(timeOf(inner, namedKey(TASK, 0x8104))).toBe(Date.UTC(2027, 0, 14))
    expect(timeOf(inner, namedKey(TASK, 0x8105))).toBe(Date.UTC(2027, 0, 15))
    expect(inner.has(namedKey(TASK, 0x8111))).toBe(false)
  })

  it('schreibt nichts aus der Mail, keine Erinnerung und keine Wiederholung', () => {
    const entry = task({
      repeat: 'weekly',
      reminders: [{ minutesBefore: 15 }],
      mail: {
        messageId: 'offerte@example.com',
        excerpt: {
          from: 'Petra Keller',
          sentMs: at(10),
          subject: 'Offerte',
          text: 'Geheimer Auszug',
          attachments: [],
        },
      },
    })
    const { file, inner } = read(entry)
    const bytes = taskRequestTnef(entry, TO)
    // Texte stehen mit zwei Bytes je Zeichen in der Datei, an gerader oder ungerader Stelle
    const all = [0, 1]
      .map((skip) => new TextDecoder('utf-16le').decode(bytes.subarray(skip)))
      .join()

    expect(all).toContain('Belege prüfen')

    expect(all).not.toContain('Geheimer Auszug')
    expect(all).not.toContain('offerte@example.com')
    expect([...inner.keys(), ...file.props.keys()].some((key) => key.includes('8116'))).toBe(false)
  })
})
