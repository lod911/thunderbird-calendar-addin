// K4.4: der Bereich Heute (V41, V78, V140). «Heute» ist Dienstag, 12. Januar 2027, 09:40.
import { afterEach, describe, expect, it } from 'vitest'
import { contrast } from '../../../tests/support/contrast'
import { calendar, item } from '../../../tests/support/items'
import { type AppOptions, at, type RenderedApp, renderApp } from '../../../tests/support/render-app'
import type { Item } from '../../core/calendar/types'

let app: RenderedApp
afterEach(() => app?.unmount())

const task = (id: string, title: string, fields: Partial<Item> = {}) =>
  item({ id, type: 'task', title, startMs: at(12, 14), endMs: at(12, 14, 30), ...fields })
const event = (id: string, title: string, fields: Partial<Item> = {}) =>
  item({ id, title, startMs: at(12, 10), endMs: at(12, 11), ...fields })
const MAIL = {
  messageId: 'rechnung-14@example.com',
  excerpt: {
    from: 'Garage Huber <info@garage-huber.example>',
    sentMs: at(8, 10, 5),
    subject: 'Rechnung Service',
    text: 'Guten Tag\n\nIm Anhang die Rechnung.',
    attachments: ['Rechnung-2027-014.pdf'],
  },
}
const GARAGE = () =>
  task('garage', 'Rechnung Garage bezahlen', {
    startMs: at(8, 10),
    endMs: at(8, 10, 30),
    descriptionText: 'Betrag prüfen',
    mail: MAIL,
  })
const DAY = (): Item[] => [
  GARAGE(),
  task('belege', 'Belege einreichen'),
  task('anruf', 'Anruf Keller', { startMs: at(12, 9), endMs: at(12, 9, 30) }),
  event('sitzung', 'Sitzung'),
  event('messe', 'Messe', { startMs: at(12), endMs: at(13), isAllDay: true }),
  task('protokoll', 'Protokoll', { isCompleted: true, completedMs: at(12, 8) }),
  task('alt', 'Altlast', {
    startMs: at(4, 9),
    endMs: at(4, 9, 30),
    isCompleted: true,
    completedMs: at(12, 9),
  }),
  event('morgen', 'Morgen', { startMs: at(13, 10), endMs: at(13, 11) }),
  task('ungeplant', 'Ungeplant', { startMs: null, endMs: null }),
]
const today = (items: Item[] = DAY(), options: AppOptions = {}) =>
  renderApp({ items, ...options, settings: { startArea: 'today', ...options.settings } })
const headings = () => app.$$('.hl h3').map((heading) => heading.textContent)
const rows = () =>
  app.$$('.hrow').map((row) => ({
    title: row.querySelector('.ttl')?.textContent,
    time: row.querySelector('.tm')?.textContent,
    calendar: row.querySelector('.calname')?.textContent?.trim(),
  }))
const rowTitles = () => rows().map((row) => row.title)
const pick = (id: string) => app.click(`.hrow[data-id="${id}"] [data-act="select"]`)
const detailButtons = () => app.$$('.hd > .acts button').map((button) => button.textContent?.trim())
const stored = (id: string) => app.source.items.find((entry) => entry.id === id)

describe('Bereich Heute: die Liste (V41, V140)', () => {
  it('trägt den Titel «Heute · Di. 12. Januar 2027»', async () => {
    app = await today()

    expect(app.text('.tb .ttl .long')).toBe('Heute · Di. 12. Januar 2027')
    expect(app.$('.tb .ttl')?.dataset.short).toMatch(/^Heute · /)
    expect(app.text('.tb .seg [aria-pressed="true"]')).toBe('Heute')
  })

  it('zeigt die vier Gruppen mit ihrer Zahl; «Überfällig» ist rot', async () => {
    app = await today()

    expect(headings()).toEqual([
      'Überfällig · 1',
      'Aufgaben heute · 2',
      'Termine heute · 2',
      'Heute erledigt · 2',
    ])
    expect(app.$('.hl h3')?.classList.contains('late')).toBe(true)
  })

  it('zeigt je Zeile Titel, Zeit und Kalender; Ungeplantes und Morgiges fehlen', async () => {
    app = await today()

    expect(rows()).toEqual([
      { title: 'Rechnung Garage bezahlen', time: 'Fr. 8. Januar, 10:00', calendar: 'Arbeit' },
      { title: 'Anruf Keller', time: '09:00 · überfällig', calendar: 'Arbeit' },
      { title: 'Belege einreichen', time: '14:00', calendar: 'Arbeit' },
      { title: 'Messe', time: 'ganztägig', calendar: 'Arbeit' },
      { title: 'Sitzung', time: '10:00–11:00', calendar: 'Arbeit' },
      { title: 'Altlast', time: 'Mo. 4. Januar, 09:00', calendar: 'Arbeit' },
      { title: 'Protokoll', time: '14:00', calendar: 'Arbeit' },
    ])
    expect(app.$$('.hrow .tm.late').map((time) => time.textContent)).toEqual([
      'Fr. 8. Januar, 10:00',
      '09:00 · überfällig',
    ])
    expect(app.$$('.hrow.done .ttl').map((title) => title.textContent)).toEqual([
      'Altlast',
      'Protokoll',
    ])
  })

  it('sagt an einem leeren Tag «Für heute ist nichts geplant.»', async () => {
    app = await today([event('morgen', 'Morgen', { startMs: at(13, 10), endMs: at(13, 11) })])

    expect(app.text('.hl .emp')).toBe('Für heute ist nichts geplant.')
    expect(headings()).toEqual([])
    expect(app.text('.hd .emp')).toBe(
      'Wähle links einen Eintrag. Rechts erscheinen Notiz, Original-Mail und die Knöpfe zum Erledigen oder Verschieben.',
    )
  })

  it('zeigt die Seitenleiste ohne Aufgabenliste', async () => {
    app = await today()

    expect(app.$('.side [data-section="calendars"]')).not.toBeNull()
    expect(app.$('.side .mini')).not.toBeNull()
    expect(app.$('.tasks [data-section="unscheduled"]')).toBeNull()
    expect(app.$('.tasks [data-section="overdue"]')).toBeNull()
  })

  it('zählt nur Kalender mit Haken (V95)', async () => {
    app = await today([...DAY(), event('privat', 'Zahnarzt', { calendarId: 'private' })], {
      calendars: [calendar(), calendar({ id: 'private', name: 'Privat', color: '#1a7f37' })],
    })
    expect(rowTitles()).toContain('Zahnarzt')

    await app.click('.side [data-calendar="private"] input')

    expect(rowTitles()).not.toContain('Zahnarzt')
    expect(headings()).toContain('Termine heute · 2')
  })

  it('liest den heutigen Tag und die heute erledigten Aufgaben für sich', async () => {
    app = await today()

    expect(app.source.callsOf('getDoneTasks')).toEqual([[at(12)]])
    // Der Vorrat liest wochenweise; die Woche von heute ist dabei, auch ohne den Bereich Planen
    expect(
      app.source
        .callsOf('getItems')
        .some(([start, end]) => (start as number) <= at(12) && (end as number) >= at(13)),
    ).toBe(true)
  })

  it('hakt über das Kästchen der Zeile ab, ohne den Eintrag zu wählen', async () => {
    app = await today()

    await app.click('.hrow[data-id="belege"] [data-act="toggle"]')

    expect(stored('belege')?.isCompleted).toBe(true)
    expect(headings()).toEqual([
      'Überfällig · 1',
      'Aufgaben heute · 1',
      'Termine heute · 2',
      'Heute erledigt · 3',
    ])
    expect(rowTitles().slice(-3)[0]).toBe('Belege einreichen')
    expect(app.$('.hrow[aria-current="true"]')).toBeNull()
  })
})

describe('Bereich Heute: der gewählte Eintrag (V41)', () => {
  it('zeigt die überfällige Zeit auch auf der gewählten Zeile lesbar (V200)', async () => {
    app = await today()

    await pick('garage')

    const row = app.$('.hrow[data-id="garage"]') as HTMLElement
    const time = row.querySelector('.tm.late') as HTMLElement
    expect(
      contrast(getComputedStyle(time).color, getComputedStyle(row).backgroundColor),
    ).toBeGreaterThanOrEqual(4.5)
  })

  it('zeigt Art und Kalender, Titel, Zeit mit « · überfällig» und die Knöpfe', async () => {
    app = await today()

    await pick('garage')

    expect(app.$('.hrow[data-id="garage"]')?.getAttribute('aria-current')).toBe('true')
    expect(app.text('.hd .kind')).toBe('Aufgabe · Arbeit')
    expect(app.text('.hd h2')).toBe('Rechnung Garage bezahlen')
    expect(app.text('.hd .when')).toBe('Fr. 8. Januar, 10:00 · überfällig')
    expect(app.$('.hd .when')?.classList.contains('late')).toBe(true)
    expect(detailButtons()).toEqual([
      'Erledigt',
      'Nächster Tag, 08:00',
      'In 3 Tagen, 08:00',
      'Nächste Woche, 08:00',
      'Bearbeiten',
    ])
    expect(app.$('.hd .emp')).toBeNull()
  })

  it('zeigt darunter «Notiz» und «Original-Mail»', async () => {
    app = await today()

    await pick('garage')

    expect(app.$$('.hd h3').map((heading) => heading.textContent)).toEqual([
      'Notiz',
      'Original-Mail',
    ])
    expect(app.text('.hd [data-part="note"]')).toBe('Betrag prüfen')
    expect(app.text('.hd [data-part="mail"] b')).toBe('Rechnung Service')
    expect(app.text('.hd [data-part="mail"] .from')).toBe('Garage Huber · Fr. 8. Januar 2027')
    expect(app.$('.hd [data-part="mail"] .mailbody')?.textContent).toBe(
      'Guten Tag\n\nIm Anhang die Rechnung.',
    )
    expect(app.text('.hd [data-part="mail"] [data-note="attachments"]')).toBe(
      'Rechnung-2027-014.pdf',
    )
    expect(
      app.$$('.hd [data-part="mail"] .acts button').map((button) => button.textContent?.trim()),
    ).toEqual(['Antworten', 'Weiterleiten', 'Mail öffnen', 'Mail im Ordner anzeigen'])
  })

  it('antwortet, leitet weiter und öffnet die Mail über ihre Kennung', async () => {
    app = await today()
    await pick('garage')

    await app.click('.hd [data-act="mail-reply"]')
    await app.click('.hd [data-act="mail-forward"]')
    await app.click('.hd [data-act="mail-open"]')

    expect(app.mail.replied).toEqual(['rechnung-14@example.com'])
    expect(app.mail.forwarded).toEqual(['rechnung-14@example.com'])
    expect(app.mail.opened).toEqual(['rechnung-14@example.com'])
    expect(app.$('.hd [data-note="mail-gone"]')).toBeNull()
  })

  it('zeigt die Mail in ihrem Ordner, statt sie zu öffnen', async () => {
    app = await today()
    await pick('garage')

    await app.click('.hd [data-act="mail-show"]')

    expect(app.mail.shown).toEqual(['rechnung-14@example.com'])
    expect(app.mail.opened).toEqual([])
  })

  it('zeigt die Notiz formatiert, aber ohne aktive Inhalte (V143)', async () => {
    const rich = {
      ...GARAGE(),
      descriptionText: 'Betrag prüfen\n- Konto',
      descriptionHtml:
        '<p>Betrag <strong>prüfen</strong></p><ul><li>Konto</li></ul>' +
        '<script>window.gefahr = 1</script><img src="https://example.com/a.png" alt="Bild">',
    }
    app = await today([rich])

    await pick('garage')

    const note = app.$('.hd [data-part="note"]')
    expect(note?.querySelector('strong')?.textContent).toBe('prüfen')
    expect(note?.querySelectorAll('ul li')).toHaveLength(1)
    expect(note?.querySelector('script, img')).toBeNull()
    expect(note?.getAttribute('contenteditable')).toBeNull()
  })

  it('öffnet einen Link der Notiz im Browser; der Tab bleibt, wo er ist', async () => {
    const linked = {
      ...GARAGE(),
      descriptionHtml: '<p><a href="https://example.com/rechnung">Rechnung</a></p>',
    }
    app = await today([linked])
    await pick('garage')

    await app.click('.hd [data-part="note"] a')

    expect(app.about.opened).toEqual(['https://example.com/rechnung'])
    expect(app.text('.hd h2')).toBe('Rechnung Garage bezahlen')
  })

  it('zeigt eine Notiz ohne formatierte Fassung Zeile für Zeile', async () => {
    app = await today([{ ...GARAGE(), descriptionText: 'Eins\nZwei', descriptionHtml: '' }])

    await pick('garage')

    expect(
      [...(app.$('.hd [data-part="note"]')?.children ?? [])].map((line) => line.textContent),
    ).toEqual(['Eins', 'Zwei'])
  })

  it('nennt den Grund, wenn sich das Fenster zum Verfassen nicht öffnen lässt (V142)', async () => {
    app = await today()
    app.mail.outcome = { status: 'failed', reason: 'Fenster gesperrt' }
    await pick('garage')

    await app.click('.hd [data-act="mail-reply"]')
    expect(app.text('.hd [data-note="mail-problem"]')).toBe(
      'Antworten liess sich nicht öffnen. (Fenster gesperrt)',
    )

    await app.click('.hd [data-act="mail-forward"]')
    expect(app.text('.hd [data-note="mail-problem"]')).toBe(
      'Weiterleiten liess sich nicht öffnen. (Fenster gesperrt)',
    )

    await app.click('.hd [data-act="mail-open"]')
    expect(app.text('.hd [data-note="mail-problem"]')).toBe(
      'Die Mail liess sich nicht öffnen. (Fenster gesperrt)',
    )
    expect(app.$('.hd [data-note="mail-gone"]')).toBeNull()
  })

  it('sagt, wenn zum Antworten ein Mailkonto mit Absenderadresse fehlt (V142)', async () => {
    app = await today()
    app.mail.outcome = { status: 'noSender' }
    await pick('garage')

    await app.click('.hd [data-act="mail-reply"]')

    expect(app.text('.hd [data-note="mail-problem"]')).toBe(
      'Zum Antworten braucht es ein Mailkonto mit Absenderadresse.',
    )
  })

  it('nimmt den Satz wieder weg, sobald es geht', async () => {
    app = await today()
    app.mail.outcome = { status: 'noSender' }
    await pick('garage')
    await app.click('.hd [data-act="mail-reply"]')

    app.mail.outcome = null
    await app.click('.hd [data-act="mail-open"]')

    expect(app.$('.hd [data-note="mail-problem"]')).toBeNull()
  })

  it('sagt «Mail nicht mehr vorhanden», wenn sie nirgends mehr liegt', async () => {
    app = await today()
    app.mail.isGone = true
    await pick('garage')

    await app.click('.hd [data-act="mail-reply"]')

    expect(app.text('.hd [data-note="mail-gone"]')).toBe('Mail nicht mehr vorhanden')
  })

  it('zeigt ohne Notiz und ohne Mail keine leeren Abschnitte', async () => {
    app = await today()

    await pick('belege')

    expect(app.$$('.hd h3')).toEqual([])
    expect(app.text('.hd .when')).toBe('Di. 12. Januar, 14:00')
    expect(app.$('.hd .when')?.classList.contains('late')).toBe(false)
  })

  it('zeigt einen Termin ohne «Erledigt»', async () => {
    app = await today()

    await pick('sitzung')

    expect(app.text('.hd .kind')).toBe('Termin · Arbeit')
    expect(app.text('.hd .when')).toBe('Di. 12. Januar, 10:00–11:00')
    expect(detailButtons()).toEqual([
      'Nächster Tag, 08:00',
      'In 3 Tagen, 08:00',
      'Nächste Woche, 08:00',
      'Bearbeiten',
    ])
  })

  it('«Erledigt» schiebt die Aufgabe nach «Heute erledigt»; sie bleibt gewählt', async () => {
    app = await today()
    await pick('garage')

    await app.click('.hd [data-act="done"]')

    expect(stored('garage')?.isCompleted).toBe(true)
    expect(headings()).toEqual(['Aufgaben heute · 2', 'Termine heute · 2', 'Heute erledigt · 3'])
    expect(app.$('.hrow[aria-current="true"] .ttl')?.textContent).toBe('Rechnung Garage bezahlen')
    expect(app.$('.hd h2')?.classList.contains('done')).toBe(true)
    expect(app.text('.hd .when')).toBe('Fr. 8. Januar, 10:00')
    expect(detailButtons()[0]).toBe('Wieder offen')
    expect(app.text('.toast .msg')).toBe('Erledigt: Rechnung Garage bezahlen')
  })

  it('«Wieder offen» holt sie zurück', async () => {
    app = await today()
    await pick('protokoll')
    expect(detailButtons()[0]).toBe('Wieder offen')

    await app.click('.hd [data-act="done"]')

    expect(stored('protokoll')?.isCompleted).toBe(false)
    expect(headings()).toContain('Aufgaben heute · 3')
    expect(detailButtons()[0]).toBe('Erledigt')
  })

  it('«Nächster Tag, 08:00» verlegt den Eintrag; er verlässt den Bereich Heute (V126)', async () => {
    app = await today()
    await pick('garage')

    await app.click('.hd [data-act="shift-next"]')

    expect(stored('garage')).toMatchObject({ startMs: at(13, 8), endMs: at(13, 8, 30) })
    expect(rowTitles()).not.toContain('Rechnung Garage bezahlen')
    expect(app.text('.hd .emp')).toContain('Wähle links einen Eintrag.')
    expect(app.text('.toast .msg')).toContain('Mi. 13. Januar')
  })

  it('«Bearbeiten» öffnet das seitliche Feld mit dem Eintrag', async () => {
    app = await today()
    await pick('sitzung')

    await app.click('.hd [data-act="edit"]')

    expect(app.$<HTMLInputElement>('.panel [data-f="title"]')?.value).toBe('Sitzung')
  })

  it('bietet in einem Kalender nur zum Lesen allein «Anzeigen»', async () => {
    app = await today(
      [event('feiertag', 'Berchtoldstag', { calendarId: 'holidays', isReadOnly: true })],
      {
        calendars: [calendar(), calendar({ id: 'holidays', name: 'Feiertage', isReadOnly: true })],
      },
    )

    await pick('feiertag')

    expect(detailButtons()).toEqual(['Anzeigen'])
  })

  it('wählt den Eintrag, den die Erinnerung mit «Öffnen» zeigt (V139)', async () => {
    app = await renderApp({ items: DAY() })
    expect(app.text('.tb .seg [aria-pressed="true"]')).toBe('Planen')

    await app.show(GARAGE(), 'today')

    expect(app.text('.tb .seg [aria-pressed="true"]')).toBe('Heute')
    expect(app.text('.hd h2')).toBe('Rechnung Garage bezahlen')
  })

  it('führt mit einem Klick auf einen Tag der Monatsleiste in den Bereich Planen', async () => {
    app = await today()

    await app.click('.side .mini .md:not(.o)[data-date="2027-01-20"]')

    expect(app.text('.tb .seg [aria-pressed="true"]')).toBe('Planen')
    expect(app.text('.tb .ttl .long')).toContain('18. – 24. Januar 2027')
  })
})
