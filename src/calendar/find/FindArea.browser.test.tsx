import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { moveTo, type Point, press, release } from '../../../tests/support/pointer'
import { type AppOptions, at, type RenderedApp, renderApp } from '../../../tests/support/render-app'
import type { Item } from '../../core/calendar/types'

let app: RenderedApp
afterEach(() => app?.unmount())

const HOUR_PX = 44
const FROM_MINUTE = 8 * 60
const TUESDAY = '2027-01-12'

const meeting = () =>
  item({ id: 'sitzung', title: 'Sitzung', startMs: at(12, 9), endMs: at(12, 10) })
const find = (items: Item[] = [], options: AppOptions = {}) =>
  renderApp({ items, ...options, settings: { startArea: 'findTime', ...options.settings } })

const element = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const found = app.$<T>(selector)
  if (!found) throw new Error(`Nicht gefunden: ${selector}`)
  return found
}
const texts = (selector: string) => app.$$(selector).map((el) => el.textContent)
const column = (date: string) => element(`.zg .fc[data-date="${date}"]`)
/** Punkt in der Spalte des Tages, `minute` Minuten nach Mitternacht */
function inDay(date: string, minute: number, fromMinute = FROM_MINUTE): Point {
  const rect = column(date).getBoundingClientRect()
  return { x: rect.left + rect.width / 2, y: rect.top + ((minute - fromMinute) / 60) * HOUR_PX }
}
async function hover(date: string, minute: number): Promise<void> {
  moveTo(inDay(date, minute))
  await app.settled()
}
async function clickAt(date: string, minute: number): Promise<void> {
  const point = inDay(date, minute)
  const rect = column(date).getBoundingClientRect()
  press(column(date), { x: point.x - rect.left, y: point.y - rect.top })
  release(point)
  await app.settled()
}
async function drag(date: string, fromMinute: number, toMinute: number): Promise<void> {
  const [from, to] = [inDay(date, fromMinute), inDay(date, toMinute)]
  const rect = column(date).getBoundingClientRect()
  press(column(date), { x: from.x - rect.left, y: from.y - rect.top })
  moveTo({ x: from.x, y: (from.y + to.y) / 2 })
  moveTo(to)
  release(to)
  await app.settled()
}
const proposals = () => texts('.zs ol li .what')

describe('Bereich Zeit finden: Kopfzeile (V44)', () => {
  it('zeigt die Woche mit Kalenderwoche und blättert wochenweise', async () => {
    app = await find()

    expect(app.text('.tb .seg [aria-pressed="true"]')).toBe('Zeit finden')
    expect(app.text('.tb .ttl')).toBe('11.–17. Januar · KW 2')

    await app.click('.tb [aria-label="Nächste Woche"]')
    expect(app.text('.tb .ttl')).toBe('18.–24. Januar · KW 3')

    await app.click('.tb [aria-label="Vorige Woche"]')
    await app.click('.tb [aria-label="Vorige Woche"]')
    expect(app.text('.tb .ttl')).toBe('4.–10. Januar · KW 1')
  })

  it('bietet die Dauer von 5 Minuten bis 2 Stunden, gewählt ist die Standard-Dauer (E6)', async () => {
    app = await find([], { settings: { findTimeDuration: 30 } })

    expect(app.text('.tb .durlab')).toBe('Dauer')
    expect(texts('.tb select[data-act="duration"] option')).toEqual([
      '5 Min',
      '15 Min',
      '30 Min',
      '45 Min',
      '1 h',
      '1 h 30',
      '2 h',
    ])
    expect(element('.tb select[data-act="duration"]').getAttribute('aria-label')).toBe(
      'Dauer des Termins',
    )
    expect((element('.tb select[data-act="duration"]') as HTMLSelectElement).value).toBe('30')
  })
})

describe('Bereich Zeit finden: Raster (V44)', () => {
  it('zeigt sieben Tage und nur den Tag gemäss Einstellung', async () => {
    app = await find()

    expect(app.$$('.zg .fc').map((el) => el.dataset.date)).toEqual([
      '2027-01-11',
      '2027-01-12',
      '2027-01-13',
      '2027-01-14',
      '2027-01-15',
      '2027-01-16',
      '2027-01-17',
    ])
    expect(column(TUESDAY).getBoundingClientRect().height).toBe(9 * HOUR_PX)
    // Auch die erste Stunde ist beschriftet und ganz zu lesen (V160)
    const first = app.$$('.zg .tgh span')[0]
    const edge = app.$('.zg .tgs')?.getBoundingClientRect().top ?? 0
    expect(first?.getBoundingClientRect().top).toBeGreaterThanOrEqual(edge)
    expect(texts('.zg .tgh span')).toEqual([
      '08:00',
      '09:00',
      '10:00',
      '11:00',
      '12:00',
      '13:00',
      '14:00',
      '15:00',
      '16:00',
    ])
  })

  it('richtet sich nach «Zeit finden: Tag von … bis …»', async () => {
    app = await find([], { settings: { findTimeFrom: 7 * 60, findTimeTo: 19 * 60 } })

    expect(column(TUESDAY).getBoundingClientRect().height).toBe(12 * HOUR_PX)
    expect(texts(`.zg .fc[data-date="${TUESDAY}"] .gap`)).toEqual(['frei 07:00–19:00'])
    expect(element(`.zg .dh[data-date="${TUESDAY}"]`).title).toBe(
      'Ganzen Tag vorschlagen (07:00–19:00)',
    )
  })

  it('zeigt freie Zeit grün und besetzte Zeit grau mit Titel', async () => {
    app = await find([meeting()])

    expect(texts(`.zg .fc[data-date="${TUESDAY}"] .gap`)).toEqual([
      'frei 08:00–09:00',
      'frei 10:00–17:00',
    ])
    expect(texts(`.zg .fc[data-date="${TUESDAY}"] .busy`)).toEqual(['Sitzung'])
    const busy = element(`.zg .fc[data-date="${TUESDAY}"] .busy`)
    expect(busy.title).toBe('Sitzung')
    expect(busy.style.top).toBe(`${HOUR_PX}px`)
  })

  it('zeigt keine Lücke, die kürzer ist als die gewählte Dauer', async () => {
    const second = item({ id: 'b', title: 'Telefon', startMs: at(12, 10, 30), endMs: at(12, 12) })
    app = await find([meeting(), second])

    expect(texts(`.zg .fc[data-date="${TUESDAY}"] .gap`)).toEqual([
      'frei 08:00–09:00',
      'frei 12:00–17:00',
    ])

    const select = element('.tb select[data-act="duration"]') as HTMLSelectElement
    select.value = '30'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await app.settled()

    expect(texts(`.zg .fc[data-date="${TUESDAY}"] .gap`)).toEqual([
      'frei 08:00–09:00',
      'frei 10:00–10:30',
      'frei 12:00–17:00',
    ])

    // Die Fläche selbst wird nicht beschnitten (Thunderbird malt sie sonst unter einem Vorschlag
    // an ihrem oberen Rand nicht); nur die Beschriftung bleibt in einer kurzen Lücke
    const short = app.$$(`.zg .fc[data-date="${TUESDAY}"] .gap`)[1] as HTMLElement
    expect(getComputedStyle(short).overflow).toBe('visible')
    expect(getComputedStyle(short).clipPath).toBe('none')
    const label = short.querySelector('.gl') as HTMLElement
    expect(getComputedStyle(label).overflow).toBe('hidden')
    expect(label.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      short.getBoundingClientRect().bottom,
    )
    expect(texts(`.zg .fc[data-date="${TUESDAY}"] .gap .gl`)).toEqual([
      'frei 08:00–09:00',
      'frei 10:00–10:30',
      'frei 12:00–17:00',
    ])
  })

  it('dämpft das Wochenende und zeigt dort keine freie Zeit', async () => {
    app = await find()

    expect(app.$$('.zg .fc.we').map((el) => el.dataset.date)).toEqual(['2027-01-16', '2027-01-17'])
    expect(app.$$('.zg .fc.we .gap')).toHaveLength(0)
  })

  it('zählt nur Kalender mit Haken (SE 14)', async () => {
    const calendars = [calendar({ id: 'arbeit', name: 'Arbeit' }), calendar({ id: 'privat' })]
    const hidden = item({ ...meeting(), calendarId: 'privat' })
    app = await find([hidden], { calendars, settings: { hiddenCalendarIds: ['privat'] } })

    expect(app.$$('.zg .busy')).toHaveLength(0)
    expect(texts(`.zg .fc[data-date="${TUESDAY}"] .gap`)).toEqual(['frei 08:00–17:00'])
  })

  it('nennt Ganztägiges beim Wochentag; es belegt keine Zeit', async () => {
    const fair = item({
      id: 'messe',
      title: 'Messe',
      startMs: at(12),
      endMs: at(13),
      isAllDay: true,
    })
    app = await find([fair])

    expect(app.text(`.zg .dh[data-date="${TUESDAY}"] .ad`)).toBe('ganztägig: Messe')
    expect(app.$$(`.zg .dh[data-date="2027-01-13"] .ad`)).toHaveLength(0)
    expect(texts(`.zg .fc[data-date="${TUESDAY}"] .gap`)).toEqual(['frei 08:00–17:00'])
  })
})

describe('Bereich Zeit finden: Rahmen und Vorschläge (E13 bis E15)', () => {
  it('führt einen Rahmen in der gewählten Dauer mit der Maus', async () => {
    app = await find()

    await hover(TUESDAY, 10 * 60 + 44)

    expect(texts('.zg .pv')).toEqual(['10:30–11:30'])
    expect(element('.zg .pv').closest('.fc')?.getAttribute('data-date')).toBe(TUESDAY)
    expect(element('.zg .pv').style.top).toBe(`${2.5 * HOUR_PX}px`)
  })

  it('färbt den Rahmen rot, wo schon ein Termin steht, und nennt ihn', async () => {
    app = await find([meeting()])

    await hover(TUESDAY, 9 * 60 + 10)

    expect(texts('.zg .pv.bad')).toEqual(['09:00–10:00 · besetzt: Sitzung'])
  })

  it('setzt mit einem Klick die gewählte Dauer', async () => {
    app = await find()
    expect(app.text('.zs .dayp')).toBe(
      'Noch keine Zeit gewählt. Du kannst beliebig viele vorschlagen, auch über mehrere Wochen.',
    )

    await clickAt(TUESDAY, 10 * 60 + 44)

    expect(texts('.zg .slot .tm')).toEqual(['10:30–11:30'])
    expect(proposals()).toEqual(['Di. 12. Januar, 10:30–11:30'])
    expect(app.$$('.zs .dayp')).toHaveLength(0)
  })

  it('schreibt die Zeit im Vorschlag in der Schrift auf der Akzentfarbe, nicht gedämpft', async () => {
    app = await find()

    await clickAt(TUESDAY, 10 * 60)

    const colour = (selector: string) => getComputedStyle(element(selector)).color
    expect(colour('.zg .slot .tm')).toBe(colour('.zg .slot'))
  })

  it('zeichnet mit Ziehen eine eigene Zeitspanne', async () => {
    app = await find()

    await drag(TUESDAY, 13 * 60 + 5, 14 * 60 + 40)

    expect(proposals()).toEqual(['Di. 12. Januar, 13:00–14:45'])
  })

  it('zeigt beim Ziehen den Rahmen der gezogenen Zeitspanne', async () => {
    app = await find()
    const [from, to] = [inDay(TUESDAY, 13 * 60 + 5), inDay(TUESDAY, 14 * 60 + 40)]
    const rect = column(TUESDAY).getBoundingClientRect()

    press(column(TUESDAY), { x: from.x - rect.left, y: from.y - rect.top })
    moveTo(to)
    await app.settled()

    expect(texts('.zg .pv')).toEqual(['13:00–14:45'])
    release(to)
    await app.settled()
    expect(app.$$('.zg .pv')).toHaveLength(0)
  })

  it('schlägt mit einem Klick auf den Wochentag den ganzen Tag vor', async () => {
    app = await find()
    expect(element(`.zg .dh[data-date="${TUESDAY}"]`).title).toBe(
      'Ganzen Tag vorschlagen (08:00–17:00)',
    )

    await app.click(`.zg .dh[data-date="${TUESDAY}"]`)

    expect(proposals()).toEqual(['Di. 12. Januar, 08:00–17:00'])
  })

  it('lässt besetzte Zeit wählen und zeigt die Überschneidung rot (E14)', async () => {
    app = await find([meeting()])

    await clickAt(TUESDAY, 9 * 60 + 40)

    expect(proposals()).toEqual(['Di. 12. Januar, 09:30–10:30'])
    expect(app.$$('.zg .slot.bad')).toHaveLength(1)
    expect(texts('.zs ol li .bad')).toEqual(['überschneidet sich mit Sitzung'])
    expect(app.$('.zs ol li .ok')).toBeNull()
  })

  it('nimmt keinen zweiten Vorschlag am selben Ort auf', async () => {
    app = await find()
    await clickAt(TUESDAY, 10 * 60 + 40)

    await app.click(`.zg .dh[data-date="${TUESDAY}"]`)

    expect(proposals()).toEqual(['Di. 12. Januar, 10:30–11:30'])
    expect(app.text('.toast .msg')).toBe('Dort steht schon ein Vorschlag.')
  })

  it('entfernt einen Vorschlag mit dem Kreuz, in der Liste und im Raster', async () => {
    app = await find()
    await clickAt(TUESDAY, 10 * 60 + 40)
    await clickAt('2027-01-13', 14 * 60 + 10)
    expect(proposals()).toEqual(['Di. 12. Januar, 10:30–11:30', 'Mi. 13. Januar, 14:00–15:00'])

    await app.click('.zs ol li:first-child [aria-label="Entfernen"]')
    expect(proposals()).toEqual(['Mi. 13. Januar, 14:00–15:00'])

    await app.click('.zg .slot [aria-label="Vorschlag entfernen"]')
    expect(proposals()).toEqual([])
    expect(app.$$('.zg .slot')).toHaveLength(0)
  })

  it('sammelt Vorschläge über mehrere Wochen', async () => {
    app = await find()
    await clickAt(TUESDAY, 10 * 60 + 40)

    await app.click('.tb [aria-label="Nächste Woche"]')
    expect(app.$$('.zg .slot')).toHaveLength(0)
    await clickAt('2027-01-18', 8 * 60 + 5)

    expect(proposals()).toEqual(['Di. 12. Januar, 10:30–11:30', 'Mo. 18. Januar, 08:00–09:00'])
  })

  it('behält Woche, Dauer und Vorschläge beim Wechsel in einen anderen Bereich', async () => {
    app = await find()
    await app.click('.tb [aria-label="Nächste Woche"]')
    await clickAt('2027-01-18', 8 * 60 + 5)

    await app.click('.tb .seg [data-area="plan"]')
    await app.click('.tb .seg [data-area="findTime"]')

    expect(app.text('.tb .ttl')).toBe('18.–24. Januar · KW 3')
    expect(proposals()).toEqual(['Mo. 18. Januar, 08:00–09:00'])
  })

  it('erklärt rechts, wie es geht', async () => {
    app = await find()

    expect(app.text('.zs h2')).toBe('Vorgeschlagene Zeiten')
    expect(app.text('.zs .how')).toBe(
      'Ein Klick setzt die gewählte Dauer, Ziehen zeichnet eine eigene Zeitspanne. Ein Klick auf den Wochentag schlägt den ganzen Tag vor (08:00–17:00). Grün ist frei, ein roter Rahmen heisst: dort steht schon ein Termin.',
    )
  })

  it('führt mit einem Klick auf einen Tag der Monatsleiste in dessen Woche', async () => {
    app = await find()

    await app.click('.side .mini .md:not(.o)[data-date="2027-01-20"]')

    expect(app.text('.tb .seg [aria-pressed="true"]')).toBe('Zeit finden')
    expect(app.text('.tb .ttl')).toBe('18.–24. Januar · KW 3')
  })
})

describe('Bereich Zeit finden: Vergangenes und Wochenende (V152)', () => {
  it('dämpft vergangene Tage und zeigt dort keine freie Zeit', async () => {
    app = await find()

    expect(app.$$('.zg .fc.past').map((el) => el.dataset.date)).toEqual(['2027-01-11'])
    expect(app.$$('.zg .fc.past .gap')).toHaveLength(0)
  })

  it('lässt Vergangenes nicht wählen: kein Rahmen, kein Vorschlag, kein ganzer Tag', async () => {
    app = await find()

    await hover('2027-01-11', 10 * 60)
    expect(app.$$('.zg .pv')).toHaveLength(0)

    await clickAt('2027-01-11', 10 * 60)
    await clickAt(TUESDAY, 8 * 60 + 10)
    expect(proposals()).toEqual([])

    expect((element('.zg .dh[data-date="2027-01-11"]') as HTMLButtonElement).disabled).toBe(true)
    expect(app.$$('.toast')).toHaveLength(0)
  })

  it('lässt die laufende Stunde und den ganzen heutigen Tag wählen', async () => {
    app = await find()

    await clickAt(TUESDAY, 9 * 60 + 10)
    expect(proposals()).toEqual(['Di. 12. Januar, 09:00–10:00'])

    await app.click('.zs ol li [aria-label="Entfernen"]')
    await app.click(`.zg .dh[data-date="${TUESDAY}"]`)
    expect(proposals()).toEqual(['Di. 12. Januar, 08:00–17:00'])
  })

  it('lässt am Wochenende wählen, obwohl dort nichts grün ist', async () => {
    app = await find()

    await clickAt('2027-01-16', 10 * 60 + 10)

    expect(proposals()).toEqual(['Sa. 16. Januar, 10:00–11:00'])
  })
})

describe('Bereich Zeit finden: ohne Maus (V153)', () => {
  it('eine freie Lücke ist ein Knopf: Er setzt den Vorschlag an ihren Anfang', async () => {
    app = await find([meeting()])
    const gaps = app.$$(`.zg .fc[data-date="${TUESDAY}"] button.gap`)
    expect(gaps.map((gap) => gap.getAttribute('aria-label'))).toEqual([
      'frei 08:00–09:00: Vorschlag an den Anfang setzen',
      'frei 10:00–17:00: Vorschlag an den Anfang setzen',
    ])

    gaps[1]?.focus()
    gaps[1]?.click()
    await app.settled()

    expect(proposals()).toEqual(['Di. 12. Januar, 10:00–11:00'])
  })

  it('der Wochentag und jedes Kreuz sind Knöpfe', async () => {
    app = await find()
    await clickAt(TUESDAY, 10 * 60 + 40)

    expect(element(`.zg .dh[data-date="${TUESDAY}"]`).tagName).toBe('BUTTON')
    expect(element('.zg .slot [aria-label="Vorschlag entfernen"]').tagName).toBe('BUTTON')
    expect(element('.zs ol li [aria-label="Entfernen"]').tagName).toBe('BUTTON')
  })
})

describe('Tabelle für die Mail (V45, V154 bis V156)', () => {
  const cells = () => texts('.zs .draft table th, .zs .draft table td')

  it('bietet nichts an, solange kein Vorschlag steht', async () => {
    app = await find()

    expect(app.$('.zs [data-act="insert"]')).toBeNull()
    expect(app.$('.zs .draft')).toBeNull()
  })

  it('zeigt schon vor dem Klick die Vorschau: nur Satz und Tabelle, nach Zeit sortiert', async () => {
    app = await find()
    await clickAt('2027-01-14', 13 * 60)
    await clickAt(TUESDAY, 10 * 60)

    expect(app.text('.zs [data-act="insert"]')).toBe('Als Tabelle in eine neue Mail einfügen')
    expect(app.text('.zs .draft .muted')).toBe('Neue Mail (Vorschau)')
    expect(texts('.zs .draft p')).toEqual(['Folgende Zeiten wären bei mir möglich:'])
    expect(cells()).toEqual([
      'Datum',
      'Zeit',
      'Di. 12. Januar 2027',
      '10:00–11:00 Uhr',
      'Do. 14. Januar 2027',
      '13:00–14:00 Uhr',
    ])
  })

  it('folgt dem Datumsformat der Einstellungen (V156)', async () => {
    app = await find([], { settings: { findTimeDateFormat: 'numeric' } })
    await clickAt(TUESDAY, 10 * 60)

    expect(cells().slice(2)).toEqual(['12.01.2027', '10:00–11:00 Uhr'])
  })

  it('öffnet eine neue Mail mit der Tabelle; die Liste bleibt stehen', async () => {
    app = await find()
    await clickAt(TUESDAY, 10 * 60)

    await app.click('.zs [data-act="insert"]')

    expect(app.mail.composed).toHaveLength(1)
    expect(app.mail.composed[0]?.text).toBe(
      'Folgende Zeiten wären bei mir möglich:\n\nDi. 12. Januar 2027, 10:00–11:00 Uhr',
    )
    expect(app.mail.composed[0]?.html).toContain('<td')
    expect(app.mail.tableReplies).toEqual([])
    expect(proposals()).toEqual(['Di. 12. Januar, 10:00–11:00'])
    expect(app.$('.zs [data-note="mail-problem"]')).toBeNull()
  })

  it('sagt, warum sich die neue Mail nicht öffnen liess (V142)', async () => {
    app = await find()
    await clickAt(TUESDAY, 10 * 60)
    app.mail.outcome = { status: 'noSender' }

    await app.click('.zs [data-act="insert"]')

    expect(app.text('.zs [data-note="mail-problem"]')).toBe(
      'Für eine neue Mail braucht es ein Mailkonto mit Absenderadresse.',
    )

    app.mail.outcome = { status: 'failed', reason: 'Fenster gesperrt' }
    await app.click('.zs [data-act="insert"]')

    expect(app.text('.zs [data-note="mail-problem"]')).toBe(
      'Die neue Mail liess sich nicht öffnen. (Fenster gesperrt)',
    )
  })
})

describe('«Andere Zeit vorschlagen» aus einer Einladung (V155)', () => {
  const invitation = {
    startMs: at(21, 13),
    durationMinutes: 90,
    reply: { messageId: 'einladung@example.com', sender: 'Rita Beispiel', subject: 'Workshop' },
  }
  const fromInvitation = async () => {
    app = await renderApp()
    await app.findFor(invitation)
  }

  it('öffnet «Zeit finden» in der Woche der Einladung mit ihrer Dauer und nennt den Bezug', async () => {
    await fromInvitation()

    expect(app.text('.tb .seg [aria-pressed="true"]')).toBe('Zeit finden')
    expect(app.text('.tb .ttl')).toBe('18.–24. Januar · KW 3')
    expect((element('.tb select[data-act="duration"]') as HTMLSelectElement).value).toBe('90')
    expect(app.text('.zs .bez .what')).toBe('Antwort an Rita Beispiel · Re: Workshop')
  })

  it('fügt die Tabelle in die Antwort an den Absender ein', async () => {
    await fromInvitation()
    await clickAt('2027-01-19', 10 * 60)

    expect(app.text('.zs [data-act="insert"]')).toBe('Als Tabelle in die Antwort einfügen')
    expect(app.text('.zs .draft .muted')).toBe('Antwort an Rita Beispiel · Re: Workshop (Vorschau)')

    await app.click('.zs [data-act="insert"]')

    expect(app.mail.composed).toEqual([])
    expect(app.mail.tableReplies.map((reply) => reply.messageId)).toEqual(['einladung@example.com'])
    expect(app.mail.tableReplies[0]?.table.text).toContain('Di. 19. Januar 2027, 10:00–11:30 Uhr')
  })

  it('sagt, wenn die Mail der Einladung nicht mehr vorhanden ist', async () => {
    await fromInvitation()
    await clickAt('2027-01-19', 10 * 60)
    app.mail.isGone = true

    await app.click('.zs [data-act="insert"]')

    expect(app.text('.zs [data-note="mail-gone"]')).toBe('Mail nicht mehr vorhanden')
  })

  it('löst den Bezug mit dem Kreuz; dann geht die Tabelle in eine neue Mail', async () => {
    await fromInvitation()
    await clickAt('2027-01-19', 10 * 60)

    await app.click('.zs .bez [aria-label="Bezug zur Einladung lösen"]')

    expect(app.$('.zs .bez')).toBeNull()
    expect(app.text('.zs [data-act="insert"]')).toBe('Als Tabelle in eine neue Mail einfügen')
    expect(app.text('.zs .draft .muted')).toBe('Neue Mail (Vorschau)')
  })

  it('behält die Vorschläge, die schon standen', async () => {
    app = await find()
    await clickAt(TUESDAY, 10 * 60)

    await app.findFor(invitation)

    expect(app.text('.tb .ttl')).toBe('18.–24. Januar · KW 3')
    await app.click('.tb [aria-label="Vorige Woche"]')
    expect(proposals()).toEqual(['Di. 12. Januar, 10:00–11:00'])
  })

  it('verdoppelt ein «Re:» im Betreff nicht', async () => {
    app = await renderApp()
    await app.findFor({ ...invitation, reply: { ...invitation.reply, subject: 'Re: Workshop' } })

    expect(app.text('.zs .bez .what')).toBe('Antwort an Rita Beispiel · Re: Workshop')
  })
})

describe('«Zeit finden» aus einer offenen Mail im Linus-Editor (K8.9)', () => {
  const wish = {
    startMs: at(12, 9),
    durationMinutes: null,
    reply: null,
    editor: { windowId: 12, subject: 'Offerte Umbau' },
  }
  const fromEditor = async () => {
    app = await renderApp()
    await app.findFor(wish)
  }

  it('öffnet «Zeit finden» in der laufenden Woche und nennt die offene Mail', async () => {
    await fromEditor()

    expect(app.text('.tb .seg [aria-pressed="true"]')).toBe('Zeit finden')
    expect(app.text('.tb .ttl')).toBe('11.–17. Januar · KW 2')
    expect(app.text('.zs .bez .what')).toBe('Für die offene Mail «Offerte Umbau» im Linus-Editor')
  })

  it('zeigt den Bezug in der Spalte, nicht schwebend über dem Text daneben', async () => {
    await fromEditor()

    const note = app.$('.zs .bez') as HTMLElement
    const side = (app.$('.zs') as HTMLElement).getBoundingClientRect()
    const box = note.getBoundingClientRect()
    expect(getComputedStyle(note).position).toBe('static')
    expect(box.left).toBeGreaterThanOrEqual(side.left)
    expect(box.right).toBeLessThanOrEqual(side.right)
  })

  it('fügt die Tabelle in die offene Mail ein, nicht in eine neue', async () => {
    await fromEditor()
    await clickAt(TUESDAY, 10 * 60)

    expect(app.text('.zs [data-act="insert"]')).toBe('Als Tabelle in die offene Mail einfügen')
    expect(app.text('.zs .draft .muted')).toBe('Offene Mail «Offerte Umbau» (Vorschau)')

    await app.click('.zs [data-act="insert"]')

    expect(app.mail.composed).toEqual([])
    expect(app.mail.tableInserts.map((insert) => insert.windowId)).toEqual([12])
    expect(app.mail.tableInserts[0]?.table.html).toContain('<table')
    expect(app.$('.zs [data-note]')).toBeNull()
  })

  it('sagt, wenn die Mail im Editor nicht mehr offen ist, und bietet danach die neue Mail', async () => {
    await fromEditor()
    await clickAt(TUESDAY, 10 * 60)
    app.mail.isGone = true

    await app.click('.zs [data-act="insert"]')

    expect(app.text('.zs [data-note="mail-gone"]')).toBe(
      'Die Mail ist im Linus-Editor nicht mehr offen.',
    )
    expect(app.$('.zs .bez')).toBeNull()
    expect(app.text('.zs [data-act="insert"]')).toBe('Als Tabelle in eine neue Mail einfügen')
    expect(proposals()).toEqual(['Di. 12. Januar, 10:00–11:00'])
  })

  it('nennt eine Mail ohne Betreff', async () => {
    app = await renderApp()
    await app.findFor({ ...wish, editor: { windowId: 12, subject: ' ' } })

    expect(app.text('.zs .bez .what')).toBe('Für die offene Mail «(ohne Betreff)» im Linus-Editor')
  })

  it('löst den Bezug mit dem Kreuz; dann geht die Tabelle in eine neue Mail', async () => {
    await fromEditor()
    await clickAt(TUESDAY, 10 * 60)

    await app.click('.zs .bez [aria-label="Bezug zur offenen Mail lösen"]')

    expect(app.$('.zs .bez')).toBeNull()
    expect(app.text('.zs [data-act="insert"]')).toBe('Als Tabelle in eine neue Mail einfügen')
  })

  it('ersetzt den Bezug zu einer Einladung', async () => {
    app = await renderApp()
    await app.findFor({
      startMs: at(21, 13),
      durationMinutes: 90,
      reply: { messageId: 'einladung@example.com', sender: 'Rita Beispiel', subject: 'Workshop' },
    })

    await app.findFor(wish)

    expect(app.$$('.zs .bez .what').map((entry) => entry.textContent)).toEqual([
      'Für die offene Mail «Offerte Umbau» im Linus-Editor',
    ])
  })
})

describe('Knopf «Zeit finden» im seitlichen Feld (V33, V153)', () => {
  const long = () =>
    item({ id: 'workshop', title: 'Workshop', startMs: at(20, 13), endMs: at(20, 14, 40) })
  const plan = (items: Item[]) => renderApp({ items, settings: { findTimeDuration: 30 } })
  const openItem = async (id: string) => {
    const block = element(`[data-item="${id}"]`)
    press(block)
    release({ x: block.getBoundingClientRect().left + 8, y: block.getBoundingClientRect().top + 6 })
    await app.settled()
  }

  it('schliesst das Feld und öffnet die Woche des Termins mit seiner Dauer', async () => {
    app = await plan([meeting()])
    await openItem('sitzung')

    await app.click('.panel [data-act="find-time"]')

    expect(app.$('.panel')).toBeNull()
    expect(app.text('.tb .seg [aria-pressed="true"]')).toBe('Zeit finden')
    expect(app.text('.tb .ttl')).toBe('11.–17. Januar · KW 2')
    expect((element('.tb select[data-act="duration"]') as HTMLSelectElement).value).toBe('60')
  })

  it('nimmt die nächste Dauer der Liste und die Woche des Termins', async () => {
    app = await plan([long()])
    await app.click('.tb [aria-label="Weiter"]')
    await openItem('workshop')

    await app.click('.panel [data-act="find-time"]')

    expect(app.text('.tb .ttl')).toBe('18.–24. Januar · KW 3')
    expect((element('.tb select[data-act="duration"]') as HTMLSelectElement).value).toBe('90')
  })

  it('verlangt bei ungespeicherten Änderungen zuerst «Speichern»', async () => {
    app = await plan([meeting()])
    await openItem('sitzung')
    const title = element<HTMLInputElement>('.panel [data-f="title"]')
    title.value = 'Sitzung neu'
    title.dispatchEvent(new InputEvent('input', { bubbles: true }))
    await app.settled()

    await app.click('.panel [data-act="find-time"]')

    expect(app.text('.panel [data-note="find-unsaved"]')).toBe(
      'Bitte zuerst speichern, dann Zeit finden.',
    )
    expect(app.text('.tb .seg [aria-pressed="true"]')).toBe('Planen')
    expect(app.$('.panel')).not.toBeNull()
  })

  it('fehlt bei einer Aufgabe', async () => {
    const task = item({ id: 'belege', type: 'task', startMs: at(12, 14), endMs: at(12, 14, 30) })
    app = await plan([task])
    await openItem('belege')

    expect(app.$('.panel')).not.toBeNull()
    expect(app.$('.panel [data-act="find-time"]')).toBeNull()
  })

  it('steht beim neuen Termin und nimmt dort die Standard-Dauer', async () => {
    app = await plan([])
    await app.click('.tb [data-act="new-event"]')

    await app.click('.panel [data-act="find-time"]')

    expect(app.text('.tb .seg [aria-pressed="true"]')).toBe('Zeit finden')
    expect((element('.tb select[data-act="duration"]') as HTMLSelectElement).value).toBe('30')
  })
})

const startOnly = () => element<HTMLInputElement>('.zs input[data-act="start-only"]')
const view = () => app.text('.tb .seg[data-act="find-view"] [aria-pressed="true"]')
const showView = (name: string) => app.click(`.tb .seg[data-act="find-view"] [data-view="${name}"]`)
const cell = (date: string) => element(`.zg .mc[data-date="${date}"]`)
async function clickDay(date: string): Promise<void> {
  const rect = cell(date).getBoundingClientRect()
  const point = { x: rect.right - 6, y: rect.bottom - 6 }
  document
    .elementFromPoint(point.x, point.y)
    ?.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: point.x, clientY: point.y }))
  await app.settled()
}
const draftCells = () => texts('.zs .draft table th, .zs .draft table td')

describe('Nur Startzeit (K13.4)', () => {
  it('ist in der Woche aus; angehakt nennen neue Vorschläge nur die Startzeit', async () => {
    app = await find()
    expect(startOnly().checked).toBe(false)
    await clickAt(TUESDAY, 9 * 60)

    startOnly().click()
    await app.settled()
    await clickAt(TUESDAY, 13 * 60)

    // Was schon stand, behält seine Form
    expect(proposals()).toEqual(['Di. 12. Januar, 09:00–10:00', 'Di. 12. Januar, 13:00'])
    expect(draftCells().slice(2)).toEqual([
      'Di. 12. Januar 2027',
      '09:00–10:00 Uhr',
      'Di. 12. Januar 2027',
      '13:00 Uhr',
    ])
    expect(texts('.zg .slot .tm')).toEqual(['09:00–10:00', '13:00'])
  })

  it('steht direkt unter der Liste, auch wenn sie noch leer ist', async () => {
    app = await find()
    expect(app.$('.zs .dayp + label input[data-act="start-only"]')).not.toBeNull()

    await clickAt(TUESDAY, 9 * 60)
    expect(app.$('.zs ol + label input[data-act="start-only"]')).not.toBeNull()
  })

  it('folgt der Einstellung und merkt sich eine Änderung nicht', async () => {
    app = await find([], { settings: { findTimeStartOnly: 'always' } })
    expect(startOnly().checked).toBe(true)
    startOnly().click()
    await app.settled()
    expect(startOnly().checked).toBe(false)

    await showView('day')

    expect(startOnly().checked).toBe(true)
  })

  it('nennt mit dem Haken bei einem Klick auf den Wochentag nur das Datum', async () => {
    app = await find([], { settings: { findTimeStartOnly: 'always' } })

    await app.click(`.wkh .dh[data-date="${TUESDAY}"]`)

    expect(proposals()).toEqual(['Di. 12. Januar'])
    expect(draftCells()).toEqual(['Datum', 'Di. 12. Januar 2027'])
  })
})

describe('Liste oder Tabelle, «Kopieren» (K13.5)', () => {
  const output = (name: string) => app.click(`.zs [data-act="output"] [data-output="${name}"]`)
  const copied: { html: string; text: string }[] = []
  let write: MockInstance<Clipboard['write']>
  beforeEach(() => {
    copied.length = 0
    write = vi.spyOn(navigator.clipboard, 'write').mockImplementation(async ([data]) => {
      const read = async (type: string) => (await data?.getType(type))?.text() ?? ''
      copied.push({ html: await read('text/html'), text: await read('text/plain') })
    })
  })
  afterEach(() => write.mockRestore())
  const copy = async () => {
    await app.click('.zs [data-act="copy"]')
    await vi.waitFor(() => expect(write).toHaveBeenCalled())
    await app.settled()
  }

  it('erscheint erst mit dem ersten Vorschlag', async () => {
    app = await find()
    expect(app.$('.zs [data-act="copy"]')).toBeNull()

    await clickAt(TUESDAY, 10 * 60)

    expect(app.text('.zs [data-act="copy"]')).toBe('Kopieren')
  })

  it('kopiert die Tabelle formatiert und als Text, ohne den Satz', async () => {
    app = await find()
    await clickAt(TUESDAY, 10 * 60)

    await copy()

    await vi.waitFor(() => expect(copied).toHaveLength(1))
    expect(copied[0]?.html.startsWith('<table')).toBe(true)
    expect(copied[0]?.text).toBe('Di. 12. Januar 2027, 10:00–11:00 Uhr')
    await vi.waitFor(() => expect(app.text('.zs [data-act="copy"]')).toBe('Kopiert'))
  })

  it('sagt, wenn das Kopieren scheitert', async () => {
    write.mockRejectedValue(new Error('gesperrt'))
    app = await find()
    await clickAt(TUESDAY, 10 * 60)

    await copy()

    await vi.waitFor(() =>
      expect(app.text('.zs [data-note="mail-problem"]')).toBe(
        'Kopieren hat nicht geklappt. Bitte nochmals versuchen.',
      ),
    )
    expect(app.text('.zs [data-act="copy"]')).toBe('Kopieren')
  })

  it('gibt alles als Liste aus: Vorschau, Mail und Zwischenablage', async () => {
    app = await find()
    await clickAt(TUESDAY, 10 * 60)

    await output('list')

    expect(app.$('.zs .draft table')).toBeNull()
    expect(texts('.zs .draft ul li')).toEqual(['Di. 12. Januar 2027, 10:00–11:00 Uhr'])
    expect(app.text('.zs [data-act="insert"]')).toBe('Als Liste in eine neue Mail einfügen')
    await app.click('.zs [data-act="insert"]')
    expect(app.mail.composed[0]?.html).toContain('<ul><li>')
    await copy()
    await vi.waitFor(() => expect(copied[0]?.text).toBe('- Di. 12. Januar 2027, 10:00–11:00 Uhr'))
  })

  it('beginnt mit der Vorgabe aus den Einstellungen', async () => {
    app = await find([], { settings: { findTimeOutput: 'list' } })
    await clickAt(TUESDAY, 10 * 60)

    expect(app.text('.zs [data-act="output"] [aria-pressed="true"]')).toBe('Liste')
    expect(app.$('.zs .draft ul')).not.toBeNull()
  })
})

describe('Ansichten Tag, Woche, Monat (K13.6)', () => {
  it('beginnt mit der Woche und zeigt auf Wunsch den heutigen Tag', async () => {
    app = await find()
    expect(view()).toBe('Woche')

    await showView('day')

    expect(app.text('.tb .ttl')).toBe('Di. 12. Januar 2027')
    expect(app.$$('.zg .fc')).toHaveLength(1)
    await clickAt(TUESDAY, 10 * 60)
    expect(proposals()).toEqual(['Di. 12. Januar, 10:00–11:00'])
    await app.click('.tb [aria-label="Nächster Tag"]')
    expect(app.text('.tb .ttl')).toBe('Mi. 13. Januar 2027')
  })

  it('beginnt mit der Ansicht aus den Einstellungen und blättert monatsweise', async () => {
    app = await find([], { settings: { findTimeView: 'month' } })

    expect(view()).toBe('Monat')
    expect(app.text('.tb .ttl')).toBe('Januar 2027')
    await app.click('.tb [aria-label="Nächster Monat"]')
    expect(app.text('.tb .ttl')).toBe('Februar 2027')
  })

  it('schlägt im Monat mit einem Klick den ganzen Tag vor, nur mit Datum', async () => {
    app = await find([], { settings: { findTimeView: 'month' } })
    expect(startOnly().checked).toBe(true)

    await clickDay('2027-01-20')

    expect(proposals()).toEqual(['Mi. 20. Januar'])
    expect(cell('2027-01-20').classList.contains('picked')).toBe(true)
    expect(draftCells()).toEqual(['Datum', 'Mi. 20. Januar 2027'])

    await clickDay('2027-01-20')
    expect(proposals()).toEqual([])
  })

  it('nennt ohne den Haken zum ganzen Tag auch von und bis', async () => {
    app = await find([], { settings: { findTimeView: 'month' } })
    startOnly().click()
    await app.settled()

    await clickDay('2027-01-20')

    expect(proposals()).toEqual(['Mi. 20. Januar, 08:00–17:00'])
  })

  it('zeigt freie Tage grün, besetzte nicht, und Vergangenes lässt sich nicht wählen', async () => {
    app = await find([meeting()], { settings: { findTimeView: 'month' } })

    expect(cell('2027-01-13').classList.contains('free')).toBe(true)
    expect(cell(TUESDAY).classList.contains('free')).toBe(false)
    expect(cell('2027-01-16').classList.contains('free')).toBe(false)
    await clickDay('2027-01-11')
    expect(proposals()).toEqual([])

    await clickDay(TUESDAY)
    expect(cell(TUESDAY).classList.contains('bad')).toBe(true)
    expect(app.text('.zs ol li .bad')).toBe('überschneidet sich mit Sitzung')
  })

  it('lässt sich im Monat mit der Tastatur bedienen: Die Zahl des Tages ist ein Knopf', async () => {
    app = await find([], { settings: { findTimeView: 'month' } })
    const number = () => element<HTMLButtonElement>('.zg .mc[data-date="2027-01-20"] button.n')
    expect(number().getAttribute('aria-label')).toBe('Mi. 20. Januar 2027: ganzen Tag vorschlagen')

    number().click()
    await app.settled()

    expect(proposals()).toEqual(['Mi. 20. Januar'])
    expect(number().getAttribute('aria-pressed')).toBe('true')
    expect(element<HTMLButtonElement>('.zg .mc[data-date="2027-01-11"] button.n').disabled).toBe(
      true,
    )
  })

  it('behält Ansicht und Vorschläge beim Wechsel des Bereichs', async () => {
    app = await find([], { settings: { findTimeView: 'month' } })
    await showView('day')
    await app.click('.tb .seg [data-area="today"]')
    await app.click('.tb .seg [data-area="findTime"]')

    expect(view()).toBe('Tag')
  })
})

/** Dreht das Rad über dem Element; `true`: Die Seite hat es selbst verwendet */
async function wheel(selector: string, init: WheelEventInit): Promise<boolean> {
  const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init })
  element(selector).dispatchEvent(event)
  await app.settled()
  return event.defaultPrevented
}

describe('Mit der Maus scrollen wie in «Planen» (K14.1)', () => {
  const first = () => app.$('.zg .fc')?.getAttribute('data-date')
  const firstCell = () => app.$('.zg .mow .mc')?.getAttribute('data-date')
  const month = (items: Item[] = []) => find(items, { settings: { findTimeView: 'month' } })

  it('wandert in der Woche mit Shift und Mausrad tageweise', async () => {
    app = await find([], { settings: { findTimeCtrlWheel: false } })

    expect(await wheel('.zg .tgs', { deltaY: 100, shiftKey: true })).toBe(true)

    expect(first()).toBe(TUESDAY)
    expect(app.text('.tb .ttl')).toBe('12.–18. Januar · KW 2/3')
    // Firefox meldet das Rad mit Shift als seitliche Bewegung
    await wheel('.zg .tgs', { deltaX: -100, shiftKey: true })
    await wheel('.zg .tgs', { deltaX: -100, shiftKey: true })
    expect(first()).toBe('2027-01-10')
  })

  it('läuft im Monat mit dem Mausrad wochenweise weiter durchs Jahr', async () => {
    app = await month([item({ id: 'spaet', startMs: at(32 + 3, 9), endMs: at(32 + 3, 10) })])
    expect(firstCell()).toBe('2026-12-28')

    expect(await wheel('.zg .mows', { deltaY: 100 })).toBe(true)

    expect(firstCell()).toBe('2027-01-04')
    expect(app.$$('.zg .mow')).toHaveLength(5)
    expect(app.text('.tb .ttl')).toBe('Januar 2027')
    // Die neu sichtbare Woche (1. bis 7. Februar) ist gelesen
    expect(app.$('.zg .bar[data-item="spaet"]')).not.toBeNull()

    await wheel('.zg .mows', { deltaY: -100 })
    await wheel('.zg .mows', { deltaY: -100 })
    expect(firstCell()).toBe('2026-12-21')
  })

  it('nennt im Titel den Monat, von dem am meisten zu sehen ist', async () => {
    app = await month()

    await wheel('.zg .mows', { deltaY: 100 })
    await wheel('.zg .mows', { deltaY: 100 })
    await wheel('.zg .mows', { deltaY: 100 })

    expect(firstCell()).toBe('2027-01-18')
    expect(app.text('.tb .ttl')).toBe('Februar 2027')
    expect(cell('2027-01-18').classList.contains('o')).toBe(true)
    expect(cell('2027-02-01').classList.contains('o')).toBe(false)
    // Die Monatsleiste beginnt mit demselben Monat
    expect(app.text('.side .mini .mh b')).toBe('Februar 2027')
  })

  it('zeigt mit den Pfeilen wieder ganze Monate', async () => {
    app = await month()
    await wheel('.zg .mows', { deltaY: 100 })

    await app.click('.tb [aria-label="Nächster Monat"]')

    expect(app.text('.tb .ttl')).toBe('Februar 2027')
    expect(firstCell()).toBe('2027-02-01')
    expect(app.$$('.zg .mow')).toHaveLength(4)
  })

  it('schlägt auch im gescrollten Monat ganze Tage vor', async () => {
    app = await month()
    await wheel('.zg .mows', { deltaY: 100 })

    await clickDay('2027-02-04')

    expect(proposals()).toEqual(['Do. 4. Februar'])
  })

  it('lässt im Monat Shift oder Strg mit dem Rad und das Rad neben dem Kalender in Ruhe', async () => {
    app = await month()

    expect(await wheel('.zg .mows', { deltaY: 100, shiftKey: true })).toBe(false)
    expect(await wheel('.zg .mows', { deltaY: 100, ctrlKey: true })).toBe(false)
    expect(await wheel('.zs', { deltaY: 100 })).toBe(false)
    expect(await wheel('.side', { deltaY: 100 })).toBe(false)
    expect(firstCell()).toBe('2026-12-28')
  })
})

describe('Ganztägiges besetzt den Tag im Monat (K14.2)', () => {
  const holidays = (more: Partial<Item> = {}) =>
    item({ id: 'ferien', title: 'Ferien', isAllDay: true, startMs: at(20), endMs: at(22), ...more })
  const month = (items: Item[]) => find(items, { settings: { findTimeView: 'month' } })

  it('zeigt einen Werktag mit einem ganztägigen Termin nicht grün', async () => {
    app = await month([holidays()])

    expect(cell('2027-01-19').classList.contains('free')).toBe(true)
    expect(cell('2027-01-20').classList.contains('free')).toBe(false)
    expect(cell('2027-01-21').classList.contains('free')).toBe(false)
    expect(cell('2027-01-22').classList.contains('free')).toBe(true)
  })

  it('lässt den Tag trotzdem wählen, mit rotem Rahmen und dem Namen des Termins', async () => {
    app = await month([holidays()])

    await clickDay('2027-01-20')

    expect(cell('2027-01-20').classList.contains('bad')).toBe(true)
    expect(app.text('.zs ol li .bad')).toBe('überschneidet sich mit Ferien')
  })

  it('lässt einen ganztägigen Termin, der als «frei» markiert ist, den Tag nicht besetzen', async () => {
    app = await month([holidays({ isFree: true })])

    expect(cell('2027-01-20').classList.contains('free')).toBe(true)
  })

  it('zeigt in der Woche weiter freie Zeit; nur der Vorschlag für den ganzen Tag wird rot', async () => {
    app = await find([holidays({ startMs: at(13), endMs: at(15) })])
    expect(texts('.zg .fc[data-date="2027-01-13"] .gap')).toEqual(['frei 08:00–17:00'])

    await clickAt('2027-01-13', 10 * 60)
    expect(app.$('.zg .slot.bad')).toBeNull()

    await app.click('.wkh .dh[data-date="2027-01-14"]')
    expect(app.$$('.zg .slot.bad')).toHaveLength(1)
    expect(texts('.zs ol li .bad')).toEqual(['überschneidet sich mit Ferien'])
  })
})

describe('Strg und Mausrad in der Woche (K13.7)', () => {
  const first = () => app.$('.zg .fc')?.getAttribute('data-date')

  it('wandert tageweise und verhindert dabei den Zoom', async () => {
    app = await find()

    expect(await wheel('.zg .tgs', { deltaY: 100, ctrlKey: true })).toBe(true)

    expect(first()).toBe(TUESDAY)
    expect(app.text('.tb .ttl')).toBe('12.–18. Januar · KW 2/3')
    await wheel('.zg .tgs', { deltaY: -100, ctrlKey: true })
    expect(first()).toBe('2027-01-11')
  })

  it('rastet mit den Pfeilen wieder auf Montag ein', async () => {
    app = await find()
    await wheel('.zg .tgs', { deltaY: 100, ctrlKey: true })

    await app.click('.tb [aria-label="Nächste Woche"]')

    expect(first()).toBe('2027-01-18')
  })

  it('lässt das Rad ohne Strg und neben dem Raster in Ruhe', async () => {
    app = await find()
    expect(await wheel('.zg .tgs', { deltaY: 100 })).toBe(false)
    expect(await wheel('.zs', { deltaY: 100, ctrlKey: true })).toBe(false)
    expect(first()).toBe('2027-01-11')
  })

  it('lässt sich in den Einstellungen ausschalten', async () => {
    app = await find([], { settings: { findTimeCtrlWheel: false } })

    expect(await wheel('.zg .tgs', { deltaY: 100, ctrlKey: true })).toBe(false)
    expect(first()).toBe('2027-01-11')
  })
})

describe('Rad im Tag und «Heute anzeigen» (K15.2)', () => {
  const first = () => app.$('.zg .fc')?.getAttribute('data-date')
  const day = (options: AppOptions = {}) =>
    find([], { ...options, settings: { findTimeView: 'day', ...options.settings } })

  it('blättert im Tag mit Strg oder Shift und Rad tageweise', async () => {
    app = await day()

    expect(await wheel('.zg .tgs', { deltaY: 100, ctrlKey: true })).toBe(true)
    expect(first()).toBe('2027-01-13')
    expect(await wheel('.zg .tgs', { deltaY: -100, shiftKey: true })).toBe(true)
    expect(first()).toBe(TUESDAY)
  })

  it('lässt im Tag das Rad allein die Uhrzeit scrollen, Strg nur mit der Einstellung', async () => {
    app = await day({ settings: { findTimeCtrlWheel: false } })

    expect(await wheel('.zg .tgs', { deltaY: 100 })).toBe(false)
    expect(await wheel('.zg .tgs', { deltaY: 100, ctrlKey: true })).toBe(false)
    expect(first()).toBe(TUESDAY)
  })

  it.each([
    ['day', 'Nächster Tag', 'Di. 12. Januar 2027'],
    ['week', 'Nächste Woche', '11.–17. Januar · KW 2'],
    ['month', 'Nächster Monat', 'Januar 2027'],
  ] as const)('springt in der Ansicht «%s» zu heute', async (view, next, title) => {
    app = await find([], { settings: { findTimeView: view } })
    expect(app.text('.tb .nav-today')).toBe('Heute anzeigen')
    await app.click(`.tb [aria-label="${next}"]`)
    await app.click(`.tb [aria-label="${next}"]`)
    expect(app.text('.tb .ttl')).not.toBe(title)

    await app.click('.tb .nav-today')

    expect(app.text('.tb .ttl')).toBe(title)
  })
})

describe('Bereich Zeit finden in einem schmalen Fenster (V202)', () => {
  it('lässt in schmalen Spalten den Wochentag weg; die Zahl bleibt im Kopf', async () => {
    app = await find([], { width: 1040, settings: { dayMonthName: false } })

    const heads = app.$$('.wkh .dh').map((head) => ({
      hasWeekday: getComputedStyle(head.querySelector('.wd') as Element).display !== 'none',
      isInside:
        (head.querySelector('b')?.getBoundingClientRect().right ?? 0) <=
        head.getBoundingClientRect().right,
    }))
    expect(heads).toEqual(Array(7).fill({ hasWeekday: false, isInside: true }))
  })
})
