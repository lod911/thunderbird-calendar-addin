// «Aufgabe zuweisen» im Feld und «wartet auf …» (K6.3, V170 bis V172).
import { afterEach, describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { press, release } from '../../../tests/support/pointer'
import { at, type RenderedApp, renderApp } from '../../../tests/support/render-app'

let app: RenderedApp
afterEach(() => app?.unmount())

const element = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const found = app.$<T>(selector)
  if (!found) throw new Error(`Nicht gefunden: ${selector}`)
  return found
}
async function open(id: string): Promise<void> {
  release(press(element(`[data-item="${id}"]`)))
  await app.settled()
}
async function type(selector: string, value: string): Promise<void> {
  const input = element<HTMLInputElement>(selector)
  input.focus()
  input.value = value
  input.dispatchEvent(new InputEvent('input', { bubbles: true }))
  await app.settled()
}
const calls = (name: string) => app.source.callsOf(name)
const toast = () => app.text('.toast .msg')
const note = (name: string) => app.text(`[data-note="${name}"]`)

const chore = (more: Parameters<typeof item>[0] = {}) =>
  item({
    id: 'belege',
    type: 'task',
    title: 'Belege',
    startMs: at(12, 8),
    endMs: at(12, 8, 30),
    ...more,
  })
const meeting = () =>
  item({ id: 'sitzung', title: 'Sitzung', startMs: at(12, 9), endMs: at(12, 10) })
const WAITING = {
  to: ['Erika Muster <erika@example.org>'],
  sinceMs: at(11, 14),
  form: 'ics' as const,
}

async function openDialog(entry = chore()): Promise<void> {
  app = await renderApp({ items: [entry] })
  await open(entry.id)
  await app.click('.panel [data-act="assign"]')
}

describe('Abschnitt «Zuweisen» im Feld (V170)', () => {
  it('steht bei einer gespeicherten Aufgabe, mit «Aufgabe zuweisen …»', async () => {
    app = await renderApp({ items: [chore()] })
    await open('belege')
    expect(app.text('.panel [data-section="assign"] .lb')).toBe('Zuweisen')
    expect(app.text('.panel [data-act="assign"]')).toBe('Aufgabe zuweisen …')
    expect(app.$('.dlg')).toBeNull()
  })

  it('fehlt bei einem Termin, bei einer neuen Aufgabe und im Kalender ohne Schreibrecht', async () => {
    app = await renderApp({ items: [meeting()] })
    await open('sitzung')
    expect(app.$('.panel [data-act="assign"]')).toBeNull()
    await app.click('.panel [data-act="cancel"]')
    await app.click('[data-act="new-task"]')
    expect(app.$('.panel')).not.toBeNull()
    expect(app.$('.panel [data-act="assign"]')).toBeNull()
    app.unmount()

    app = await renderApp({
      calendars: [calendar({ id: 'fest', name: 'Fest', isReadOnly: true })],
      items: [chore({ calendarId: 'fest', isReadOnly: true })],
    })
    await open('belege')
    expect(app.$('.panel [data-act="assign"]')).toBeNull()
  })

  it('verlangt bei ungespeicherten Änderungen zuerst das Speichern', async () => {
    app = await renderApp({ items: [chore()] })
    await open('belege')
    await type('.panel [data-f="title"]', 'Belege 2026')
    await app.click('.panel [data-act="assign"]')
    expect(app.$('.dlg')).toBeNull()
    expect(note('assign-unsaved')).toBe('Bitte zuerst speichern, dann zuweisen.')
    expect(app.mail.assigned).toEqual([])
  })
})

describe('Dialog «Aufgabe zuweisen» (V170, V101)', () => {
  it('zeigt Empfänger, die zwei Formen und die Knöpfe; der Fokus steht im Feld «An»', async () => {
    await openDialog()
    const dialog = element('.dlg[role="dialog"]')
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(app.text('.dlg h2')).toBe('Aufgabe zuweisen')
    expect(app.text('.dlg label[for="assign-to"]')).toBe('An (E-Mail, mit Komma getrennt)')
    expect(document.activeElement).toBe(element('#assign-to'))
    expect(app.$$('.dlg .opts label').map((label) => label.textContent)).toEqual([
      'Lesbare Mail mit der Aufgabe als Datei',
      'Aufgabenanfrage im Outlook-Format (nicht an Outlook geprüft)',
    ])
    expect(element<HTMLInputElement>('.dlg input[name="form"]:checked').value).toBe('ics')
    expect(app.$$('.dlg .acts button').map((button) => button.textContent)).toEqual([
      'Abbrechen',
      'Mail öffnen',
    ])
  })

  it('öffnet die Mail mit den Empfängern und der lesbaren Form; das Feld bleibt offen', async () => {
    await openDialog()
    await type('#assign-to', 'Erika Muster <erika@example.org>, max@example.org')
    await app.click('.dlg [data-answer="open"]')
    expect(app.mail.assigned).toEqual([
      {
        id: 'belege',
        to: ['Erika Muster <erika@example.org>', 'max@example.org'],
        form: 'ics',
      },
    ])
    expect(app.$('.dlg')).toBeNull()
    expect(app.$('.panel')).not.toBeNull()
    // Gesetzt wird «wartet auf …» erst nach dem Absenden (V172)
    expect(calls('modifyItem')).toEqual([])
  })

  it('öffnet die Mail auch mit der Eingabetaste im Feld «An»', async () => {
    await openDialog()
    await type('#assign-to', 'erika@example.org')
    element('#assign-to').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    )
    await app.settled()
    expect(app.mail.assigned.map((entry) => entry.to)).toEqual([['erika@example.org']])
  })

  it('nimmt die Outlook-Form, wenn sie gewählt ist', async () => {
    await openDialog()
    await type('#assign-to', 'erika@example.org')
    await app.click('.dlg input[name="form"][value="outlook"]')
    await app.click('.dlg [data-answer="open"]')
    expect(app.mail.assigned).toEqual([
      { id: 'belege', to: ['erika@example.org'], form: 'outlook' },
    ])
  })

  it('verlangt mindestens eine Adresse und nennt, was keine ist', async () => {
    await openDialog()
    await app.click('.dlg [data-answer="open"]')
    expect(note('assign-error')).toBe('Bitte mindestens eine Adresse eingeben.')
    expect(element('#assign-to').getAttribute('aria-invalid')).toBe('true')
    await type('#assign-to', 'erika@example.org, irgendwer')
    await app.click('.dlg [data-answer="open"]')
    expect(note('assign-error')).toBe('Keine gültige Adresse: irgendwer')
    expect(app.mail.assigned).toEqual([])
    expect(app.$('.dlg')).not.toBeNull()
  })

  it('schliesst mit «Abbrechen» und mit Escape, ohne etwas zu öffnen', async () => {
    await openDialog()
    await app.click('.dlg [data-answer="cancel"]')
    expect(app.$('.dlg')).toBeNull()
    await app.click('.panel [data-act="assign"]')
    element('.dlg').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await app.settled()
    expect(app.$('.dlg')).toBeNull()
    expect(app.$('.panel')).not.toBeNull()
    expect(app.mail.assigned).toEqual([])
  })

  it('sagt im Dialog, wenn sich die Mail nicht öffnen liess (V142)', async () => {
    await openDialog()
    app.mail.outcome = { status: 'noSender' }
    await type('#assign-to', 'erika@example.org')
    await app.click('.dlg [data-answer="open"]')
    expect(note('assign-error')).toBe('Zum Zuweisen braucht es ein Mailkonto mit Absenderadresse.')
    app.mail.outcome = { status: 'failed', reason: 'kaputt' }
    await app.click('.dlg [data-answer="open"]')
    expect(note('assign-error')).toBe('Die Mail liess sich nicht öffnen. (kaputt)')
    expect(app.$('.dlg')).not.toBeNull()
  })

  it('sagt, wenn die Wiederholung nicht in die Datei kommt', async () => {
    await openDialog(chore({ repeat: 'custom', isSeries: true }))
    expect(note('assign-repeat')).toBe(
      'Die Wiederholung dieser Aufgabe hat eine eigene Regel; sie steht nicht in der Datei.',
    )
    app.unmount()
    await openDialog(chore({ repeat: 'weekly', isSeries: true }))
    expect(app.$('[data-note="assign-repeat"]')).toBeNull()
    await app.click('.dlg input[name="form"][value="outlook"]')
    expect(note('assign-repeat')).toBe('Die Wiederholung steht nicht in der Aufgabenanfrage.')
  })
})

describe('«wartet auf …» im Feld (V172)', () => {
  it('steht mit Name und Tag da, mit «Antwort erhalten»', async () => {
    app = await renderApp({ items: [chore({ waiting: WAITING })] })
    await open('belege')
    expect(note('waiting')).toBe('Wartet auf Erika Muster seit Mo. 11. Januar.')
    expect(app.text('.panel [data-act="answered"]')).toBe('Antwort erhalten')
    // Noch einmal zuweisen geht weiterhin
    expect(app.$('.panel [data-act="assign"]')).not.toBeNull()
  })

  it('fehlt ohne Zuweisung und bei einer erledigten Aufgabe', async () => {
    app = await renderApp({ items: [chore()] })
    await open('belege')
    expect(app.$('[data-note="waiting"]')).toBeNull()
    expect(app.$('.panel [data-act="answered"]')).toBeNull()
  })

  it('endet mit «Antwort erhalten», mit Meldung und «Rückgängig»', async () => {
    app = await renderApp({ items: [chore({ waiting: WAITING })] })
    await open('belege')
    await app.click('.panel [data-act="answered"]')
    expect(calls('modifyItem')).toEqual([
      [{ calendarId: 'work', id: 'belege', recurrenceId: null }, { waiting: null }, {}],
    ])
    expect(toast()).toBe('Antwort erhalten: Belege')
    expect(app.$('[data-note="waiting"]')).toBeNull()
    expect(app.$('.panel')).not.toBeNull()
    await app.click('.toast [data-act="undo"]')
    expect(calls('modifyItem')[1]?.[1]).toEqual({ waiting: WAITING })
    expect(note('waiting')).toBe('Wartet auf Erika Muster seit Mo. 11. Januar.')
  })

  it('endet für die ganze Serie, ohne Frage', async () => {
    app = await renderApp({
      items: [chore({ waiting: WAITING, repeat: 'weekly', isSeries: true, recurrenceId: 'r1' })],
    })
    await open('belege')
    await app.click('.panel [data-act="answered"]')
    expect(app.$('.dlg')).toBeNull()
    expect(calls('modifyItem')[0]?.slice(1)).toEqual([{ waiting: null }, { scope: 'all' }])
  })

  it('endet mit dem Abhaken im Feld mit', async () => {
    app = await renderApp({ items: [chore({ waiting: WAITING })] })
    await open('belege')
    await app.click('.panel [data-act="done"]')
    expect(calls('modifyItem')[0]?.[1]).toEqual({ isCompleted: true, waiting: null })
  })
})
