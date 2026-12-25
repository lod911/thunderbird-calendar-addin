import { describe, expect, it } from 'vitest'
import { parseMailRequest, parseShowRequest } from '../core/mail/request'
import {
  installMailMenu,
  MAIL_WINDOW,
  type MailActionApi,
  openMailWindow,
  openRequestWindow,
  QUICK_WINDOW,
  typeOfMenu,
} from './mail-action'

function fakeApi({ displayed = 42 as number | null, remembered = null as number | null } = {}) {
  const log: unknown[][] = []
  const api: MailActionApi = {
    displayedMessage: async (tabId) => {
      log.push(['displayedMessage', tabId])
      return displayed
    },
    openWindow: async (options) => {
      log.push(['openWindow', options])
      return 9
    },
    closeWindow: async (windowId) => {
      log.push(['closeWindow', windowId])
      if (windowId === 404) throw new Error('Fenster gibt es nicht mehr')
    },
    rememberedWindow: async () => remembered,
    rememberWindow: async (windowId) => void log.push(['rememberWindow', windowId]),
  }
  return { api, log }
}

describe('Knopf «Termin / Aufgabe» bei der Mail (V134)', () => {
  it('hängt die zwei Zeilen «Termin» und «Aufgabe» ans Menü des Knopfs', async () => {
    const calls: unknown[][] = []
    const menus = {
      removeAll: async () => void calls.push(['removeAll']),
      create: (properties: unknown) => void calls.push(['create', properties]),
    }

    await installMailMenu(menus, { task: 'Aufgabe', event: 'Termin', commands: 'Befehle …' })

    const contexts = ['message_display_action_menu']
    expect(calls).toEqual([
      ['removeAll'],
      ['create', { id: 'mail-event', title: 'Termin', contexts }],
      ['create', { id: 'mail-task', title: 'Aufgabe', contexts }],
      // Darunter, abgesetzt: der Weg ins Befehlsmenü ohne Kürzel (V166)
      ['create', { id: 'mail-sep', type: 'separator', contexts }],
      ['create', { id: 'mail-commands', title: 'Befehle …', contexts }],
    ])
  })

  it('erkennt an der gewählten Zeile die Art', () => {
    expect(typeOfMenu('mail-task')).toBe('task')
    expect(typeOfMenu('mail-event')).toBe('event')
    expect(typeOfMenu('etwas-anderes')).toBeNull()
    expect(typeOfMenu(7)).toBeNull()
  })
})

describe('Fenster bei der Mail (V135)', () => {
  it('öffnet ein kleines Fenster mit dem Feld zur gezeigten Mail', async () => {
    const { api, log } = fakeApi()

    await openMailWindow(api, 3, 'task')

    const [, opened] = log.find(([name]) => name === 'openWindow') as [string, { url: string }]
    expect(opened).toMatchObject({ type: 'popup', ...MAIL_WINDOW })
    expect(opened.url.startsWith('calendar/calendar.html?')).toBe(true)
    expect(parseMailRequest(opened.url.slice(opened.url.indexOf('?')))).toEqual({
      messageId: 42,
      type: 'task',
    })
    expect(log.at(-1)).toEqual(['rememberWindow', 9])
  })

  it('tut nichts, wenn der Tab keine einzelne Mail zeigt', async () => {
    const { api, log } = fakeApi({ displayed: null })

    await openMailWindow(api, 3, 'event')

    expect(log).toEqual([['displayedMessage', 3]])
  })

  it('schliesst ein früheres Fenster: Es gibt höchstens eines', async () => {
    const { api, log } = fakeApi({ remembered: 5 })

    await openMailWindow(api, 3, 'event')

    expect(log.map(([name]) => name)).toEqual([
      'displayedMessage',
      'closeWindow',
      'openWindow',
      'rememberWindow',
    ])
    expect(log[1]).toEqual(['closeWindow', 5])
  })

  it('öffnet auch, wenn das frühere Fenster schon zu ist', async () => {
    const { api, log } = fakeApi({ remembered: 404 })

    await openMailWindow(api, 3, 'event')

    expect(log.at(-1)).toEqual(['rememberWindow', 9])
  })

  it('öffnet für eine Schnellaktion ein niedriges Fenster nur für die Meldung (V164)', async () => {
    const { api, log } = fakeApi({ remembered: 5 })
    const quick = { type: 'task', rule: 'friday', minute: 480, calendarId: null } as const

    await openRequestWindow(api, { messageId: 40, type: 'task', quick })

    expect(log.map(([name]) => name)).toEqual(['closeWindow', 'openWindow', 'rememberWindow'])
    const [, opened] = log[1] as [string, { url: string }]
    expect(opened).toMatchObject({ type: 'popup', ...QUICK_WINDOW })
    expect(QUICK_WINDOW.height).toBeLessThan(MAIL_WINDOW.height / 3)
    expect(parseMailRequest(opened.url.slice(opened.url.indexOf('?')))).toEqual({
      messageId: 40,
      type: 'task',
      quick,
    })
  })

  it('öffnet für «Aufgabe …» aus dem Rechtsklick-Menü das Feld in voller Höhe', async () => {
    const { api, log } = fakeApi()

    await openRequestWindow(api, { messageId: 40, type: 'event' })

    expect(log[0]?.[1]).toMatchObject(MAIL_WINDOW)
  })
})

describe('parseShowRequest', () => {
  const ref = { calendarId: 'k1', id: 'a', recurrenceId: null }
  const request = { ref, startMs: 1000, at: 50_000, area: 'plan' }

  it('kennt den Bereich: Die Erinnerung zeigt Heutiges im Bereich Heute (V139)', () => {
    expect(parseShowRequest({ ...request, area: 'today' }, 60_000)?.area).toBe('today')
    expect(parseShowRequest({ ref, startMs: 1000, at: 50_000 }, 60_000)?.area).toBe('plan')
    expect(parseShowRequest({ ...request, area: 'irgendwo' }, 60_000)?.area).toBe('plan')
  })

  it('nimmt einen frischen Wunsch «Im Kalender zeigen»', () => {
    expect(parseShowRequest(request, 60_000)).toEqual(request)
    expect(parseShowRequest({ ...request, startMs: null }, 60_000)?.startMs).toBeNull()
    expect(
      parseShowRequest({ ...request, ref: { ...ref, recurrenceId: 'r1' } }, 60_000)?.ref,
    ).toEqual({ ...ref, recurrenceId: 'r1' })
  })

  it('kennt den Wunsch, das Feld des Eintrags gleich zu öffnen (V180)', () => {
    expect(parseShowRequest({ ...request, isOpen: true }, 60_000)).toEqual({
      ...request,
      isOpen: true,
    })
    expect(parseShowRequest({ ...request, isOpen: 'ja' }, 60_000)).toEqual(request)
  })

  it('übergeht einen alten Wunsch: Der Tab soll später nicht von selbst springen', () => {
    expect(parseShowRequest(request, 50_000 + 60_001)).toBeNull()
  })

  it('übergeht Unlesbares', () => {
    expect(parseShowRequest(null, 60_000)).toBeNull()
    expect(parseShowRequest('a', 60_000)).toBeNull()
    expect(parseShowRequest({ ...request, ref: { id: 'a' } }, 60_000)).toBeNull()
    expect(parseShowRequest({ ...request, startMs: 'morgen' }, 60_000)).toBeNull()
    expect(parseShowRequest({ ref, startMs: 1 }, 60_000)).toBeNull()
  })
})

describe('parseMailRequest', () => {
  it('liest nur vollständige Wünsche', () => {
    expect(parseMailRequest('?mail=12&type=event')).toEqual({ messageId: 12, type: 'event' })
    expect(parseMailRequest('')).toBeNull()
    expect(parseMailRequest('?mail=12')).toBeNull()
    expect(parseMailRequest('?mail=zwölf&type=task')).toBeNull()
    expect(parseMailRequest('?mail=12&type=notiz')).toBeNull()
  })
})
