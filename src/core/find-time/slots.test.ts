import { describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import {
  addSlot,
  busyBlocks,
  dragSlot,
  findTitle,
  gapSlot,
  hoverSlot,
  hoverStep,
  isPast,
  nearestDuration,
  removeSlot,
  slotConflicts,
  slotLabel,
  slotTime,
  wholeDaySlot,
} from './slots'

const at = (day: number, hour = 0, minute = 0) => new Date(2027, 0, day, hour, minute).getTime()
const event = (title: string, from: [number, number], to: [number, number], day = 18) =>
  item({ id: title, title, startMs: at(day, ...from), endMs: at(day, ...to) })
const slot = (day: number, from: [number, number], to: [number, number]) => ({
  startMs: at(day, ...from),
  endMs: at(day, ...to),
})
const WINDOW = { fromMinute: 8 * 60, toMinute: 17 * 60 }

describe('Besetzte Zeit mit Titel (V44)', () => {
  it('fasst sich überschneidende Termine zusammen und nennt beide Titel', () => {
    const items = [event('Sitzung', [9, 0], [10, 0]), event('Telefon', [9, 30], [11, 0])]

    expect(busyBlocks(items, at(18))).toEqual([
      { startMinute: 540, endMinute: 660, title: 'Sitzung, Telefon' },
    ])
  })

  it('lässt getrennte Termine getrennt, nach Beginn geordnet', () => {
    const items = [event('Spät', [14, 0], [15, 0]), event('Früh', [9, 0], [10, 0])]

    expect(busyBlocks(items, at(18)).map((block) => block.title)).toEqual(['Früh', 'Spät'])
  })

  it('zählt Aufgaben, Ganztägiges und andere Tage nicht', () => {
    const items = [
      item({ type: 'task', title: 'Aufgabe', startMs: at(18, 9), endMs: at(18, 10) }),
      item({ title: 'Messe', startMs: at(18), endMs: at(19), isAllDay: true }),
      event('Morgen', [9, 0], [10, 0], 19),
    ]

    expect(busyBlocks(items, at(18))).toEqual([])
  })

  it('zählt nicht, was als «frei» markiert oder abgesagt ist (V151)', () => {
    const items = [
      { ...event('Frei', [9, 0], [10, 0]), isFree: true },
      { ...event('Abgesagt', [11, 0], [12, 0]), isCancelled: true },
      {
        ...event('Vorläufig', [13, 0], [14, 0]),
        isInvitation: true,
        ownStatus: 'tentative' as const,
      },
    ]

    expect(busyBlocks(items, at(18)).map((block) => block.title)).toEqual(['Vorläufig'])
    expect(slotConflicts(items, slot(18, [8, 0], [17, 0]))).toEqual(['Vorläufig'])
  })

  it('schneidet einen Termin über Mitternacht am Tag ab', () => {
    const night = item({ title: 'Nacht', startMs: at(18, 22), endMs: at(19, 2) })

    expect(busyBlocks([night], at(18))).toEqual([
      { startMinute: 1320, endMinute: 1440, title: 'Nacht' },
    ])
    expect(busyBlocks([night], at(19))).toEqual([
      { startMinute: 0, endMinute: 120, title: 'Nacht' },
    ])
  })
})

describe('Überschneidung eines Vorschlags (E14)', () => {
  const items = [event('Sitzung', [9, 0], [10, 0]), event('Telefon', [13, 0], [14, 0])]

  it('nennt die Termine, die in der Zeit des Vorschlags liegen', () => {
    expect(slotConflicts(items, slot(18, [9, 30], [10, 30]))).toEqual(['Sitzung'])
    expect(slotConflicts(items, slot(18, [8, 0], [17, 0]))).toEqual(['Sitzung', 'Telefon'])
  })

  it('zählt einen Termin, der genau anschliesst, nicht', () => {
    expect(slotConflicts(items, slot(18, [10, 0], [11, 0]))).toEqual([])
    expect(slotConflicts(items, slot(18, [8, 0], [9, 0]))).toEqual([])
  })

  it('schaut nur auf den Tag des Vorschlags', () => {
    expect(slotConflicts(items, slot(19, [9, 0], [10, 0]))).toEqual([])
  })
})

describe('Ganztägiges besetzt den ganzen Tag (K14.2)', () => {
  const allDay = (title: string, from: number, to: number, more = {}) =>
    item({ id: title, title, isAllDay: true, startMs: at(from), endMs: at(to), ...more })
  const items = [
    allDay('Ferien', 18, 20),
    allDay('Geburtstag', 20, 21, { isFree: true }),
    allDay('Abgesagt', 21, 22, { isCancelled: true }),
    item({ id: 'pikett', title: 'Pikett', startMs: at(22, 6), endMs: at(24, 6) }),
    item({ type: 'task', title: 'Belege', isAllDay: true, startMs: at(18), endMs: at(19) }),
    event('Sitzung', [9, 0], [10, 0], 19),
  ]
  const wholeDay = (day: number) => wholeDaySlot(at(day), WINDOW)

  it('nennt bei einem Vorschlag für den ganzen Tag auch ganztägige Termine', () => {
    expect(slotConflicts(items, wholeDay(18), WINDOW)).toEqual(['Ferien'])
    expect(slotConflicts(items, wholeDay(19), WINDOW)).toEqual(['Ferien', 'Sitzung'])
  })

  it('zählt den letzten Tag mit, den Tag danach nicht', () => {
    expect(slotConflicts([allDay('Ferien', 18, 20)], wholeDay(20), WINDOW)).toEqual([])
  })

  it('zählt auch einen Termin ab 24 Stunden', () => {
    expect(slotConflicts(items, wholeDay(23), WINDOW)).toEqual(['Pikett'])
  })

  it('lässt «frei» Markiertes, Abgesagtes und Aufgaben aus', () => {
    expect(slotConflicts(items, wholeDay(20), WINDOW)).toEqual([])
    expect(slotConflicts(items, wholeDay(21), WINDOW)).toEqual([])
  })

  it('gilt nicht für einen Vorschlag mit eigener Zeitspanne', () => {
    expect(slotConflicts(items, slot(18, [10, 0], [11, 0]), WINDOW)).toEqual([])
    expect(slotConflicts(items, wholeDay(18))).toEqual([])
  })
})

describe('Schritt des Rahmens je Dauer', () => {
  it.each([
    [5, 5],
    [15, 15],
    [30, 30],
    [45, 15],
    [60, 30],
    [90, 30],
    [120, 30],
  ])('Dauer %i Minuten: Schritt %i Minuten', (duration, step) => {
    expect(hoverStep(duration)).toBe(step)
  })
})

describe('Der Rahmen folgt der Maus (E13)', () => {
  it('rastet nach unten auf den Schritt und hat die gewählte Dauer', () => {
    expect(hoverSlot(at(18), 10 * 60 + 44, 60, WINDOW)).toEqual(slot(18, [10, 30], [11, 30]))
    expect(hoverSlot(at(18), 10 * 60 + 44, 45, WINDOW)).toEqual(slot(18, [10, 30], [11, 15]))
    expect(hoverSlot(at(18), 10 * 60 + 44, 5, WINDOW)).toEqual(slot(18, [10, 40], [10, 45]))
  })

  it('bleibt im Tag gemäss Einstellung', () => {
    expect(hoverSlot(at(18), 16 * 60 + 50, 60, WINDOW)).toEqual(slot(18, [16, 0], [17, 0]))
    expect(hoverSlot(at(18), 6 * 60, 60, WINDOW)).toEqual(slot(18, [8, 0], [9, 0]))
  })

  it('füllt den Tag, wenn die Dauer länger ist als der Tag', () => {
    const short = { fromMinute: 8 * 60, toMinute: 9 * 60 }

    expect(hoverSlot(at(18), 8 * 60 + 20, 120, short)).toEqual(slot(18, [8, 0], [9, 0]))
  })
})

describe('Ziehen zeichnet eine eigene Zeitspanne (E13)', () => {
  it('reicht vom Ansatz bis zur Maus, im Raster von 15 Minuten', () => {
    expect(dragSlot(at(18), 9 * 60 + 5, 10 * 60 + 40, WINDOW)).toEqual(slot(18, [9, 0], [10, 45]))
  })

  it('geht auch nach oben', () => {
    expect(dragSlot(at(18), 11 * 60 + 5, 9 * 60 + 31, WINDOW)).toEqual(slot(18, [9, 30], [11, 0]))
  })

  it('ist mindestens 15 Minuten lang', () => {
    expect(dragSlot(at(18), 9 * 60 + 5, 9 * 60 + 6, WINDOW)).toEqual(slot(18, [9, 0], [9, 15]))
  })

  it('bleibt im Tag gemäss Einstellung', () => {
    expect(dragSlot(at(18), 16 * 60, 19 * 60, WINDOW)).toEqual(slot(18, [16, 0], [17, 0]))
    expect(dragSlot(at(18), 9 * 60, 5 * 60, WINDOW)).toEqual(slot(18, [8, 0], [9, 0]))
  })
})

describe('Ganzer Tag (E15)', () => {
  it('reicht vom Beginn bis zum Ende des Tages gemäss Einstellung', () => {
    expect(wholeDaySlot(at(18, 13, 20), WINDOW)).toEqual(slot(18, [8, 0], [17, 0]))
  })
})

describe('Liste der Vorschläge', () => {
  const first = slot(18, [10, 0], [11, 0])

  it('nimmt einen Vorschlag auf und ordnet nach Beginn', () => {
    const later = slot(20, [9, 0], [10, 0])
    const earlier = slot(18, [8, 0], [9, 0])

    expect(addSlot(addSlot([later], first) ?? [], earlier)).toEqual([earlier, first, later])
  })

  it('nimmt keinen zweiten Vorschlag am selben Ort auf', () => {
    expect(addSlot([first], slot(18, [10, 30], [11, 30]))).toBeNull()
    expect(addSlot([first], first)).toBeNull()
  })

  it('nimmt einen Vorschlag auf, der genau anschliesst', () => {
    expect(addSlot([first], slot(18, [11, 0], [12, 0]))).toHaveLength(2)
  })

  it('nimmt dieselbe Uhrzeit an einem anderen Tag auf', () => {
    expect(addSlot([first], slot(19, [10, 0], [11, 0]))).toHaveLength(2)
  })

  it('entfernt einen Vorschlag anhand seines Beginns', () => {
    const other = slot(19, [10, 0], [11, 0])

    expect(removeSlot([first, other], first.startMs)).toEqual([other])
  })
})

describe('Dauer eines Termins für «Zeit finden» (V153)', () => {
  const DURATIONS = [5, 15, 30, 45, 60, 90, 120]

  it('nimmt die nächste Dauer der Liste', () => {
    expect(nearestDuration(60, DURATIONS, 30)).toBe(60)
    expect(nearestDuration(50, DURATIONS, 30)).toBe(45)
    expect(nearestDuration(100, DURATIONS, 30)).toBe(90)
    expect(nearestDuration(240, DURATIONS, 30)).toBe(120)
    expect(nearestDuration(1, DURATIONS, 30)).toBe(5)
  })

  it('nimmt bei gleichem Abstand die längere', () => {
    expect(nearestDuration(75, DURATIONS, 30)).toBe(90)
  })

  it('nimmt die Standard-Dauer, wenn der Termin keine Dauer hat', () => {
    expect(nearestDuration(null, DURATIONS, 30)).toBe(30)
    expect(nearestDuration(0, DURATIONS, 30)).toBe(30)
  })
})

describe('Was vorbei ist, lässt sich nicht vorschlagen (V152)', () => {
  const now = at(18, 9, 40)

  it('ein Vorschlag, der schon zu Ende ist, ist vorbei', () => {
    expect(isPast(slot(18, [8, 0], [9, 0]), now)).toBe(true)
    expect(isPast(slot(17, [14, 0], [15, 0]), now)).toBe(true)
  })

  it('ein laufender oder kommender Vorschlag ist es nicht', () => {
    expect(isPast(slot(18, [9, 0], [10, 0]), now)).toBe(false)
    expect(isPast(slot(18, [8, 0], [17, 0]), now)).toBe(false)
    expect(isPast(slot(19, [8, 0], [9, 0]), now)).toBe(false)
  })
})

describe('Vorschlag am Anfang einer freien Lücke (V153)', () => {
  const now = at(18, 9, 40)
  const gap = (from: number, to: number) => ({ startMinute: from * 60, endMinute: to * 60 })

  it('beginnt am Anfang der Lücke und hat die gewählte Dauer', () => {
    expect(gapSlot(at(19), gap(10, 17), 60, now)).toEqual(slot(19, [10, 0], [11, 0]))
  })

  it('beginnt heute frühestens beim nächsten Schritt nach jetzt', () => {
    expect(gapSlot(at(18), gap(8, 12), 60, now)).toEqual(slot(18, [10, 0], [11, 0]))
    expect(gapSlot(at(18), gap(8, 12), 15, now)).toEqual(slot(18, [9, 45], [10, 0]))
  })

  it('gibt nichts, wenn die Dauer heute nicht mehr in die Lücke passt', () => {
    expect(gapSlot(at(18), gap(8, 10), 60, now)).toBeNull()
    expect(gapSlot(at(17), gap(8, 17), 60, now)).toBeNull()
  })
})

describe('Beschriftungen', () => {
  it('Titel der Woche mit Kalenderwoche', () => {
    expect(findTitle(at(18))).toBe('18.–24. Januar · KW 3')
  })

  it('Titel einer Woche über zwei Monate', () => {
    expect(findTitle(new Date(2027, 2, 29).getTime())).toBe('29. März – 4. April · KW 13')
    expect(findTitle(new Date(2026, 11, 28).getTime())).toBe('28. Dezember – 3. Januar · KW 53')
  })

  it('Vorschlag in der Liste und im Raster', () => {
    expect(slotLabel(slot(18, [10, 0], [11, 0]))).toBe('Mo. 18. Januar, 10:00–11:00')
    expect(slotTime(slot(18, [10, 0], [11, 0]))).toBe('10:00–11:00')
  })

  it('Vorschlag nur mit Startzeit oder nur mit Datum (K13.4)', () => {
    const start = { ...slot(18, [10, 0], [11, 0]), shape: 'start' } as const
    const date = { ...slot(18, [8, 0], [17, 0]), shape: 'date' } as const
    expect([slotTime(start), slotLabel(start)]).toEqual(['10:00', 'Mo. 18. Januar, 10:00'])
    expect([slotTime(date), slotLabel(date)]).toEqual(['', 'Mo. 18. Januar'])
  })
})
