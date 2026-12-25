// «Aufgabe zuweisen» im seitlichen Feld: der Abschnitt, der Dialog und «wartet auf …» (V170, V172).
import { useRef, useState } from 'preact/hooks'
import { isWaiting, lostRepeat, parseRecipients, waitingSince } from '../../core/assign/assign'
import { ASSIGN_FORMS, type AssignForm, type Item } from '../../core/calendar/types'
import { mailProblem } from '../../core/mail/outcome'
import { t, useApp } from '../app-context'
import { useDialog } from '../feedback/use-dialog'
import { Icon } from '../icons'

interface SectionProps {
  item: Item
  /** Am Entwurf ist etwas geändert: Zugewiesen würde der alte Stand */
  isUnsaved: boolean
  onAssign(): void
  /** «Antwort erhalten»: beendet «wartet auf …» */
  onAnswered(): void
}

/** Der Abschnitt «Zuweisen» einer gespeicherten Aufgabe */
export function AssignSection({ item, isUnsaved, onAssign, onAnswered }: SectionProps) {
  /** «Aufgabe zuweisen …» wurde gedrückt, obwohl noch nicht gespeichert ist */
  const [isBlocked, setBlocked] = useState(false)
  return (
    <div class="fld" data-section="assign">
      <span class="lb">{t('assignSection')}</span>
      {isWaiting(item) && (
        <div class="dayp waitp" role="status">
          <Icon name="wait" />
          <span class="txt" data-note="waiting">
            {waitingSince(item.waiting, t)}
          </span>
          <button type="button" class="btn sm" data-act="answered" onClick={onAnswered}>
            <Icon name="check" />
            {t('waitingAnswered')}
          </button>
        </div>
      )}
      <div class="frow">
        <button
          type="button"
          class="btn sm"
          data-act="assign"
          aria-haspopup="dialog"
          onClick={() => (isUnsaved ? setBlocked(true) : onAssign())}
        >
          <Icon name="fwd" />
          {t('assignButton')}
        </button>
      </div>
      {isBlocked && isUnsaved && (
        <span class="muted small" data-note="assign-unsaved" role="status">
          {t('assignSaveFirst')}
        </span>
      )}
    </div>
  )
}

const FORM_LABELS: Record<AssignForm, string> = {
  ics: 'assignFormIcs',
  outlook: 'assignFormOutlook',
}

interface DialogProps {
  item: Item
  onClose(): void
}

/** Fragt Empfänger und Form; «Mail öffnen» stellt Thunderbirds Fenster zum Verfassen bereit */
export function AssignDialog({ item, onClose }: DialogProps) {
  const { mail } = useApp()
  const dialog = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [to, setTo] = useState('')
  const [form, setForm] = useState<AssignForm>('ics')
  /** `isInput`: Der Fehler steckt in den Adressen, nicht im Öffnen der Mail */
  const [error, setError] = useState<{ text: string; isInput: boolean } | null>(null)
  const [isBusy, setBusy] = useState(false)
  const onKeyDown = useDialog(dialog, onClose, input)
  const lost = lostRepeat(item, form, t)

  async function open() {
    if (isBusy) return
    const { list, invalid } = parseRecipients(to)
    const wrong = invalid.length > 0 ? t('assignInvalid', invalid.join(', ')) : null
    const missing = list.length === 0 ? t('assignEmpty') : null
    if (wrong ?? missing) {
      setError({ text: wrong ?? missing ?? '', isInput: true })
      input.current?.focus()
      return
    }
    setBusy(true)
    const problem = mailProblem('assign', await mail.assign(item, { to: list, form }), t)
    setBusy(false)
    if (problem === null) onClose()
    else setError({ text: problem, isInput: false })
  }

  return (
    <div
      class="scrim"
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        class="dlg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="assign-title"
        ref={dialog}
        onKeyDown={onKeyDown}
      >
        <h2 id="assign-title">{t('assignTitle')}</h2>
        <p class="muted" data-note="assign-task">
          {item.title}
        </p>
        <div class="fld">
          <label for="assign-to">{t('assignTo')}</label>
          <input
            ref={input}
            id="assign-to"
            type="text"
            autocomplete="off"
            spellcheck={false}
            aria-invalid={error?.isInput ?? false}
            aria-describedby={error ? 'assign-error' : undefined}
            value={to}
            onInput={(event) => {
              setTo((event.target as HTMLInputElement).value)
              setError(null)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void open()
            }}
          />
          {error && (
            <span class="err" id="assign-error" data-note="assign-error" role="alert">
              {error.text}
            </span>
          )}
        </div>
        <span class="lb" id="assign-form">
          {t('assignForm')}
        </span>
        <div class="opts" role="radiogroup" aria-labelledby="assign-form">
          {ASSIGN_FORMS.map((value) => (
            <label key={value}>
              <input
                type="radio"
                name="form"
                value={value}
                checked={form === value}
                onChange={() => setForm(value)}
              />
              {t(FORM_LABELS[value])}
            </label>
          ))}
        </div>
        {lost && (
          <p class="muted small" data-note="assign-repeat" role="status">
            {lost}
          </p>
        )}
        <div class="acts">
          <button type="button" class="btn" data-answer="cancel" onClick={onClose}>
            {t('buttonCancel')}
          </button>
          <button type="button" class="btn pri" data-answer="open" onClick={() => void open()}>
            <Icon name="mail" />
            {t('assignOpen')}
          </button>
        </div>
      </div>
    </div>
  )
}
