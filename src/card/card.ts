// Die Einladungskarte in der gezeigten Mail (K5.1). Läuft als Skript in der Mail: ohne Preact,
// und alles, was aus der Einladung stammt, kommt nur als Text in die Seite, nie als HTML.
import { ICON_PATHS, type IconName } from '../calendar/icon-paths'
import type { CardBody, CardForm } from '../core/invitation/card'
import type { Card, CardReply, CardRequest } from '../core/invitation/messages'
import type { Answer } from '../core/invitation/types'
import styles from './card.css?inline'

export const HOST_ID = 'linus-kalender-karte'

export type Send = (request: CardRequest) => Promise<CardReply>

interface State {
  card: Card
  problem: string
  isBusy: boolean
  /** «Antwort ändern» gedrückt: statt der gegebenen Antwort stehen wieder die drei Knöpfe */
  isChanging: boolean
  calendarId: string
}

interface Actions {
  ask(request: CardRequest): void
  choose(calendarId: string): void
  change(): void
}

const SVG = 'http://www.w3.org/2000/svg'
const TICKS = ['07:00', '09:00', '11:00', '13:00', '15:00', '17:00', '19:00', '20:00']

type Child = Node | string | null
type Props = Record<string, string | boolean>

/** Baut Elemente; Text kommt immer als Text hinein */
function builder(doc: Document) {
  function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props: Props = {},
    ...children: Child[]
  ): HTMLElementTagNameMap[K] {
    const element = doc.createElement(tag)
    for (const [name, value] of Object.entries(props)) {
      if (typeof value === 'boolean') {
        if (value) element.setAttribute(name, '')
      } else {
        element.setAttribute(name, value)
      }
    }
    element.append(...children.filter((child) => child !== null))
    return element
  }
  function icon(name: IconName): SVGElement {
    const svg = doc.createElementNS(SVG, 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('aria-hidden', 'true')
    const path = doc.createElementNS(SVG, 'path')
    path.setAttribute('d', ICON_PATHS[name])
    svg.append(path)
    return svg
  }
  return { el, icon }
}

function cardElement(doc: Document, state: State, actions: Actions): HTMLElement {
  const { el, icon } = builder(doc)
  const { view, labels, messageId } = state.card
  const { isBusy } = state

  /** Lage auf dem Streifen: als Eigenschaft gesetzt, nicht als Text eines `style`-Attributs */
  const placed = <T extends HTMLElement>(
    element: T,
    span: { leftPct: number; widthPct: number },
  ) => {
    element.style.left = `${span.leftPct}%`
    element.style.width = `${span.widthPct}%`
    return element
  }
  const colored = <T extends HTMLElement>(element: T, color: string) => {
    element.style.setProperty('--c', color)
    return element
  }
  const button = (
    act: string,
    label: string,
    onPress: () => void,
    extra: Child[] = [],
    cls = 'btn',
  ) => {
    const element = el('button', { type: 'button', class: cls, 'data-act': act, disabled: isBusy })
    element.append(...extra.filter((child) => child !== null), label)
    element.addEventListener('click', onPress)
    return element
  }

  const calendarRow = (form: CardForm) => {
    const chosen =
      form.calendars.find((choice) => choice.id === state.calendarId) ?? form.calendars[0]
    const select = el(
      'select',
      { 'aria-label': labels.calendar, disabled: isBusy || form.isLocked },
      ...form.calendars.map((choice) => el('option', { value: choice.id }, choice.name)),
    )
    select.value = chosen?.id ?? ''
    select.addEventListener('change', () => actions.choose(select.value))
    return {
      chosen,
      row: el(
        'div',
        { class: 'frow enter' },
        el('span', { class: 'muted' }, labels.enterIn),
        colored(
          el('div', { class: 'calsel' }, el('span', { class: 'dot' }), select),
          chosen?.color ?? '',
        ),
      ),
    }
  }

  const answer = (kind: Answer) => () =>
    actions.ask({ type: 'cardAnswer', messageId, answer: kind, calendarId: state.calendarId })

  function bodyParts(body: CardBody): Child[] {
    switch (body.mode) {
      case 'answer': {
        if (body.answered && !state.isChanging) {
          const [head = '', ...rest] = body.answered.split(' · ')
          const said = el('span', { class: 'said' }, el('b', {}, head))
          if (rest.length > 0) said.append(` · ${rest.join(' · ')}`)
          return [
            el(
              'div',
              { class: 'state' },
              icon('check'),
              said,
              button('change', labels.change, actions.change, [], 'btn sm'),
            ),
          ]
        }
        const { chosen, row } = calendarRow(body.form)
        return [
          body.note ? el('div', { class: 'note' }, body.note) : null,
          row,
          el(
            'div',
            { class: 'frow actions' },
            button('accepted', labels.accept, answer('accepted'), [icon('check')], 'btn pri'),
            button('tentative', labels.tentative, answer('tentative')),
            button('declined', labels.decline, answer('declined')),
            button(
              'find-time',
              labels.findTime,
              () => actions.ask({ type: 'cardFindTime', messageId }),
              [icon('search')],
            ),
          ),
          el('div', { class: 'route' }, chosen?.route ?? ''),
        ]
      }
      case 'save': {
        const { row } = calendarRow(body.form)
        return [
          row,
          el(
            'div',
            { class: 'frow actions' },
            button(
              'save',
              labels.save,
              () => actions.ask({ type: 'cardSave', messageId, calendarId: state.calendarId }),
              [],
              'btn pri',
            ),
          ),
          el('div', { class: 'route' }, body.hint),
        ]
      }
      case 'apply':
        return [
          el('div', { class: 'told' }, body.text),
          el(
            'div',
            { class: 'frow actions' },
            button('apply', body.action, () => actions.ask({ type: 'cardApply', messageId })),
          ),
        ]
      case 'note':
        return [el('div', { class: 'told' }, body.text)]
    }
  }

  /** Der Vermerk zur Herkunft; der genannte Teil steht fett */
  const sourceLine = ({ text, strong }: { text: string; strong: string }) => {
    const at = strong ? text.indexOf(strong) : -1
    if (at < 0) return el('div', { class: 'note' }, text)
    const rest = text.slice(at + strong.length)
    return el('div', { class: 'note' }, text.slice(0, at), el('b', {}, strong), rest)
  }

  const { day, verdict } = view
  return el(
    'div',
    { class: 'inv', 'aria-busy': String(isBusy) },
    el('h3', {}, icon('cal'), el('span', {}, view.title)),
    el(
      'div',
      { class: 'when' },
      el('span', {}, icon('clock'), view.when),
      view.place ? el('span', {}, icon('pin'), view.place) : null,
      el('span', {}, icon('user'), view.sender),
    ),
    view.source ? sourceLine(view.source) : null,
    ...view.notes.map((note) => el('div', { class: 'note' }, note)),
    day ? el('div', { class: 'daylabel' }, day.label) : null,
    day
      ? el(
          'div',
          { class: day.isBad ? 'strip bad' : 'strip' },
          ...day.blocks.map((block) =>
            colored(
              placed(el('div', { class: 'sb', title: block.tip }, block.title), block),
              block.color,
            ),
          ),
          day.frame ? placed(el('div', { class: 'sn' }), day.frame) : null,
        )
      : null,
    day ? el('div', { class: 'ticks' }, ...TICKS.map((tick) => el('span', {}, tick))) : null,
    verdict
      ? el(
          'div',
          { class: verdict.isBad ? 'verdict bad' : 'verdict ok' },
          verdict.text,
          verdict.aside ? el('span', { class: 'muted' }, ` · ${verdict.aside}`) : null,
        )
      : null,
    ...bodyParts(view.body),
    state.problem ? el('div', { class: 'problem', role: 'alert' }, state.problem) : null,
  )
}

const formOf = (card: Card): CardForm | null =>
  card.view.body.mode === 'answer' || card.view.body.mode === 'save' ? card.view.body.form : null

/**
 * Fragt das Hintergrundskript nach der Karte zur gezeigten Mail und setzt sie über den Text.
 * Liefert `null`, wenn die Mail keine Einladung hat.
 */
export async function showCard(
  doc: Document,
  send: Send,
): Promise<{ host: HTMLElement; root: ShadowRoot } | null> {
  if (doc.getElementById(HOST_ID) || !doc.body) return null
  const first = await send({ type: 'card' }).catch(() => null)
  if (!first || (!first.card && !first.notice) || doc.getElementById(HOST_ID)) return null

  const host = doc.createElement('div')
  host.id = HOST_ID
  // Geschlossen: Die Mail kommt weder an den Inhalt der Karte noch an ihre Knöpfe
  const root = host.attachShadow({ mode: 'closed' })
  const style = doc.createElement('style')
  style.textContent = styles
  const pane = doc.createElement('div')
  root.append(style, pane)

  if (!first.card) {
    // Statt der Karte eine ruhige Zeile, ohne Knöpfe und ohne Warnung (V150)
    const line = doc.createElement('div')
    line.className = 'quiet'
    line.textContent = first.notice
    pane.append(line)
    doc.body.prepend(host)
    return { host, root }
  }

  let state: State = {
    card: first.card,
    problem: first.problem,
    isBusy: false,
    isChanging: false,
    calendarId: formOf(first.card)?.calendarId ?? '',
  }
  const draw = () => pane.replaceChildren(cardElement(doc, state, actions))
  /** Die Wahl des Kalenders bleibt über eine Antwort hinweg, solange die Karte sie noch anbietet */
  const kept = (card: Card): string => {
    const form = formOf(card)
    if (!form) return ''
    const isOffered = !form.isLocked && form.calendars.some(({ id }) => id === state.calendarId)
    return isOffered ? state.calendarId : form.calendarId
  }
  const actions: Actions = {
    choose(calendarId) {
      state = { ...state, calendarId }
      draw()
    },
    change() {
      state = { ...state, isChanging: true, problem: '' }
      draw()
      root.querySelector<HTMLElement>('.actions button')?.focus()
    },
    ask(request) {
      if (state.isBusy) return
      state = { ...state, isBusy: true, problem: '' }
      draw()
      send(request)
        .then(
          ({ card, problem }) => {
            if (!card) {
              host.remove()
              return
            }
            state = {
              card,
              problem,
              isBusy: false,
              // Ging das Ändern der Antwort schief, bleiben die drei Knöpfe stehen
              isChanging: state.isChanging && problem !== '',
              calendarId: kept(card),
            }
          },
          (error: unknown) => {
            const problem = error instanceof Error ? error.message : String(error)
            state = { ...state, isBusy: false, problem }
          },
        )
        .then(() => {
          if (!host.isConnected) return
          draw()
          root.querySelector<HTMLElement>('button:not(:disabled)')?.focus()
        })
    },
  }
  draw()
  doc.body.prepend(host)
  return { host, root }
}
