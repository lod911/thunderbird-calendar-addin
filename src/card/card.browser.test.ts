import { afterEach, describe, expect, it } from 'vitest'
import { calendar, item } from '../../tests/support/items'
import { t } from '../../tests/support/texts'
import type { Item } from '../core/calendar/types'
import { type CardInput, cardLabels, cardView } from '../core/invitation/card'
import type { Card, CardReply, CardRequest } from '../core/invitation/messages'
import type { Invitation } from '../core/invitation/types'
import { HOST_ID, showCard } from './card'

const at = (hour: number) => new Date(2027, 3, 13, 0, hour * 60).getTime()
const event = (title: string, from: number, to: number, fields: Partial<Item> = {}) =>
  item({ title, startMs: at(from), endMs: at(to), ...fields })

function invitation(fields: Partial<Invitation> = {}): Invitation {
  return {
    method: 'request',
    state: 'new',
    item: event('Workshop', 10, 11, { id: 'workshop', calendarId: '', location: 'Raum 4' }),
    organizer: { name: 'Anna Beispiel', email: 'anna@example.com' },
    isInvited: true,
    replier: null,
    existing: null,
    selfNotifying: ['work'],
    ...fields,
  }
}

function card(fields: Partial<CardInput> = {}): Card {
  const view = cardView(
    {
      invitation: invitation(),
      author: 'Anna Beispiel <anna@example.com>',
      calendars: [
        calendar({ id: 'work', name: 'Arbeit', color: '#0969da' }),
        calendar({ id: 'home', name: 'Privat', color: '#1a7f37' }),
      ],
      dayItems: [event('Standup', 13, 14)],
      defaultCalendarId: 'home',
      isSent: false,
      ...fields,
    },
    t,
  )
  return { messageId: 7, view, labels: cardLabels(t) }
}

const answered = (isSent = false) =>
  card({
    invitation: invitation({
      state: 'answered',
      existing: { calendarId: 'work', ownStatus: 'accepted' },
    }),
    isSent,
  })

/** Das Hintergrundskript der Attrappe: antwortet der Reihe nach mit dem, was bereitliegt */
function background(...replies: (CardReply | Error)[]) {
  const requests: CardRequest[] = []
  const waiting: (() => void)[] = []
  let isHeld = false
  const send = async (request: CardRequest): Promise<CardReply> => {
    requests.push(request)
    if (isHeld) await new Promise<void>((resolve) => waiting.push(resolve))
    const next = replies.shift() ?? { card: null, problem: '' }
    if (next instanceof Error) throw next
    return next
  }
  return {
    send,
    requests,
    hold: () => {
      isHeld = true
    },
    release: () => {
      isHeld = false
      for (const resolve of waiting.splice(0)) resolve()
    },
  }
}

let root: ShadowRoot | null = null
const $ = (selector: string) => root?.querySelector<HTMLElement>(selector) ?? null
const $$ = (selector: string) => [...(root?.querySelectorAll<HTMLElement>(selector) ?? [])]
const text = (selector: string) => $(selector)?.textContent ?? null
const press = (act: string) => $(`button[data-act="${act}"]`)?.click()
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

async function shown(...replies: (CardReply | Error)[]) {
  const fake = background(...replies)
  root = (await showCard(document, fake.send))?.root ?? null
  return fake
}

afterEach(() => {
  document.getElementById(HOST_ID)?.remove()
  document.body.replaceChildren()
  root = null
})

describe('Einladungskarte in der Mail (V145)', () => {
  it('steht über dem Text der Mail, abgeschirmt von dessen Gestaltung', async () => {
    document.body.innerHTML = '<p>Text der Mail</p>'

    const fake = await shown({ card: card(), problem: '' })

    expect(fake.requests).toEqual([{ type: 'card' }])
    expect(document.body.firstElementChild?.id).toBe(HOST_ID)
    // Geschlossen: Die Mail kommt an den Inhalt der Karte nicht heran
    expect(document.getElementById(HOST_ID)?.shadowRoot).toBeNull()
    expect(document.body.textContent).toBe('Text der Mail')
  })

  it('zeigt nichts, wenn die Mail keine Einladung hat', async () => {
    await shown({ card: null, problem: '' })

    expect(document.getElementById(HOST_ID)).toBeNull()
  })

  it('zeigt nichts, wenn das Hintergrundskript nicht antwortet', async () => {
    await shown(new Error('Could not establish connection'))

    expect(document.getElementById(HOST_ID)).toBeNull()
  })

  it('setzt sich nicht doppelt in dieselbe Mail', async () => {
    await shown({ card: card(), problem: '' })
    const second = await showCard(document, background({ card: card(), problem: '' }).send)

    expect(second).toBeNull()
    expect(document.querySelectorAll(`#${HOST_ID}`)).toHaveLength(1)
  })

  it('nennt Titel, Zeit, Ort und Organisator', async () => {
    await shown({ card: card(), problem: '' })

    expect(text('h3')).toBe('Workshop')
    expect($$('.when span').map((span) => span.textContent)).toEqual([
      'Di. 13. April, 10:00–11:00',
      'Raum 4',
      'Anna Beispiel',
    ])
    expect($$('h3 svg, .when svg')).toHaveLength(4)
  })

  it('lässt den Ort weg, wenn es keinen gibt', async () => {
    const plain = invitation({ item: event('Workshop', 10, 11) })
    await shown({ card: card({ invitation: plain }), problem: '' })

    expect($$('.when span')).toHaveLength(2)
  })

  it('zeigt den Tagesstreifen mit Terminen, Rahmen, Stunden und Urteil', async () => {
    await shown({ card: card(), problem: '' })

    expect(text('.daylabel')).toBe('Dein Di. 13. April')
    const [block] = $$('.strip .sb')
    expect(block?.textContent).toBe('Standup')
    expect(block?.title).toBe('Standup 13:00–14:00')
    expect(block?.style.left).toBe('46.15%')
    expect(block?.style.width).toBe('7.69%')
    expect(block?.style.getPropertyValue('--c')).toBe('#0969da')
    expect($('.strip .sn')?.style.left).toBe('23.08%')
    expect($$('.ticks span').map((tick) => tick.textContent)).toEqual([
      '07:00',
      '09:00',
      '11:00',
      '13:00',
      '15:00',
      '17:00',
      '19:00',
      '20:00',
    ])
    expect($('.verdict')?.className).toBe('verdict ok')
    expect(text('.verdict')).toBe('Du bist zu dieser Zeit frei.')
  })

  it('färbt Rahmen und Urteil bei einer Überschneidung', async () => {
    await shown({
      card: card({
        dayItems: [event('Standup', 10, 11), event('Ferien', 0, 24, { isAllDay: true })],
      }),
      problem: '',
    })

    expect($('.strip')?.className).toBe('strip bad')
    expect($('.verdict')?.className).toBe('verdict bad')
    expect(text('.verdict')).toBe(
      'Überschneidet sich mit: Standup (10:00–11:00) · ganztägig: Ferien',
    )
    const frame = $('.strip .sn') as HTMLElement
    expect(getComputedStyle(frame).borderTopColor).toBe('rgb(207, 34, 46)')
  })

  it('zeigt Hinweise zur Einladung', async () => {
    const series = invitation({
      item: event('Workshop', 10, 11, { isSeries: true, repeat: 'weekly' }),
    })
    await shown({ card: card({ invitation: series }), problem: '' })

    expect($$('.note').map((note) => note.textContent)).toEqual(['Wiederholt sich: Wöchentlich'])
  })
})

describe('Antworten auf der Karte (V146, V147)', () => {
  it('bietet Kalender, drei Antworten und «Andere Zeit vorschlagen» an', async () => {
    await shown({ card: card(), problem: '' })

    expect(text('.enter .muted')).toBe('Eintragen in')
    const select = $('select') as HTMLSelectElement
    expect(select.getAttribute('aria-label')).toBe('Kalender')
    expect([...select.options].map((option) => option.textContent)).toEqual(['Arbeit', 'Privat'])
    expect(select.value).toBe('home')
    expect(select.disabled).toBe(false)
    expect($('.calsel')?.style.getPropertyValue('--c')).toBe('#1a7f37')
    expect($$('.actions button').map((button) => button.textContent)).toEqual([
      'Zusagen',
      'Vorläufig',
      'Absagen',
      'Andere Zeit vorschlagen',
    ])
    expect($('.actions button')?.className).toBe('btn pri')
    expect(text('.route')).toBe('Die Antwort geht per Mail an Anna Beispiel.')
  })

  it('sagt beim Wechsel des Kalenders, auf welchem Weg die Antwort geht', async () => {
    await shown({ card: card(), problem: '' })
    const select = $('select') as HTMLSelectElement

    select.value = 'work'
    select.dispatchEvent(new Event('change', { bubbles: true }))

    expect(text('.route')).toBe('Die Antwort geht über den Server von «Arbeit» an Anna Beispiel.')
    expect($('.calsel')?.style.getPropertyValue('--c')).toBe('#0969da')
    expect(($('select') as HTMLSelectElement).value).toBe('work')
  })

  it('schickt die Antwort mit dem gewählten Kalender und zeigt danach den Stand', async () => {
    const fake = await shown({ card: card(), problem: '' }, { card: answered(true), problem: '' })
    const select = $('select') as HTMLSelectElement
    select.value = 'work'
    select.dispatchEvent(new Event('change', { bubbles: true }))

    press('tentative')
    await settled()

    expect(fake.requests[1]).toEqual({
      type: 'cardAnswer',
      messageId: 7,
      answer: 'tentative',
      calendarId: 'work',
    })
    expect(text('.state .said')).toBe(
      'Zugesagt · eingetragen in «Arbeit» · Antwort an Anna Beispiel gesendet',
    )
    expect(text('.state b')).toBe('Zugesagt')
    expect($('.actions')).toBeNull()
    expect($('select')).toBeNull()
  })

  it('sperrt die Knöpfe, solange die Antwort unterwegs ist', async () => {
    const fake = await shown({ card: card(), problem: '' }, { card: answered(), problem: '' })
    fake.hold()

    press('accepted')
    await settled()

    expect($$('button').every((button) => (button as HTMLButtonElement).disabled)).toBe(true)
    expect(($('select') as HTMLSelectElement).disabled).toBe(true)
    expect($('.inv')?.getAttribute('aria-busy')).toBe('true')
    press('declined')
    expect(fake.requests).toHaveLength(2)

    fake.release()
    await settled()
    expect($('.inv')?.getAttribute('aria-busy')).toBe('false')
    expect(text('.state b')).toBe('Zugesagt')
  })

  it('zeigt eine gegebene Antwort und lässt sie ändern', async () => {
    const fake = await shown({ card: answered(), problem: '' }, { card: answered(), problem: '' })

    expect(text('.state .said')).toBe('Zugesagt · eingetragen in «Arbeit»')
    expect(text('.state button')).toBe('Antwort ändern')

    press('change')

    expect($('.state')).toBeNull()
    const select = $('select') as HTMLSelectElement
    expect(select.disabled).toBe(true)
    expect(select.value).toBe('work')
    press('declined')
    await settled()
    expect(fake.requests[1]).toMatchObject({ answer: 'declined', calendarId: 'work' })
    expect($('.state')).not.toBeNull()
  })

  it('sagt, wenn sich die Antwort nicht senden liess, und lässt es nochmals versuchen', async () => {
    await shown(
      { card: card(), problem: '' },
      { card: card(), problem: 'Die Antwort liess sich nicht senden. (Kein Mailkonto.)' },
    )

    press('accepted')
    await settled()

    const problem = $('.problem')
    expect(problem?.textContent).toBe('Die Antwort liess sich nicht senden. (Kein Mailkonto.)')
    expect(problem?.getAttribute('role')).toBe('alert')
    expect($$('.actions button')).toHaveLength(4)
  })

  it('sagt, wenn das Hintergrundskript nicht mehr antwortet', async () => {
    await shown({ card: card(), problem: '' }, new Error('Verbindung weg'))

    press('accepted')
    await settled()

    expect(text('.problem')).toBe('Verbindung weg')
    expect($$('.actions button')).toHaveLength(4)
  })

  it('verschwindet, wenn es zur Mail keine Karte mehr gibt', async () => {
    await shown({ card: card(), problem: '' }, { card: null, problem: '' })

    press('accepted')
    await settled()

    expect(document.getElementById(HOST_ID)).toBeNull()
  })

  it('öffnet «Zeit finden» über «Andere Zeit vorschlagen»', async () => {
    const fake = await shown({ card: card(), problem: '' }, { card: card(), problem: '' })

    press('find-time')
    await settled()

    expect(fake.requests[1]).toEqual({ type: 'cardFindTime', messageId: 7 })
    expect($$('.actions button')).toHaveLength(4)
  })

  it('weist auf eine geänderte Einladung hin', async () => {
    const update = invitation({
      state: 'update',
      existing: { calendarId: 'work', ownStatus: 'accepted' },
    })
    await shown({ card: card({ invitation: update }), problem: '' })

    expect($$('.note').map((note) => note.textContent)).toEqual([
      'Diese Einladung ändert einen Termin, der schon in «Arbeit» steht.',
    ])
    expect($$('.actions button')).toHaveLength(4)
  })
})

describe('Karte ohne Antwort', () => {
  it('trägt für einen, der nicht eingeladen ist, nur ein', async () => {
    const fake = await shown(
      { card: card({ invitation: invitation({ isInvited: false }) }), problem: '' },
      { card: card(), problem: '' },
    )

    expect($$('.actions button').map((button) => button.textContent)).toEqual([
      'In den Kalender eintragen',
    ])
    expect(text('.route')).toBe(
      'Du stehst nicht auf der Liste der Eingeladenen; es geht keine Antwort hinaus.',
    )

    press('save')
    await settled()
    expect(fake.requests[1]).toEqual({ type: 'cardSave', messageId: 7, calendarId: 'home' })
  })

  it('bietet bei einer Absage an, den Termin zu entfernen', async () => {
    const cancel = invitation({ method: 'cancel', state: 'pending' })
    const fake = await shown(
      { card: card({ invitation: cancel }), problem: '' },
      { card: card({ invitation: { ...cancel, state: 'done' } }), problem: '' },
    )

    expect(text('.told')).toBe('Der Termin wurde abgesagt.')
    expect($('.strip')).toBeNull()

    press('apply')
    await settled()
    expect(fake.requests[1]).toEqual({ type: 'cardApply', messageId: 7 })
    expect(text('.told')).toBe('Der Termin wurde abgesagt. In deinem Kalender steht er nicht.')
    expect($$('button')).toEqual([])
  })

  it('sagt bei einer überholten Einladung nur das', async () => {
    const outdated = invitation({
      state: 'outdated',
      existing: { calendarId: 'work', ownStatus: 'accepted' },
    })
    await shown({ card: card({ invitation: outdated }), problem: '' })

    expect(text('.told')).toBe(
      'Diese Einladung ist überholt; im Kalender steht eine neuere Fassung.',
    )
    expect($$('button')).toEqual([])
  })
})

describe('Aussehen der Karte', () => {
  it('bringt eigene Farben und Schrift mit, gleich was die Mail vorgibt', async () => {
    document.body.innerHTML = '<p>Text</p>'
    document.body.style.cssText = 'color: rgb(255, 0, 0); font: 30px serif'

    await shown({ card: card(), problem: '' })
    document.body.style.cssText = ''

    const box = getComputedStyle($('.inv') as HTMLElement)
    expect(box.color).toBe('rgb(31, 35, 40)')
    expect(box.fontSize).toBe('14px')
    expect(box.backgroundColor).toBe('rgb(255, 255, 255)')
    expect(getComputedStyle($('.actions .pri') as HTMLElement).backgroundColor).toBe(
      'rgb(31, 111, 235)',
    )
  })
})
