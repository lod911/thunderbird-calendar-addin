// K4.1: Datum und Zeit im Mailtext erkennen (V38). Alle Texte sind erfunden.
import { describe, expect, it } from 'vitest'
import { t } from '../../../tests/support/texts'
import { bestFind, detectDates, type Find, findReason } from './detect'

const day = (year: number, month: number, date: number) => new Date(year, month - 1, date).getTime()
/** Dienstag, 12. Januar 2027, 07:52 */
const SENT = new Date(2027, 0, 12, 7, 52).getTime()
const detect = (text: string, sentMs = SENT, nowMs = sentMs) => detectDates(text, { sentMs, nowMs })
const first = (text: string, sentMs = SENT): Find => {
  const [find] = detect(text, sentMs)
  if (!find) throw new Error(`Kein Fund in «${text}»`)
  return find
}
/** Tag und Zeit kurz: `2027-01-19 10:00` oder `2027-01-19` */
const brief = (find: Find): string => {
  const date = new Date(find.dayMs)
  const pad = (value: number) => String(value).padStart(2, '0')
  const text = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  const time = (minute: number) => `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`
  if (find.startMinute === null) return text
  return `${text} ${time(find.startMinute)}${find.endMinute === null ? '' : `–${time(find.endMinute)}`}`
}
const found = (text: string, sentMs = SENT) => detect(text, sentMs).map(brief)

describe('Die Mails aus dem Entwurf', () => {
  const offer =
    'Guten Tag\n\nBesten Dank für das Gespräch von gestern. Im Anhang finden Sie das Pflichtenheft.\n\nKönnten Sie mir bis Freitag die überarbeitete Offerte senden? Dann kann ich sie am Montag in der Geschäftsleitung vorlegen.\n\nFreundliche Grüsse\nPetra Keller'

  it('findet die Frist «bis Freitag» und rechnet vom Sendedatum aus', () => {
    const [deadline, other] = detect(offer)

    expect(deadline).toMatchObject({
      dayMs: day(2027, 1, 15),
      startMinute: null,
      isDeadline: true,
      isRelative: true,
      isWeak: false,
    })
    expect(deadline?.quote).toEqual({
      before: 'Könnten Sie mir bis ',
      match: 'Freitag',
      after: ' die überarbeitete Offerte senden?',
    })
    expect(other).toMatchObject({ dayMs: day(2027, 1, 18), isWeak: true, isDeadline: false })
    expect(other?.quote.match).toBe('Montag')
    expect(detect(offer)).toHaveLength(2)
  })

  it('begründet die Funde in Worten', () => {
    const [deadline, other] = detect(offer)
    expect(findReason(deadline as Find, t)).toBe('Frist, vom Sendedatum der Mail aus gerechnet')
    expect(findReason(other as Find, t)).toBe('weiteres Datum im Text')
  })

  const meeting =
    'Hallo\n\nFür die Besprechung zum Umbau schlage ich zwei Zeiten vor: Passt Ihnen Dienstag, 19. Januar um 10 Uhr? Alternativ ginge Donnerstag, 21. Januar um 14 Uhr, jeweils bei uns im Büro an der Seestrasse 12.\n\nGruss\nMarco Brunner\n\nAm 5. Januar schrieb Marco Brunner:\n> Die Pläne sollten bis Mitte Monat vorliegen.'
  /** Montag, 11. Januar 2027, 16:20 */
  const sent = new Date(2027, 0, 11, 16, 20).getTime()

  it('findet zwei Vorschläge mit Zeit und das zitierte Datum zuunterst', () => {
    const finds = detect(meeting, sent)

    expect(finds.map(brief)).toEqual(['2027-01-19 10:00', '2027-01-21 14:00', '2027-01-05'])
    expect(finds.map((find) => find.isWeak)).toEqual([false, false, true])
    expect(finds[0]?.quote).toEqual({
      before: 'Passt Ihnen ',
      match: 'Dienstag, 19. Januar um 10 Uhr',
      after: '?',
    })
    expect(finds[2]).toMatchObject({ isQuoted: true, isPast: true })
    expect(finds[2]?.quote.match).toBe('5. Januar')
  })

  it('begründet sie', () => {
    const finds = detect(meeting, sent)
    expect(finds.map((find) => findReason(find, t))).toEqual([
      'Datum und Zeit vollständig',
      'Datum und Zeit vollständig',
      'vergangen, aus zitierter Mail',
    ])
  })

  it('findet in einer Mail ohne Datum nichts', () => {
    expect(
      detect(
        'Guten Tag\n\nIm Anhang erhalten Sie die Rechnung für den Service an Ihrem Fahrzeug. Besten Dank für Ihren Auftrag.\n\nFreundliche Grüsse\nGarage Huber',
      ),
    ).toEqual([])
  })
})

describe('Schreibweisen des Datums, Deutsch', () => {
  it.each([
    ['Wir sehen uns am 19.1. bei dir.', '2027-01-19'],
    ['Abgabe: 19.01.2027', '2027-01-19'],
    ['Abgabe am 19.1.27, bitte.', '2027-01-19'],
    ['Abgabe am 2027-01-19.', '2027-01-19'],
    ['Die Sitzung ist am 19. Jan. 2027.', '2027-01-19'],
    ['Wir treffen uns den 3. März.', '2027-03-03'],
    ['Termin: 3. März 2028', '2028-03-03'],
    ['Geht es am 19.01 um 10 Uhr?', '2027-01-19 10:00'],
    ['Mi, 20.1., passt mir.', '2027-01-20'],
  ])('%s', (text, expected) => {
    expect(found(text)).toEqual([expected])
  })

  it('nimmt ohne Jahr das nächste solche Datum ab dem Sendetag (V138)', () => {
    // Gesendet am 12. Januar 2027
    expect(found('Die Messe ist am 15. November.')).toEqual(['2027-11-15'])
    expect(found('Heute, am 12. Januar, ist es so weit.')).toContain('2027-01-12')
    expect(found('Das gilt ab dem 5. Januar.')).toEqual(['2028-01-05'])
    expect(found('Abgabe am 20. Dezember.')).toEqual(['2027-12-20'])
    // Gesendet am 20. Dezember 2026
    expect(found('Wir sehen uns am 8. Januar.', day(2026, 12, 20))).toEqual(['2027-01-08'])
  })

  it('nimmt im Zitat ohne Jahr das Datum, das dem Sendetag am nächsten liegt', () => {
    // Die zitierte Mail ist älter: Ihr 5. Januar liegt zurück, ihr 19. Januar steht noch bevor
    expect(found('> Wie am 5. Januar besprochen, sehen wir uns am 19. Januar.')).toEqual([
      '2027-01-19',
      '2027-01-05',
    ])
  })

  it('verwirft Daten, die es nicht gibt', () => {
    expect(found('Am 31.2. geht es nicht, am 32. Januar auch nicht.')).toEqual([])
    expect(found('Am 29.2.2027 geht es nicht.')).toEqual([])
    expect(found('Am 29.2.2028 geht es.')).toEqual(['2028-02-29'])
  })
})

describe('Wochentage und Wörter, Deutsch', () => {
  it.each([
    ['Können wir am Donnerstag telefonieren?', '2027-01-14'],
    ['Nächsten Mittwoch bin ich im Büro.', '2027-01-13'],
    // Gesendet an einem Dienstag: gemeint ist der nächste
    ['Am Dienstag bin ich wieder da.', '2027-01-19'],
    ['Übernächsten Freitag habe ich frei.', '2027-01-22'],
    ['Ich melde mich morgen.', '2027-01-13'],
    ['Morgen bin ich nicht da.', '2027-01-13'],
    ['Ich brauche es bis übermorgen.', '2027-01-14'],
    ['Kannst du mich heute noch anrufen?', '2027-01-12'],
    ['Ich melde mich in 3 Tagen.', '2027-01-15'],
    ['Die Lieferung kommt in zwei Wochen.', '2027-01-26'],
    ['In einer Woche wissen wir mehr.', '2027-01-19'],
  ])('%s', (text, expected) => {
    expect(found(text)).toEqual([expected])
  })

  it('hält «Morgen» als Tageszeit nicht für den nächsten Tag', () => {
    expect(found('Guten Morgen Herr Muster')).toEqual([])
    expect(found('Am Morgen bin ich jeweils im Büro.')).toEqual([])
    expect(found('Ich rufe jeden Morgen an.')).toEqual([])
    expect(found('Heute Morgen kam die Lieferung.')).toEqual(['2027-01-12'])
    expect(found('Am Freitag Morgen passt es.')).toEqual(['2027-01-15'])
  })

  it('nimmt «nächste Woche» als ungefähre Angabe: Montag, gedämpft', () => {
    const find = first('Ich melde mich nächste Woche.')
    expect(find).toMatchObject({ dayMs: day(2027, 1, 18), isVague: true, isWeak: true })
    expect(findReason(find, t)).toBe('ungefähre Angabe')
  })

  it('erkennt eine Frist an ihrem Wort', () => {
    expect(first('Bitte bis 19.1. zurücksenden.').isDeadline).toBe(true)
    expect(first('Antwort spätestens am 19. Januar.').isDeadline).toBe(true)
    expect(first('Wir sehen uns am 19. Januar.').isDeadline).toBe(false)
    expect(findReason(first('Bitte bis 19.1. zurücksenden.'), t)).toBe('Frist')
  })
})

describe('Uhrzeit', () => {
  it.each([
    ['Am 19.1. um 14.30 Uhr.', '2027-01-19 14:30'],
    ['Am 19.1., 14:30, bei mir.', '2027-01-19 14:30'],
    ['Am 19.1. um 14 Uhr 30.', '2027-01-19 14:30'],
    ['Am 19.1. um 9.', '2027-01-19 09:00'],
    ['Am 19.1. ab 8h.', '2027-01-19 08:00'],
    ['Am 19.1. von 10 bis 11.30 Uhr.', '2027-01-19 10:00–11:30'],
    ['Am 19.1., 10–11 Uhr.', '2027-01-19 10:00–11:00'],
    ['Am 19.1. 10:00-11:30 im Büro.', '2027-01-19 10:00–11:30'],
    ['Treffen wir uns um 10 Uhr am Donnerstag?', '2027-01-14 10:00'],
    ['Morgen um 15 Uhr?', '2027-01-13 15:00'],
  ])('%s', (text, expected) => {
    expect(found(text)).toEqual([expected])
  })

  it('nimmt keine Zeit aus einem anderen Satz', () => {
    // Der Fund mit Zeit steht vorn, das blosse Datum daneben ist gedämpft
    expect(found('Wir sehen uns am 19.1. Um 10 Uhr rufe ich heute an.')).toEqual([
      '2027-01-12 10:00',
      '2027-01-19',
    ])
  })

  it('gibt jede Zeit nur einem Datum', () => {
    expect(found('Entweder am 19.1. um 10 Uhr oder am 20.1. um 14 Uhr.')).toEqual([
      '2027-01-19 10:00',
      '2027-01-20 14:00',
    ])
    expect(found('Am 19.1. um 10 Uhr oder am 20.1.')).toEqual(['2027-01-19 10:00', '2027-01-20'])
  })

  it('legt eine Uhrzeit ohne Tag auf den Sendetag (V138)', () => {
    const find = first('Können wir um 15 Uhr telefonieren?')
    expect(brief(find)).toBe('2027-01-12 15:00')
    expect(find).toMatchObject({ isRelative: true, isWeak: false })
    expect(find.quote).toEqual({
      before: 'Können wir ',
      match: 'um 15 Uhr',
      after: ' telefonieren?',
    })
    expect(found('Call me at 4 pm, please.')).toEqual(['2027-01-12 16:00'])
    expect(found('Wir sind von 14 bis 15:30 Uhr im Büro.')).toEqual(['2027-01-12 14:00–15:30'])
  })

  it('hält eine blosse Zahl mit Doppelpunkt nicht für eine Uhrzeit ohne Tag', () => {
    expect(found('Das Spiel endete 10:30 nach Punkten.')).toEqual([])
    expect(found('> Können wir um 15 Uhr telefonieren?')).toEqual([])
  })

  it('verwirft Zeiten, die es nicht gibt', () => {
    expect(found('Am 19.1. um 25 Uhr.')).toEqual(['2027-01-19'])
    expect(found('Am 19.1. um 10:75.')).toEqual(['2027-01-19'])
  })

  it('begründet einen Fund mit Zeit und gerechnetem Tag', () => {
    expect(findReason(first('Morgen um 15 Uhr?'), t)).toBe(
      'Zeit genannt, Tag vom Sendedatum der Mail aus gerechnet',
    )
  })
})

describe('Englisch', () => {
  it.each([
    ['Could you send it by Friday?', '2027-01-15'],
    ['Let us meet on Tuesday, January 19 at 10am.', '2027-01-19 10:00'],
    ['The call is on January 19th, 2027 at 2:30 pm.', '2027-01-19 14:30'],
    ['The deadline is 19 January 2027.', '2027-01-19'],
    ['See you on the 3rd of March.', '2027-03-03'],
    ['Can we talk tomorrow at 3 p.m.?', '2027-01-13 15:00'],
    ['I will be back in two weeks.', '2027-01-26'],
    ['Delivery on 1/19/2027.', '2027-01-19'],
    ['Delivery on 19/01/2027.', '2027-01-19'],
    ['Meeting on Jan 19 from 10 to 11:30 am.', '2027-01-19 10:00–11:30'],
    ['Lunch on Thursday at 12 pm?', '2027-01-14 12:00'],
    ['The day after tomorrow works.', '2027-01-14'],
  ])('%s', (text, expected) => {
    expect(found(text)).toEqual([expected])
  })

  it('lässt ein Datum mit Schrägstrichen weg, wenn Tag und Monat nicht klar sind', () => {
    expect(found('Delivery on 5/6/2027.')).toEqual([])
  })

  it('erkennt die Frist', () => {
    expect(first('Could you send it by Friday?').isDeadline).toBe(true)
    expect(first('Please reply no later than January 19.').isDeadline).toBe(true)
  })

  it('nimmt «next week» als ungefähre Angabe', () => {
    expect(first('I will call you next week.')).toMatchObject({
      dayMs: day(2027, 1, 18),
      isVague: true,
    })
  })
})

describe('Was kein Datum ist', () => {
  it.each([
    'Wir nutzen Version 2.3.0 des Programms.',
    'Der Server hat die Adresse 192.168.1.1.',
    'Das kostet CHF 19.50 pro Stück.',
    'Siehe Seite 3/4 im Bericht.',
    'Der Dienst läuft 24/7.',
    'Tel. 044 123 45 67',
    'Der Wert liegt bei 10.30 Punkten.',
    'Im Mai war es schön.',
    'May I ask you something?',
    'So geht es nicht, sagte Mo.',
    'Das Gespräch von gestern war gut.',
    'Artikel 12.3 regelt das.',
    'Wir sind 10 Personen.',
  ])('%s', (text) => {
    expect(found(text)).toEqual([])
  })
})

describe('Zitiertes und Vergangenes', () => {
  it('stuft Zeilen mit «>» als zitiert ein', () => {
    const finds = detect('Passt der 21.1. um 9 Uhr?\n\n> Wir sehen uns am 19.1. um 10 Uhr.')
    expect(finds.map(brief)).toEqual(['2027-01-21 09:00', '2027-01-19 10:00'])
    expect(finds.map((find) => find.isQuoted)).toEqual([false, true])
    expect(findReason(finds[1] as Find, t)).toBe('aus zitierter Mail')
  })

  it('lässt im Zitat weg, was vom Sendedatum abhängt', () => {
    expect(found('Gerne.\n\n> Könnten Sie mir bis Freitag antworten? Oder morgen?')).toEqual([])
  })

  it('erkennt den Kopf einer zitierten Mail, deutsch und englisch', () => {
    const german = detect(
      'Einverstanden.\n\nVon: Petra Keller\nGesendet: Montag, 4. Januar 2027 10:12\nAn: Büro\nBetreff: Offerte\n\nBitte bis 20.1. liefern.',
    )
    // Zitiertes steht zuunterst, das Vergangene darin zuletzt
    expect(german.map(brief)).toEqual(['2027-01-20', '2027-01-04 10:12'])
    expect(german.every((find) => find.isQuoted && find.isWeak)).toBe(true)

    const english = detect('Fine.\n\nOn Jan 4, 2027, Petra wrote:\nPlease deliver by January 20.')
    expect(english.map(brief)).toEqual(['2027-01-20', '2027-01-04'])
    expect(english.every((find) => find.isQuoted)).toBe(true)

    const original = detect('Ok.\n\n-----Ursprüngliche Nachricht-----\nTermin am 20.1. um 9 Uhr.')
    expect(original.map((find) => find.isQuoted)).toEqual([true])
  })

  it('stellt Vergangenes zuunterst, gemessen an heute', () => {
    // Die Mail kam am 12. Januar; gelesen wird sie am 20. Januar
    const finds = detect('Bitte bis Freitag. Die Sitzung ist am 25.1.', SENT, day(2027, 1, 20))
    expect(finds.map(brief)).toEqual(['2027-01-25', '2027-01-15'])
    expect(finds[1]).toMatchObject({ isPast: true, isWeak: true })
    expect(findReason(finds[1] as Find, t)).toBe('vergangen')
  })

  it('nennt denselben Zeitpunkt nur einmal', () => {
    expect(found('Am 19.1. um 10 Uhr. Ich wiederhole: 19. Januar, 10:00.')).toEqual([
      '2027-01-19 10:00',
    ])
  })
})

describe('Fundstelle', () => {
  it('kürzt einen langen Satz um die Fundstelle', () => {
    const long = `${'Dieser Satz hat sehr viele Wörter vor der eigentlichen Angabe und '.repeat(3)}endet am 19.1. mit einem Datum und ${'noch viel mehr Text danach '.repeat(5)}Schluss.`
    const { quote } = first(long)
    expect(quote.match).toBe('19.1.')
    expect(quote.before.startsWith('… ')).toBe(true)
    expect(quote.after.endsWith(' …')).toBe(true)
    expect(quote.before.length).toBeLessThanOrEqual(82)
    expect(quote.after.length).toBeLessThanOrEqual(102)
  })

  it('nennt die Stelle im Text', () => {
    const text = 'Hallo\n\nBis Freitag bitte.'
    const find = first(text)
    expect(text.slice(find.index, find.index + find.length)).toBe('Freitag')
  })
})

describe('Der beste Fund', () => {
  const text = 'Bitte bis Freitag melden. Die Sitzung ist am 19.1. um 10 Uhr.'

  it('ist für eine Aufgabe die Frist', () => {
    expect(brief(bestFind(detect(text), 'task') as Find)).toBe('2027-01-15')
  })

  it('ist für einen Termin der Fund mit Zeit', () => {
    expect(brief(bestFind(detect(text), 'event') as Find)).toBe('2027-01-19 10:00')
  })

  it('ist sonst der erste, der nicht gedämpft ist', () => {
    expect(brief(bestFind(detect('Die Sitzung ist am 19.1.'), 'task') as Find)).toBe('2027-01-19')
    expect(bestFind(detect('> Sitzung am 19.1.'), 'event')).toBeNull()
    expect(bestFind([], 'event')).toBeNull()
  })
})
