// Frage vor dem Speichern: Umfang bei Serien, Mitteilung an Eingeladene. Immer nur ein Dialog.
import { useEffect, useRef } from 'preact/hooks'
import type { SeriesScope } from '../../core/calendar/types'
import { describeWhen } from '../../core/format/format'
import { itemKey } from '../../core/view-cache/view-cache'
import type { Answer, Question } from '../../core/write/question'
import { t } from '../app-context'
import { useDraggable } from './drag-dialog'

interface Props {
  question: Question
  /** `null`: abgebrochen, nichts wird gespeichert */
  onAnswer(answer: Answer | null): void
}

interface Choice {
  id: string
  label: string
  answer: Answer | null
}

const WHAT = {
  change: 'askWhatChange',
  delete: 'askWhatDelete',
  create: 'askWhatCreate',
  keep: 'askWhatDelete',
} as const

/** Eine Frage für mehrere verknüpfte Termine auf einmal */
function groupTexts(question: Question, eventCount: number) {
  const { operation, notify, guestCount, calendarName, serverAnyway } = question
  if (notify === 'server') {
    return {
      title: t('askServerTitle'),
      text: t('askGroupServer', calendarName, eventCount, guestCount),
    }
  }
  const anyway = serverAnyway ? ` ${t('askServerAnyway', serverAnyway)}` : ''
  const keys = {
    change: ['askGroupChangeTitle', 'askGroupChange'],
    delete: ['askGroupDeleteTitle', 'askGroupDelete'],
    create: ['askGroupCreateTitle', 'askGroupCreate'],
    keep: ['askNotifyTitle', 'askGroupKeep'],
  } as const
  const [title, text] = keys[operation]
  return { title: t(title, eventCount), text: t(text, guestCount) + anyway }
}

function texts(question: Question) {
  const { operation, notify, title, guestCount, calendarName, eventCount, linked } = question
  const one = guestCount === 1 ? 'One' : ''
  if (linked) {
    return {
      title: t('askLinkedTitle'),
      text:
        operation === 'delete'
          ? t('askLinkedDelete', title, describeWhen(linked.own, t))
          : t('askLinkedText', linked.others.length),
    }
  }
  if (eventCount || (operation === 'keep' && notify === 'ask')) {
    return groupTexts(question, eventCount ?? 1)
  }
  if (notify === 'server') {
    return {
      title: t('askServerTitle'),
      text: t(`askServerText${one}`, calendarName, guestCount, t(WHAT[operation])),
    }
  }
  if (notify === 'decline') {
    return { title: t('askDeclineTitle'), text: t('askDeclineText', title) }
  }
  if (notify === 'ask') {
    const key = {
      change: 'askNotifyChange',
      delete: 'askNotifyDelete',
      create: 'askNotifyCreate',
      keep: 'askNotifyDelete',
    }
    return { title: t('askNotifyTitle'), text: t(`${key[operation]}${one}`, title, guestCount) }
  }
  return {
    title: t('askSeriesTitle'),
    text: t(operation === 'delete' ? 'askSeriesDelete' : 'askSeriesChange'),
  }
}

/** Die Knöpfe von links nach rechts; der letzte ist der hervorgehobene und hat den Fokus */
function choices({ notify, linked }: Question): Choice[] {
  const cancel: Choice = { id: 'cancel', label: t('buttonCancel'), answer: null }
  if (linked) {
    const count = linked.others.length + 1
    return [
      cancel,
      { id: 'linked', label: t('linkedAll', count), answer: { allLinked: true } },
      { id: 'this', label: t('linkedThis'), answer: {} },
    ]
  }
  if (notify === 'server') return [cancel, { id: 'save', label: t('buttonSave'), answer: {} }]
  if (notify) {
    return [
      cancel,
      { id: 'silent', label: t('buttonSilent'), answer: { notify: false } },
      { id: 'notify', label: t('buttonNotify'), answer: { notify: true } },
    ]
  }
  return [
    cancel,
    { id: 'all', label: t('scopeAll'), answer: { scope: 'all' } },
    { id: 'this', label: t('scopeThis'), answer: { scope: 'this' } },
  ]
}

const FOCUSABLE = 'button, input'

export function AskDialog({ question, onAnswer }: Props) {
  const dialog = useRef<HTMLDivElement>(null)
  const primary = useRef<HTMLButtonElement>(null)
  const { title, text } = texts(question)
  const buttons = choices(question)
  /** Serie und Mitteilung zusammen: oben der Umfang als Auswahl, unten die Knöpfe zur Mitteilung */
  const withScopeChoice = question.askScope && question.notify !== null

  useDraggable(dialog)
  useEffect(() => {
    const before = document.activeElement
    primary.current?.focus()
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus()
    }
  }, [])

  const answer = (choice: Choice) =>
    onAnswer(
      choice.answer && withScopeChoice ? { ...choice.answer, scope: chosenScope() } : choice.answer,
    )
  /** Gelesen wird beim Klick auf einen Knopf, was dann angewählt ist */
  const chosenScope = (): SeriesScope =>
    dialog.current?.querySelector<HTMLInputElement>('input[name="scope"]:checked')?.value === 'all'
      ? 'all'
      : 'this'

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onAnswer(null)
      return
    }
    if (event.key !== 'Tab') return
    // Der Fokus bleibt im Dialog
    const items = [...(dialog.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])]
    const [first, last] = [items[0], items.at(-1)]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first?.focus()
    }
  }

  return (
    <div
      class="scrim"
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onAnswer(null)
      }}
    >
      <div
        class="dlg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ask-title"
        aria-describedby={question.linked ? 'ask-text ask-linked' : 'ask-text'}
        ref={dialog}
        onKeyDown={onKeyDown}
      >
        <h2 id="ask-title">{title}</h2>
        <p id="ask-text">{text}</p>
        {question.linked && (
          <div class="lkothers" id="ask-linked">
            <span class="lb">{t('askLinkedOthers')}</span>
            <ul class="lktimes">
              {question.linked.others.map((other) => (
                <li key={itemKey(other)}>{describeWhen(other, t)}</li>
              ))}
            </ul>
          </div>
        )}
        {withScopeChoice && (
          <div class="opts" role="radiogroup" aria-label={t('askSeriesTitle')}>
            {(['this', 'all'] as const).map((value) => (
              <label key={value}>
                <input type="radio" name="scope" value={value} defaultChecked={value === 'this'} />
                {t(value === 'this' ? 'scopeThis' : 'scopeAll')}
              </label>
            ))}
          </div>
        )}
        <div class="acts">
          {buttons.map((choice, index) => {
            const isPrimary = index === buttons.length - 1
            return (
              <button
                key={choice.id}
                type="button"
                class={`btn${isPrimary ? ' pri' : ''}`}
                data-answer={choice.id}
                ref={isPrimary ? primary : undefined}
                onClick={() => answer(choice)}
              >
                {choice.label}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
