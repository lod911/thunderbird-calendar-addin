// K6.3: Aufgabe zuweisen im echten Thunderbird. Das Fenster zum Verfassen geht mit Empfänger,
// Betreff, Text und Anhang auf; «wartet auf …» entsteht erst nach dem Absenden. Gesendet wird nie:
// Der Test löst nur die Ereignisse aus, die Thunderbird nach dem Senden selbst auslöst.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startOfDay } from '../../src/core/time/days'
import { propKey, readTnef, textOf } from '../../src/core/tnef/tnef'
import { ics } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient
let calendarId: string

const today = startOfDay(Date.now())
/** 20270112T070000Z */
const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '')
const START = today + 8 * 3_600_000
const TASK = `BEGIN:VTODO
UID:belege
DTSTAMP:20270101T080000Z
SUMMARY:Belege prüfen
DTSTART:${stamp(START)}
DUE:${stamp(START + 30 * 60_000)}
DESCRIPTION:Bitte bis Ende Monat.
END:VTODO`
const SERIES = `BEGIN:VTODO
UID:giessen
DTSTAMP:20270101T080000Z
SUMMARY:Giessen
DTSTART:${stamp(START + 3_600_000)}
DUE:${stamp(START + 3_600_000 + 15 * 60_000)}
RRULE:FREQ=DAILY
END:VTODO`
const GONE = `BEGIN:VTODO
UID:weg
DTSTAMP:20270101T080000Z
SUMMARY:Altpapier
DTSTART:${stamp(START + 2 * 3_600_000)}
DUE:${stamp(START + 2 * 3_600_000 + 15 * 60_000)}
END:VTODO`
const ERIKA = 'Erika Muster <erika@example.org>'

const unfolded = async (id: string) =>
  ((await client.storedIcs(calendarId, id)) ?? '').replace(/\r?\n[ \t]/g, '')
const waitingLine = async (id: string) =>
  (await unfolded(id)).split(/\r?\n/).find((line) => line.startsWith('X-LINUS-WAITING')) ?? null
const stored = async (id: string) => {
  const line = await waitingLine(id)
  return line
    ? (JSON.parse(decodeURIComponent(line.slice(line.indexOf(':') + 1))) as unknown)
    : null
}
const text = (bytes: number[]) => new TextDecoder().decode(new Uint8Array(bytes))
const composeOpen = (subject: string) =>
  client.waitFor(`Mail «${subject}» offen`, async () => {
    const open = await client.composeWindows()
    return open.some((entry) => entry.subject === subject) ? open : null
  })
async function closeCompose(): Promise<void> {
  await client.closeComposeWindows()
  await client.waitFor('Fenster zu', async () => (await client.composeWindows()).length === 0)
}
/** Öffnet das Feld der Aufgabe und den Dialog «Aufgabe zuweisen» */
async function openDialog(id: string): Promise<void> {
  if ((await client.texts('.panel')).length > 0) await client.click('.panel [data-act="cancel"]')
  await client.press(`[data-item="${id}"]`)
  await client.waitForElements('.panel [data-act="assign"]')
  await client.click('.panel [data-act="assign"]')
  await client.waitForElements('.dlg #assign-to')
}
async function assign(id: string, to: string, form: 'ics' | 'outlook' = 'ics'): Promise<void> {
  await openDialog(id)
  await client.fill('.dlg #assign-to', to)
  if (form === 'outlook') await client.click('.dlg input[name="form"][value="outlook"]')
  await client.click('.dlg [data-answer="open"]')
}

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  calendarId = await client.createCalendar('Arbeit', '#1f6feb')
  await client.addIcs(calendarId, ics(TASK, SERIES, GONE))
  await client.openCalendarTab()
  await client.waitForElements('[data-item="belege"]')
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Aufgabe zuweisen: der Weg im Feld (V170)', () => {
  it('zeigt den Abschnitt «Zuweisen» und den Dialog', async () => {
    await openDialog('belege')

    expect(await client.texts('.panel [data-section="assign"] .lb')).toEqual(['Zuweisen'])
    expect(await client.texts('.dlg h2')).toEqual(['Aufgabe zuweisen'])
    expect(await client.texts('.dlg .opts label')).toEqual([
      'Lesbare Mail mit der Aufgabe als Datei',
      'Aufgabenanfrage im Outlook-Format (nicht an Outlook geprüft)',
    ])
    await client.fill('.dlg #assign-to', ERIKA)
    await client.screenshot('zuweisen-dialog.png')
    await client.setDark(true)
    await client.screenshot('zuweisen-dialog-dunkel.png')
    await client.setDark(false)
  })

  it('sagt ohne Mailkonto, was fehlt, und öffnet nichts (V142)', async () => {
    await client.click('.dlg [data-answer="open"]')

    expect(await client.waitForElements('.dlg [data-note="assign-error"]')).toEqual([
      'Zum Zuweisen braucht es ein Mailkonto mit Absenderadresse.',
    ])
    expect(await client.composeWindows()).toEqual([])
    await client.click('.dlg [data-answer="cancel"]')
  })

  it('öffnet die Mail mit Empfänger, Betreff, lesbarem Text und der Aufgabe als Datei', async () => {
    await client.addMailAccount()

    await assign('belege', ERIKA)

    expect(await composeOpen('Aufgabe: Belege prüfen')).toEqual([
      { subject: 'Aufgabe: Belege prüfen', to: ERIKA },
    ])
    expect(await client.isComposePlainText()).toBe(true)
    const [body] = await client.composeBodies()
    expect(body).toContain('Titel: Belege prüfen')
    expect(body).toMatch(/Fällig: .+ \d{4}, 08:00/)
    expect(body).toContain('Bitte bis Ende Monat.')
    const attachments = await client.composeAttachments()
    expect(attachments.map(({ name, contentType }) => ({ name, contentType }))).toEqual([
      { name: 'Aufgabe.ics', contentType: 'text/calendar' },
    ])
    const ics = text(attachments[0]?.bytes ?? []).split('\r\n')
    expect(ics).toContain('BEGIN:VTODO')
    expect(ics).toContain('UID:belege')
    expect(ics).toContain('SUMMARY:Belege prüfen')
    expect(ics).toContain(`DTSTART:${stamp(START)}`)
    expect(ics).toContain(`DUE:${stamp(START + 30 * 60_000)}`)
    expect(ics).toContain('DESCRIPTION:Bitte bis Ende Monat.')
    expect(ics.some((line) => line.startsWith('METHOD') || line.startsWith('X-LINUS'))).toBe(false)
    // Der Dialog ist zu, das Feld bleibt
    expect(await client.texts('.dlg')).toEqual([])
    expect(await client.texts('.panel [data-act="assign"]')).toHaveLength(1)
  })

  it('ändert nichts, solange die Mail nicht abgeschickt ist, auch nach dem Schliessen (V172)', async () => {
    expect(await waitingLine('belege')).toBeNull()

    await closeCompose()

    expect(await waitingLine('belege')).toBeNull()
    expect(await client.texts('[data-note="waiting"]')).toEqual([])
  })
})

describe('«wartet auf …» nach dem Absenden (V172)', () => {
  it('setzt den Zustand, sobald Thunderbird die Mail gesendet hat, und zeigt ihn im Feld', async () => {
    const before = Date.now()
    await assign('belege', ERIKA)
    await composeOpen('Aufgabe: Belege prüfen')

    await client.simulateSent()

    const waiting = await client.waitFor('wartet auf', () => stored('belege'))
    expect(waiting).toMatchObject({ to: [ERIKA], form: 'ics' })
    const { sinceMs } = waiting as { sinceMs: number }
    expect(sinceMs).toBeGreaterThanOrEqual(before)
    expect(sinceMs).toBeLessThanOrEqual(Date.now())
    const [note] = await client.waitForElements('.panel [data-note="waiting"]')
    expect(note).toMatch(/^Wartet auf Erika Muster seit .+\.$/)
    await closeCompose()
    // Auch an der Aufgabe in der Woche steht die Sanduhr; der Hinweis nennt, auf wen
    expect(
      await client.page<string | null>(
        `return content.document.querySelector('.blk[data-item="belege"] [data-mark="waiting"]')
          ?.getAttribute('title') ?? null;`,
      ),
    ).toBe('wartet auf Erika Muster')
    await client.show('.panel [data-section="assign"]')
    await client.screenshot('zuweisen-wartet.png')
    await client.setDark(true)
    await client.screenshot('zuweisen-wartet-dunkel.png')
    await client.setDark(false)
  })

  it('endet mit «Antwort erhalten» und kommt mit «Rückgängig» zurück', async () => {
    await client.click('.panel [data-act="answered"]')

    expect(await client.waitForElements('.toast .msg')).toEqual(['Antwort erhalten: Belege prüfen'])
    await client.waitFor('beendet', async () => (await waitingLine('belege')) === null)
    expect(await client.texts('.panel [data-note="waiting"]')).toEqual([])

    await client.click('.toast [data-act="undo"]')

    expect(await client.waitFor('wieder da', () => stored('belege'))).toMatchObject({ to: [ERIKA] })
  })

  it('nimmt die Empfänger, an die die Mail wirklich ging, auch nach dem Schlaf des Hintergrunds', async () => {
    await assign('giessen', ERIKA)
    await composeOpen('Aufgabe: Giessen')
    await client.setComposeTo('Max Beispiel <max@example.org>')
    await client.terminateBackground()
    expect(await client.isBackgroundRunning()).toBe(false)

    await client.simulateSent('later')

    // Die Serie wartet als Ganzes: Der Zustand steht am Stammeintrag
    expect(await client.waitFor('wartet auf', () => stored('giessen'))).toMatchObject({
      to: ['Max Beispiel <max@example.org>'],
      form: 'ics',
    })
    expect(await unfolded('giessen')).toContain('RRULE:FREQ=DAILY')
    await closeCompose()
  })

  it('meldet im kleinen Fenster, wenn die Mail gesendet ist und es die Aufgabe nicht mehr gibt (V173)', async () => {
    await assign('weg', ERIKA)
    await composeOpen('Aufgabe: Altpapier')
    await client.api(`deleteItem(
      { calendarId: ${JSON.stringify(calendarId)}, id: 'weg', recurrenceId: null }, 'all', false)`)

    await client.simulateSent()

    const noticeOpen = async () =>
      (await client.popupUrls()).some((url) => url.includes('?notice='))
    await client.waitFor('Fenster mit der Meldung', noticeOpen)
    await client.inPopup('?notice=', async () => {
      const [text] = await client.waitForElements('.mailwin .emp')
      expect(text).toMatch(
        /^Die Mail ist gesendet, aber «wartet auf …» liess sich nicht speichern\. \(.+\)$/,
      )
      await client.screenshotPopup('?notice=', 'zuweisen-nicht-gespeichert.png')
      await client.click('.mailwin [data-act="close"]')
    })
    await client.waitFor('Fenster zu', async () => !(await noticeOpen()))
    await closeCompose()
  })
})

describe('Aufgabenanfrage im Outlook-Format (V171)', () => {
  it('hängt winmail.dat an: eine Aufgabenanfrage mit der eingebetteten Aufgabe', async () => {
    await assign('belege', ERIKA, 'outlook')
    await composeOpen('Aufgabe: Belege prüfen')

    const attachments = await client.composeAttachments()
    expect(attachments.map(({ name, contentType }) => ({ name, contentType }))).toEqual([
      { name: 'winmail.dat', contentType: 'application/ms-tnef' },
    ])
    const file = readTnef(Uint8Array.from(attachments[0]?.bytes ?? []))
    expect(file).toMatchObject({ messageClass: 'IPM.TaskRequest', isTruncated: false })
    const task = file?.attachments[0]?.embedded
    expect(task).toMatchObject({ messageClass: 'IPM.Task', isTruncated: false })
    expect(textOf(task?.props ?? new Map(), propKey(0x0037))).toBe('Belege prüfen')
    // Der lesbare Text steht trotzdem in der Mail
    expect((await client.composeBodies())[0]).toContain('Titel: Belege prüfen')

    await client.simulateSent()

    expect(
      await client.waitFor('wartet auf', async () => {
        const waiting = (await stored('belege')) as { form?: string } | null
        return waiting?.form === 'outlook' ? waiting : null
      }),
    ).toMatchObject({ to: [ERIKA], form: 'outlook' })
    await closeCompose()
  })
})
