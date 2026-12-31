import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  composeTable,
  forwardMail,
  insertTableInEditor,
  onFindRequest,
  onShowTask,
  openMail,
  replyToMail,
  replyWithTable,
  requestFind,
  showInTasks,
  showMailInFolder,
} from './mail'

const HTML_BODY = '<html><body><p><br></p><blockquote type="cite">Hallo</blockquote></body></html>'
const api = {
  messages: { query: vi.fn(async (..._args: unknown[]) => ({ messages: [{ id: 7 }] })) },
  compose: {
    beginNew: vi.fn(async (..._args: unknown[]) => ({ id: 31 })),
    beginReply: vi.fn(async (..._args: unknown[]) => ({ id: 32 })),
    beginForward: vi.fn(async (..._args: unknown[]) => ({})),
    getComposeDetails: vi.fn(async (..._args: unknown[]) => ({
      isPlainText: false,
      body: HTML_BODY,
      plainTextBody: '',
    })),
    setComposeDetails: vi.fn(async (..._args: unknown[]) => undefined),
  },
  messageDisplay: { open: vi.fn(async (..._args: unknown[]) => ({})) },
  calendarData: {
    hasSender: vi.fn(async () => true),
    showMailInFolder: vi.fn(async (..._args: unknown[]) => true),
  },
  runtime: { sendMessage: vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined) },
}

beforeEach(() => vi.stubGlobal('messenger', api))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('«Mail öffnen» (V136, V142)', () => {
  it('öffnet die Mail über ihre Kennung in einem Tab', async () => {
    expect(await openMail('a@example.com')).toEqual({ status: 'done' })

    expect(api.messageDisplay.open).toHaveBeenCalledExactlyOnceWith({
      headerMessageId: 'a@example.com',
      active: true,
    })
  })

  it('meldet «nicht mehr vorhanden», wenn Thunderbird die Mail nirgends findet', async () => {
    api.messageDisplay.open.mockRejectedValueOnce(
      new Error('Unknown or invalid headerMessageId: a@example.com.'),
    )

    expect(await openMail('a@example.com')).toEqual({ status: 'gone' })
  })

  it('nennt den Grund, wenn das Öffnen anders scheitert', async () => {
    api.messageDisplay.open.mockRejectedValueOnce(new Error('Kein Fenster'))

    expect(await openMail('a@example.com')).toEqual({ status: 'failed', reason: 'Kein Fenster' })
  })
})

describe('«Mail im Ordner anzeigen»', () => {
  it('sucht die Mail über ihre Kennung, wo sie heute liegt, und lässt sie dort wählen', async () => {
    api.messages.query.mockResolvedValueOnce({ messages: [{ id: 7 }, { id: 9 }] })

    expect(await showMailInFolder('a@example.com')).toEqual({ status: 'done' })

    expect(api.messages.query).toHaveBeenCalledExactlyOnceWith({ headerMessageId: 'a@example.com' })
    // Alle Fundorte: Das Add-in nimmt den ersten, der nicht im Papierkorb liegt
    expect(api.calendarData.showMailInFolder).toHaveBeenCalledExactlyOnceWith([7, 9])
    expect(api.messageDisplay.open).not.toHaveBeenCalled()
  })

  it('meldet «nicht mehr vorhanden», wenn die Mail nirgends liegt oder sich nicht zeigen lässt', async () => {
    api.messages.query.mockResolvedValueOnce({ messages: [] })
    expect(await showMailInFolder('a@example.com')).toEqual({ status: 'gone' })
    expect(api.calendarData.showMailInFolder).not.toHaveBeenCalled()

    api.calendarData.showMailInFolder.mockResolvedValueOnce(false)
    expect(await showMailInFolder('a@example.com')).toEqual({ status: 'gone' })
  })

  it('nennt den Grund, wenn es anders scheitert', async () => {
    api.messages.query.mockRejectedValueOnce(new Error('Kein Fenster'))

    expect(await showMailInFolder('a@example.com')).toEqual({
      status: 'failed',
      reason: 'Kein Fenster',
    })
  })
})

describe('«Antworten» und «Weiterleiten» (V142)', () => {
  it('sucht die Mail und öffnet die Antwort an den Absender', async () => {
    expect(await replyToMail('a@example.com')).toEqual({ status: 'done' })

    expect(api.messages.query).toHaveBeenCalledExactlyOnceWith({
      headerMessageId: 'a@example.com',
    })
    expect(api.compose.beginReply).toHaveBeenCalledExactlyOnceWith(7, 'replyToSender')
  })

  it('öffnet das Weiterleiten', async () => {
    expect(await forwardMail('a@example.com')).toEqual({ status: 'done' })

    expect(api.compose.beginForward).toHaveBeenCalledExactlyOnceWith(7)
  })

  it('meldet «nicht mehr vorhanden», wenn die Suche nichts findet', async () => {
    api.messages.query.mockResolvedValueOnce({ messages: [] })

    expect(await replyToMail('a@example.com')).toEqual({ status: 'gone' })
    expect(api.compose.beginReply).not.toHaveBeenCalled()
  })

  it('öffnet nichts ohne Mailkonto mit Absenderadresse', async () => {
    api.calendarData.hasSender.mockResolvedValue(false)

    expect(await replyToMail('a@example.com')).toEqual({ status: 'noSender' })
    expect(await forwardMail('a@example.com')).toEqual({ status: 'noSender' })
    expect(api.compose.beginReply).not.toHaveBeenCalled()
    expect(api.compose.beginForward).not.toHaveBeenCalled()
    api.calendarData.hasSender.mockResolvedValue(true)
  })

  it('nennt den Grund, wenn die Suche oder das Fenster scheitert', async () => {
    api.messages.query.mockRejectedValueOnce(new Error('Suche gestört'))
    expect(await replyToMail('a@example.com')).toEqual({
      status: 'failed',
      reason: 'Suche gestört',
    })

    api.compose.beginForward.mockRejectedValueOnce(new Error('Fenster gestört'))
    expect(await forwardMail('a@example.com')).toEqual({
      status: 'failed',
      reason: 'Fenster gestört',
    })
  })
})

// Die Wünsche an die Tabs gehen über den Speicher: Der Tab hört auf dessen Änderungen
type Changed = (changes: Record<string, { newValue?: unknown }>, area: string) => void
let stored: Record<string, unknown>
let listeners: Changed[]
const withStorage = () => {
  stored = {}
  listeners = []
  const storage = {
    local: {
      set: vi.fn(async (values: Record<string, unknown>) => {
        Object.assign(stored, values)
        for (const listener of listeners) {
          listener(
            Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { newValue: v }])),
            'local',
          )
        }
      }),
      get: vi.fn(async (key: string) => ({ [key]: stored[key] })),
    },
    onChanged: {
      addListener: (listener: Changed) => void listeners.push(listener),
      removeListener: (listener: Changed) => {
        listeners = listeners.filter((candidate) => candidate !== listener)
      },
    },
  }
  const windows = {
    getAll: vi.fn(async () => [{ id: 3, focused: true }]),
    update: vi.fn(async () => ({})),
  }
  const spaces = { query: vi.fn(async () => [{ id: 9 }]), open: vi.fn(async () => ({})) }
  vi.stubGlobal('messenger', { ...api, storage, windows, spaces })
  return { windows, spaces }
}

describe('Wunsch «Aufgabe zeigen» an den Tab «Linus-Aufgaben» (K12.15)', () => {
  const task = { calendarId: 'work', id: 'offerte', recurrenceId: null, startMs: 7_000 }

  it('legt den Wunsch ab und holt den Tab der Aufgaben nach vorn', async () => {
    const { spaces, windows } = withStorage()

    await showInTasks(task)

    expect(stored.showTask).toMatchObject({
      ref: { calendarId: 'work', id: 'offerte', recurrenceId: null },
      startMs: 7_000,
    })
    expect(spaces.query).toHaveBeenCalledExactlyOnceWith({
      name: 'linus_aufgaben',
      isSelfOwned: true,
    })
    expect(spaces.open).toHaveBeenCalledExactlyOnceWith(9, 3)
    expect(windows.update).toHaveBeenCalledExactlyOnceWith(3, { focused: true })
  })

  it('nennt den Grund im Protokoll, wenn es den Knopf der Bereichsleiste nicht gibt', async () => {
    const { spaces } = withStorage()
    spaces.query.mockResolvedValue([])
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})

    await showInTasks(task)

    expect(spaces.open).not.toHaveBeenCalled()
    expect(error).toHaveBeenCalledWith(
      expect.stringMatching(/^\[Linus-Kalender\] .*linus_aufgaben/),
    )
    error.mockRestore()
  })

  it('meldet dem Tab jeden Wunsch, auch einen kurz vor seinem Öffnen, bis er sich abmeldet', async () => {
    withStorage()
    await showInTasks(task)
    const seen: unknown[] = []

    const stop = onShowTask((request) => seen.push(request.ref.id))
    await vi.waitFor(() => expect(seen).toEqual(['offerte']))
    await showInTasks({ ...task, id: 'belege' })
    stop()
    await showInTasks({ ...task, id: 'garten' })

    expect(seen).toEqual(['offerte', 'belege'])
  })
})

describe('Wunsch «Andere Zeit vorschlagen» an den Kalender-Tab (V155)', () => {
  const wish = {
    startMs: new Date(2027, 0, 14, 13).getTime(),
    durationMinutes: 60,
    reply: { messageId: 'einladung@example.com', sender: 'Rita Beispiel', subject: 'Workshop' },
  }

  it('legt den Wunsch ab und holt den Kalender-Tab nach vorn', async () => {
    const { spaces, windows } = withStorage()

    await requestFind(wish)

    expect(stored.findRequest).toMatchObject(wish)
    expect(spaces.open).toHaveBeenCalledExactlyOnceWith(9, 3)
    expect(windows.update).toHaveBeenCalledExactlyOnceWith(3, { focused: true })
  })

  it('meldet dem Kalender-Tab jeden neuen Wunsch, bis er sich abmeldet', async () => {
    withStorage()
    const seen: unknown[] = []
    const stop = onFindRequest((request) => seen.push(request.reply?.subject))
    await Promise.resolve()

    await requestFind(wish)
    stop()
    await requestFind({ ...wish, reply: { ...wish.reply, subject: 'Später' } })

    expect(seen).toEqual(['Workshop'])
  })

  it('meldet auch einen Wunsch, der kurz vor dem Öffnen des Tabs kam', async () => {
    withStorage()
    await requestFind(wish)
    const seen: unknown[] = []

    onFindRequest((request) => seen.push(request.startMs))
    await vi.waitFor(() => expect(seen).toEqual([wish.startMs]))
  })
})

describe('Tabelle aus «Zeit finden» in eine Mail (V154, V155)', () => {
  const table = { html: '<p>Satz</p><table></table>', text: 'Satz\n\nZeile' }

  it('öffnet eine neue Mail ohne Empfänger und Betreff und setzt die Tabelle an den Anfang', async () => {
    expect(await composeTable(table)).toEqual({ status: 'done' })

    expect(api.compose.beginNew).toHaveBeenCalledExactlyOnceWith()
    expect(api.compose.getComposeDetails).toHaveBeenCalledExactlyOnceWith(31)
    expect(api.compose.setComposeDetails).toHaveBeenCalledExactlyOnceWith(31, {
      body: '<html><body><p>Satz</p><table></table><p><br></p><blockquote type="cite">Hallo</blockquote></body></html>',
    })
  })

  it('schreibt Zeilen, wenn der User Mails als reinen Text verfasst', async () => {
    api.compose.getComposeDetails.mockResolvedValueOnce({
      isPlainText: true,
      body: '',
      plainTextBody: '\n-- \nBen',
    })

    await composeTable(table)

    expect(api.compose.setComposeDetails).toHaveBeenCalledExactlyOnceWith(31, {
      plainTextBody: 'Satz\n\nZeile\n\n-- \nBen',
    })
  })

  it('öffnet die Antwort an den Absender und setzt die Tabelle über das Zitat', async () => {
    expect(await replyWithTable('a@example.com', table)).toEqual({ status: 'done' })

    expect(api.messages.query).toHaveBeenCalledExactlyOnceWith({
      headerMessageId: 'a@example.com',
    })
    expect(api.compose.beginReply).toHaveBeenCalledExactlyOnceWith(7, 'replyToSender')
    expect(api.compose.setComposeDetails).toHaveBeenCalledExactlyOnceWith(32, {
      body: '<html><body><p>Satz</p><table></table><p><br></p><blockquote type="cite">Hallo</blockquote></body></html>',
    })
  })

  it('schreibt nur die Tabelle, wenn sich der Anfang des Textes nicht finden lässt', async () => {
    api.compose.getComposeDetails.mockResolvedValueOnce({
      isPlainText: false,
      body: 'ohne Rumpf',
      plainTextBody: '',
    })

    expect(await replyWithTable('a@example.com', table)).toEqual({ status: 'done' })

    expect(api.compose.setComposeDetails).toHaveBeenCalledExactlyOnceWith(32, {
      body: table.html,
      plainTextBody: table.text,
    })
  })

  it('öffnet nichts ohne Mailkonto mit Absenderadresse', async () => {
    api.calendarData.hasSender.mockResolvedValue(false)

    expect(await composeTable(table)).toEqual({ status: 'noSender' })
    expect(await replyWithTable('a@example.com', table)).toEqual({ status: 'noSender' })
    expect(api.compose.beginNew).not.toHaveBeenCalled()
    expect(api.compose.beginReply).not.toHaveBeenCalled()
    api.calendarData.hasSender.mockResolvedValue(true)
  })

  it('meldet «nicht mehr vorhanden», wenn die Mail der Einladung fehlt', async () => {
    api.messages.query.mockResolvedValueOnce({ messages: [] })

    expect(await replyWithTable('a@example.com', table)).toEqual({ status: 'gone' })
  })

  it('nennt den Grund, wenn das Fenster scheitert', async () => {
    api.compose.beginNew.mockRejectedValueOnce(new Error('Fenster gestört'))

    expect(await composeTable(table)).toEqual({ status: 'failed', reason: 'Fenster gestört' })
  })
})

describe('Tabelle in die offene Mail im Linus-Editor (K8.9)', () => {
  const table = { html: '<table><tr><td>Di.</td></tr></table>', text: 'Di.' }

  it('schickt die Tabelle an Linus-Mail, mit dem Fenster des Editors', async () => {
    api.runtime.sendMessage.mockResolvedValueOnce({ inserted: true })

    expect(await insertTableInEditor(12, table)).toEqual({ status: 'done' })

    expect(api.runtime.sendMessage).toHaveBeenCalledExactlyOnceWith('mail-addin@lod911', {
      type: 'insertTable',
      editorWindowId: 12,
      html: table.html,
    })
  })

  it('meldet «nicht mehr offen», wenn kein Fenster antwortet oder Linus-Mail fehlt', async () => {
    api.runtime.sendMessage.mockResolvedValueOnce(undefined)
    expect(await insertTableInEditor(12, table)).toEqual({ status: 'gone' })

    api.runtime.sendMessage.mockRejectedValueOnce(new Error('Could not establish connection'))
    expect(await insertTableInEditor(12, table)).toEqual({ status: 'gone' })
  })
})
