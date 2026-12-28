import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import messages from '../_locales/de/messages.json'
import type { Change } from '../core/calendar/types'
import {
  addItem,
  addItems,
  answerInvitation,
  applyInvitation,
  CalendarDataError,
  deleteItem,
  dismissReminder,
  getDoneTasks,
  getItems,
  getLinked,
  getReminders,
  getTaskRows,
  getTasks,
  listCalendars,
  lookUpItem,
  modifyItem,
  moveItem,
  onCalendarChange,
  onChange,
  onReminder,
  readInvitation,
  restoreItem,
  saveInvitation,
} from './calendar-data'

const texts: Record<string, { message: string } | undefined> = messages
const i18n = { getMessage: (key: string) => texts[key]?.message ?? '' }

function fakeEvent() {
  const listeners = new Set<(value: unknown) => void>()
  return {
    listeners,
    addListener: (listener: (value: unknown) => void) => listeners.add(listener),
    removeListener: (listener: (value: unknown) => void) => listeners.delete(listener),
  }
}

const api = {
  listCalendars: vi.fn(async () => [{ id: 'k1' }]),
  getItems: vi.fn(async () => [{ calendarId: 'k1', items: [], durationMs: 1, error: null }]),
  getTasks: vi.fn(async () => []),
  addItem: vi.fn(async () => ({ id: 'neu' })),
  addItems: vi.fn(async (drafts: unknown[], _notify: boolean) =>
    drafts.map((_, index) => ({ id: `neu-${index + 1}` })),
  ),
  getLinked: vi.fn(async (..._args: unknown[]) => []),
  modifyItem: vi.fn(async () => ({ id: 'a' })),
  deleteItem: vi.fn(async () => undefined),
  moveItem: vi.fn(async (..._args: unknown[]) => ({ id: 'b' })),
  restoreItem: vi.fn(async (..._args: unknown[]) => ({ id: 'a' })),
  getDoneTasks: vi.fn(async (..._args: unknown[]) => []),
  getTaskRows: vi.fn(async () => []),
  getReminders: vi.fn(async () => []),
  lookUpItem: vi.fn(async (..._args: unknown[]): Promise<unknown> => null),
  dismissReminder: vi.fn(async (..._args: unknown[]) => undefined),
  readInvitation: vi.fn(async (..._args: unknown[]): Promise<unknown> => ({})),
  answerInvitation: vi.fn(async (..._args: unknown[]): Promise<unknown> => ({})),
  applyInvitation: vi.fn(async (..._args: unknown[]) => undefined),
  saveInvitation: vi.fn(async (..._args: unknown[]) => undefined),
  onChange: fakeEvent(),
  onCalendarChange: fakeEvent(),
  onReminder: fakeEvent(),
}

beforeEach(() => vi.stubGlobal('messenger', { calendarData: api, i18n }))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('Hülle um calendarData', () => {
  it('reicht das Lesen an das Experiment weiter', async () => {
    expect(await listCalendars()).toEqual([{ id: 'k1' }])
    expect(await getItems(10, 20)).toEqual([
      { calendarId: 'k1', items: [], durationMs: 1, error: null },
    ])
    expect(await getTasks('open')).toEqual([])

    expect(api.getItems).toHaveBeenCalledExactlyOnceWith(10, 20)
    expect(api.getTasks).toHaveBeenCalledExactlyOnceWith('open')
  })

  it('liest auf Wunsch nur die genannten Kalender', async () => {
    await getItems(10, 20, ['k1'])

    expect(api.getItems).toHaveBeenCalledExactlyOnceWith(10, 20, ['k1'])
  })

  it('schickt beim Ändern nur die Kennung des Eintrags über die Grenze', async () => {
    const item = { calendarId: 'k1', id: 'a', recurrenceId: null, title: 'Ganzer Eintrag' }

    await modifyItem(item, { title: 'Neu' })
    await deleteItem(item, { scope: 'this' })

    const ref = { calendarId: 'k1', id: 'a', recurrenceId: null }
    expect(api.modifyItem).toHaveBeenCalledExactlyOnceWith(ref, { title: 'Neu' }, 'all', false)
    expect(api.deleteItem).toHaveBeenCalledExactlyOnceWith(ref, 'this', false)
  })

  it('verständigt Eingeladene nur, wenn der Aufruf es ausdrücklich verlangt', async () => {
    const ref = { calendarId: 'k1', id: 'a', recurrenceId: null }
    const draft = { calendarId: 'k1', type: 'event', title: 'x', startMs: 0, endMs: 1 } as const

    await addItem(draft)
    await addItem(draft, { notify: true })
    await modifyItem(ref, { title: 'Neu' }, { scope: 'this', notify: true })
    await deleteItem(ref, { notify: true })

    expect(api.addItem.mock.calls).toEqual([
      [draft, false],
      [draft, true],
    ])
    expect(api.modifyItem).toHaveBeenCalledExactlyOnceWith(ref, { title: 'Neu' }, 'this', true)
    expect(api.deleteItem).toHaveBeenCalledExactlyOnceWith(ref, 'all', true)
  })

  it('legt mehrere Einträge auf einmal an, je in der gespeicherten Form', async () => {
    const draft = { calendarId: 'k1', type: 'event', title: 'x', startMs: 0, endMs: 1 } as const
    const linked = { ...draft, linkId: 'g', isProvisional: true }

    const added = await addItems([linked, { ...linked, mail: null }])
    await addItems([linked], { notify: true })

    expect(added.map(({ id, mail }) => [id, mail])).toEqual([
      ['neu-1', null],
      ['neu-2', null],
    ])
    expect(api.addItems.mock.calls).toEqual([
      [[linked, { ...linked, mailId: '', mailExcerpt: '' }], false],
      [[linked], true],
    ])
  })

  it('sagt es, wenn nach einem Fehler beim Buchen Termine stehen geblieben sind', async () => {
    api.addItems.mockRejectedValueOnce(new Error('partly-added: failed: Netz weg'))
    const error = await addItems([]).catch((caught: unknown) => caught)
    expect(error).toMatchObject({ code: 'partly-added', detail: 'failed: Netz weg' })
    expect((error as Error).message).toContain('im Kalender nachsehen')
  })

  it('fragt nach der Gruppe verknüpfter Termine', async () => {
    await getLinked('g')
    expect(api.getLinked).toHaveBeenCalledExactlyOnceWith('g')
  })

  it('zieht um, wandelt um und holt zurück, je nur mit der Kennung', async () => {
    const item = { calendarId: 'k1', id: 'a', recurrenceId: 'r1', title: 'Ganzer Eintrag' }
    const moved = { calendarId: 'k2', id: 'b', recurrenceId: null, title: 'Neu' }
    const ref = { calendarId: 'k1', id: 'a', recurrenceId: 'r1' }

    await moveItem(item, { calendarId: 'k2', type: 'task' }, { title: 'Neu' })
    await moveItem(item, { type: 'event' }, {}, { notify: true })
    await restoreItem(item)
    await restoreItem(item, moved)

    expect(api.moveItem.mock.calls).toEqual([
      [ref, { calendarId: 'k2', type: 'task' }, { title: 'Neu' }, false],
      [ref, { type: 'event' }, {}, true],
    ])
    expect(api.restoreItem.mock.calls).toEqual([
      [ref, null],
      [ref, { calendarId: 'k2', id: 'b', recurrenceId: null }],
    ])
  })

  it('macht aus dem Kennwort des Experiments eine lesbare Meldung', async () => {
    api.addItem.mockRejectedValueOnce(new Error('calendar-read-only'))
    const draft = { calendarId: 'k1', type: 'event', title: 'x', startMs: 0, endMs: 1 } as const

    const error = await addItem(draft).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(CalendarDataError)
    expect(error).toMatchObject({
      code: 'calendar-read-only',
      message: 'Dieser Kalender ist schreibgeschützt.',
      detail: '',
    })
  })

  it('behält die Einzelheit eines Fehlers für die Fehlersuche', async () => {
    api.modifyItem.mockRejectedValueOnce(new Error('invalid-item: Unbekannt: titel'))
    api.deleteItem.mockRejectedValueOnce(new Error('An unexpected error occurred'))
    const ref = { calendarId: 'k1', id: 'a', recurrenceId: null }

    expect(await modifyItem(ref, {}).catch((caught: unknown) => caught)).toMatchObject({
      code: 'invalid-item',
      message: 'Diese Angaben lassen sich nicht speichern.',
      detail: 'Unbekannt: titel',
    })
    expect(await deleteItem(ref).catch((caught: unknown) => caught)).toMatchObject({
      code: 'failed',
      message: 'Thunderbird konnte die Änderung nicht speichern.',
      detail: 'An unexpected error occurred',
    })
  })

  it('meldet Änderungen, bis der Zuhörer sich abmeldet', () => {
    const seen: Change[] = []
    const stop = onChange((change) => seen.push(change))
    const change = { what: 'added', item: { id: 'a' } }

    for (const listener of api.onChange.listeners) listener(change)
    stop()

    expect(seen).toEqual([{ what: 'added', item: { id: 'a', mail: null, waiting: null } }])
    expect(api.onChange.listeners.size).toBe(0)
  })

  describe('Mailverweis und Auszug', () => {
    const excerpt = {
      from: 'Petra Keller <petra.keller@example.com>',
      sentMs: new Date(2027, 0, 11, 16, 5).getTime(),
      subject: 'Offerte Umbau',
      text: 'Bitte bis Freitag.',
      attachments: [],
    }
    const mail = { messageId: 'offerte-17@example.com', excerpt }
    const BLOCK =
      '--- Auszug der Mail ---\nOfferte Umbau\nPetra Keller <petra.keller@example.com> · Mo. 11. Januar 2027, 16:05\n\nBitte bis Freitag.'
    const stored = {
      id: 'a',
      descriptionText: `Notiz\n\n${BLOCK}`,
      descriptionHtml: '',
      mailId: 'offerte-17@example.com',
      mailExcerpt: encodeURIComponent(JSON.stringify(excerpt)),
    }
    const read = { id: 'a', descriptionText: 'Notiz', descriptionHtml: '', mail, waiting: null }

    it('liest Einträge mit ihrer Mail; die Beschreibung ist nur die eigene Notiz', async () => {
      const perCalendar = [{ calendarId: 'k1', items: [stored], durationMs: 1, error: null }]
      api.getItems.mockResolvedValueOnce(perCalendar as never)
      api.getTasks.mockResolvedValueOnce(perCalendar as never)

      expect((await getItems(10, 20))[0]?.items).toEqual([read])
      expect((await getTasks('all'))[0]?.items).toEqual([read])
    })

    it('meldet auch geänderte Einträge mit ihrer Mail', () => {
      const seen: Change[] = []
      const stop = onChange((change) => seen.push(change))

      for (const listener of api.onChange.listeners) listener({ what: 'modified', item: stored })
      stop()

      expect(seen).toEqual([{ what: 'modified', item: read }])
      expect(api.onChange.listeners.size).toBe(0)
    })

    it('schreibt Verweis und Auszug und hängt den Auszug an die Beschreibung', async () => {
      api.addItem.mockResolvedValueOnce(stored)
      api.modifyItem.mockResolvedValueOnce(stored)
      api.moveItem.mockResolvedValueOnce(stored)
      const ref = { calendarId: 'k1', id: 'a', recurrenceId: null }
      const draft = { calendarId: 'k1', type: 'task', title: 'Offerte' } as const
      const written = {
        descriptionText: `Notiz\n\n${BLOCK}`,
        mailId: stored.mailId,
        mailExcerpt: stored.mailExcerpt,
      }

      expect(await addItem({ ...draft, descriptionText: 'Notiz', mail })).toEqual(read)
      expect(await modifyItem(ref, { descriptionText: 'Notiz', mail })).toEqual(read)
      expect(await moveItem(ref, { type: 'event' }, { descriptionText: 'Notiz', mail })).toEqual(
        read,
      )

      expect(api.addItem).toHaveBeenCalledExactlyOnceWith({ ...draft, ...written }, false)
      expect(api.modifyItem).toHaveBeenCalledExactlyOnceWith(ref, written, 'all', false)
      expect(api.moveItem).toHaveBeenCalledExactlyOnceWith(ref, { type: 'event' }, written, false)
    })

    it('holt einen Eintrag samt seiner Mail zurück', async () => {
      api.restoreItem.mockResolvedValueOnce(stored)

      expect(await restoreItem({ calendarId: 'k1', id: 'a', recurrenceId: null })).toEqual(read)
    })
  })

  it('liest die seit einem Zeitpunkt abgehakten Aufgaben (Bereich Heute)', async () => {
    const perCalendar = [{ calendarId: 'k1', items: [{ id: 'a' }], durationMs: 1, error: null }]
    api.getDoneTasks.mockResolvedValueOnce(perCalendar as never)

    expect((await getDoneTasks(1000))[0]?.items).toEqual([{ id: 'a', mail: null, waiting: null }])
    expect(api.getDoneTasks).toHaveBeenCalledExactlyOnceWith(1000)
  })

  it('liest alle Aufgaben als Zeilen für den Tab der Aufgaben', async () => {
    const perCalendar = [{ calendarId: 'k1', items: [{ id: 'a' }], durationMs: 1, error: null }]
    api.getTaskRows.mockResolvedValueOnce(perCalendar as never)

    expect((await getTaskRows())[0]?.items).toEqual([{ id: 'a', mail: null, waiting: null }])
    expect(api.getTaskRows).toHaveBeenCalledOnce()
  })

  describe('Ein einzelner Eintrag (K12.15)', () => {
    it('sucht nur mit der Kennung und liefert den Eintrag, Notiz und Mail getrennt', async () => {
      api.lookUpItem.mockResolvedValueOnce({
        id: 'a',
        descriptionText: 'Notiz',
        descriptionHtml: '',
        mailId: 'm@example.com',
      } as never)

      const wanted = { calendarId: 'k1', id: 'a', recurrenceId: null, title: 'Sitzung' }

      const found = await lookUpItem(wanted)

      expect(api.lookUpItem).toHaveBeenCalledExactlyOnceWith({
        calendarId: 'k1',
        id: 'a',
        recurrenceId: null,
      })
      expect(found).toMatchObject({ id: 'a', descriptionText: 'Notiz', waiting: null })
      expect(found?.mail?.messageId).toBe('m@example.com')
    })

    it('liefert nichts, wenn es den Eintrag nicht gibt', async () => {
      expect(await lookUpItem({ calendarId: 'k1', id: 'fehlt', recurrenceId: null })).toBeNull()
    })
  })

  describe('Erinnerungen (V139)', () => {
    it('liest die fälligen Erinnerungen als Einträge, mit Notiz und Mail getrennt', async () => {
      const excerpt = { from: 'a@example.com', sentMs: 5, subject: 'S', text: 'T', attachments: [] }
      const due = {
        id: 'a',
        descriptionText: 'Notiz\n\n--- Auszug der Mail ---\nS',
        descriptionHtml: '',
        mailId: 'm@example.com',
        mailExcerpt: encodeURIComponent(JSON.stringify(excerpt)),
      }
      api.getReminders.mockResolvedValueOnce([due] as never)

      expect(await getReminders()).toEqual([
        {
          id: 'a',
          descriptionText: 'Notiz',
          descriptionHtml: '',
          mail: { messageId: 'm@example.com', excerpt },
          waiting: null,
        },
      ])
    })

    it('verwirft eine Erinnerung nur mit der Kennung des Eintrags', async () => {
      const due = { calendarId: 'k1', id: 'a', recurrenceId: 'r1', title: 'Sitzung' }

      await dismissReminder(due)

      expect(api.dismissReminder).toHaveBeenCalledExactlyOnceWith({
        calendarId: 'k1',
        id: 'a',
        recurrenceId: 'r1',
      })
    })

    it('meldet, wenn sich die fälligen Erinnerungen ändern, bis der Zuhörer sich abmeldet', () => {
      let count = 0
      const stop = onReminder(() => {
        count += 1
      })

      for (const listener of api.onReminder.listeners) listener(undefined)
      stop()

      expect(count).toBe(1)
      expect(api.onReminder.listeners.size).toBe(0)
    })
  })

  describe('Einladungen aus Mails (K5.1)', () => {
    it('liest eine Einladung; der Termin kommt als Eintrag des Add-ins', async () => {
      api.readInvitation.mockResolvedValueOnce({
        method: 'request',
        state: 'new',
        item: { id: 'uid-1', title: 'Workshop', descriptionText: 'Bitte vorbereiten' },
      })

      const invitation = await readInvitation(7, 'BEGIN:VCALENDAR')

      expect(api.readInvitation).toHaveBeenCalledExactlyOnceWith(7, 'BEGIN:VCALENDAR')
      expect(invitation).toMatchObject({
        method: 'request',
        state: 'new',
        item: { id: 'uid-1', title: 'Workshop', descriptionText: 'Bitte vorbereiten', mail: null },
      })
    })

    it('reicht Antworten, Nachtragen und Eintragen an das Experiment weiter', async () => {
      api.answerInvitation.mockResolvedValueOnce({ isSent: true })

      expect(await answerInvitation(7, 'ICS', 'tentative', 'k1')).toEqual({ isSent: true })
      await applyInvitation(7, 'ICS')
      await saveInvitation(7, 'ICS', 'k2')

      expect(api.answerInvitation).toHaveBeenCalledExactlyOnceWith(7, 'ICS', 'tentative', 'k1')
      expect(api.applyInvitation).toHaveBeenCalledExactlyOnceWith(7, 'ICS')
      expect(api.saveInvitation).toHaveBeenCalledExactlyOnceWith(7, 'ICS', 'k2')
    })

    it('meldet einen Fehler beim Schreiben mit einem Satz für den User', async () => {
      api.saveInvitation.mockRejectedValueOnce(new Error('calendar-read-only: Feiertage'))

      await expect(saveInvitation(7, 'ICS', 'k2')).rejects.toMatchObject({
        name: 'CalendarDataError',
        code: 'calendar-read-only',
      })
    })
  })

  it('meldet Änderungen an den Kalendern getrennt von denen an Einträgen', () => {
    const stop = onCalendarChange(() => undefined)

    expect(api.onCalendarChange.listeners.size).toBe(1)
    expect(api.onChange.listeners.size).toBe(0)
    stop()
    expect(api.onCalendarChange.listeners.size).toBe(0)
  })
})
