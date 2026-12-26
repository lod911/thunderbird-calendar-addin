// K12.13: die Arbeit, die das Fenster der Erinnerungen dem Hintergrundskript übergibt.
import { describe, expect, it } from 'vitest'
import { item } from '../../../tests/support/items'
import { itemKey } from '../view-cache/view-cache'
import {
  parseFailures,
  parseWindowMessage,
  readSettled,
  reminderMark,
  shownReminders,
  withoutFailed,
} from './work'

const chore = (fields = {}) => item({ id: 'belege', type: 'task', title: 'Belege', ...fields })
const meeting = (fields = {}) => item({ id: 'sitzung', title: 'Sitzung', ...fields })

describe('Nachrichten des Fensters der Erinnerungen', () => {
  it('liest die Arbeit: Eintrag, Änderung und wie geschrieben wird', () => {
    const work = {
      item: chore(),
      changes: { isCompleted: true },
      options: { scope: 'this', notify: true },
    }

    expect(parseWindowMessage({ type: 'reminderWork', work })).toEqual({ type: 'work', work })
  })

  it('liest «nur verwerfen» als Arbeit ohne Änderung', () => {
    const work = { item: meeting(), changes: null, options: {} }

    expect(parseWindowMessage({ type: 'reminderWork', work })).toEqual({ type: 'work', work })
  })

  it('weist Arbeit ohne brauchbaren Eintrag zurück', () => {
    const work = { changes: null, options: {} }

    expect(parseWindowMessage({ type: 'reminderWork', work })).toBeNull()
    expect(parseWindowMessage({ type: 'reminderWork', work: { ...work, item: { id: 7 } } })).toBe(
      null,
    )
    expect(parseWindowMessage({ type: 'reminderWork' })).toBeNull()
    expect(
      parseWindowMessage({ type: 'reminderWork', work: { item: chore(), changes: 'x' } }),
    ).toBeNull()
  })

  it('kennt die zwei Fragen des Fensters und überhört alles andere', () => {
    expect(parseWindowMessage({ type: 'reminderWorkSent' })).toEqual({ type: 'sent' })
    expect(parseWindowMessage({ type: 'reminderFailuresTaken' })).toEqual({ type: 'take' })
    expect(parseWindowMessage({ type: 'cardRequest' })).toBeNull()
    expect(parseWindowMessage('reminderWork')).toBeNull()
    expect(parseWindowMessage(null)).toBeNull()
  })
})

describe('Gemerkte Fehler', () => {
  it('liest nur vollständige Einträge', () => {
    const failure = { key: 'work\nbelege\n', title: 'Belege', error: 'Server nicht erreichbar' }

    expect(parseFailures([failure, { key: 'x' }, null, 'y'])).toEqual([failure])
    expect(parseFailures(undefined)).toEqual([])
    expect(parseFailures({ 0: failure })).toEqual([])
  })
})

describe('Karten im Fenster', () => {
  it('zeigt, was fällig ist, ohne was schon erledigt, verlegt oder verworfen wurde', () => {
    const list = [meeting(), chore()]

    expect(shownReminders(list, [reminderMark(meeting())]).map((entry) => entry.id)).toEqual([
      'belege',
    ])
    expect(shownReminders(list, [])).toBe(list)
  })

  it('zeigt die Karte wieder, wenn derselbe Eintrag nach einer Änderung erneut fällig wird', () => {
    const before = meeting({ lastModifiedMs: 1000 })
    const hidden = [reminderMark(before)]

    expect(shownReminders([{ ...before }], hidden)).toEqual([])
    expect(shownReminders([{ ...before, lastModifiedMs: 2000 }], hidden)).toHaveLength(1)
    expect(
      shownReminders([{ ...before, startMs: (before.startMs ?? 0) + 60_000 }], hidden),
    ).toHaveLength(1)
  })

  it('stellt die Karten wieder hin, deren Arbeit gescheitert ist', () => {
    const hidden = [reminderMark(meeting()), reminderMark(chore())]
    const failure = { key: itemKey(chore()), title: 'Belege', error: 'Server nicht erreichbar' }

    expect(withoutFailed(hidden, [failure])).toEqual([reminderMark(meeting())])
    expect(withoutFailed(hidden, [])).toBe(hidden)
  })
})

describe('Fällige Erinnerungen lesen', () => {
  const reader = (...answers: ReturnType<typeof meeting>[][]) => {
    const waits: number[] = []
    let reads = 0
    return {
      waits,
      reads: () => reads,
      read: async () => answers[Math.min(reads++, answers.length - 1)] ?? [],
      wait: async (ms: number) => void waits.push(ms),
    }
  }

  it('nimmt eine gefüllte Liste sofort', async () => {
    const list = [meeting()]
    const source = reader(list)

    expect(await readSettled(source.read, source.wait, false)).toBe(list)
    expect(source.waits).toEqual([])
  })

  it('traut einer plötzlich leeren Liste erst nach einem Moment: Thunderbird leert sie kurz, wenn es die Alarme eines Kalenders neu lädt', async () => {
    const list = [meeting()]
    const source = reader([], list)

    expect(await readSettled(source.read, source.wait, false)).toBe(list)
    expect(source.waits).toEqual([400])
    expect(source.reads()).toBe(2)
  })

  it('nimmt die leere Liste, wenn sie nach dem Moment noch leer ist', async () => {
    const source = reader([], [])

    expect(await readSettled(source.read, source.wait, false)).toEqual([])
    expect(source.reads()).toBe(2)
  })

  it('wartet nicht, wenn die Liste schon leer war', async () => {
    const source = reader([])

    expect(await readSettled(source.read, source.wait, true)).toEqual([])
    expect(source.waits).toEqual([])
  })
})
