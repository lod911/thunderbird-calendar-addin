// Was das seitliche Feld zu einer Mail zeigt (V39): die Funde im Mailtext, den Auszug, die
// Nachfrage, was in einem Kalender auf einem Server gespeichert wird (V72).
import { useRef, useState } from 'preact/hooks'
import type { MailLink } from '../../core/calendar/types'
import { findReason } from '../../core/detect/detect'
import { formatDateLong, formatMinutes, formatTime } from '../../core/format/format'
import {
  atLevel,
  EXCERPT_LEVEL_LABELS,
  EXCERPT_LEVELS,
  type ExcerptLevel,
  senderName,
} from '../../core/mail/excerpt'
import { findLabel } from '../../core/mail/mail-draft'
import { type MailActionKind, mailProblem } from '../../core/mail/outcome'
import type { Draft, DraftContext } from '../../core/panel/draft'
import { t, useApp } from '../app-context'
import { useDialog } from '../feedback/use-dialog'
import { Icon } from '../icons'
import type { PanelMail } from './panel-context'

/**
 * «Mail öffnen», «Mail im Ordner anzeigen», «Antworten», «Weiterleiten»: führt aus und merkt sich den Satz, der danach
 * dasteht, falls es nicht ging (V142).
 */
export function useMailAction(messageId: string) {
  const { mail } = useApp()
  const [problem, setProblem] = useState<{ text: string; isGone: boolean } | null>(null)
  const run = (kind: Exclude<MailActionKind, 'compose' | 'assign'>) => () =>
    void mail[kind](messageId).then((outcome) => {
      const text = mailProblem(kind, outcome, t)
      setProblem(text === null ? null : { text, isGone: outcome.status === 'gone' })
    })
  const note = problem && (
    <span class="muted" data-note={problem.isGone ? 'mail-gone' : 'mail-problem'}>
      {problem.text}
    </span>
  )
  return { run, note }
}

interface FindsProps {
  mail: PanelMail
  draft: Draft
  context: DraftContext
  onChoose(index: number): void
}

/** «Im Mailtext gefunden (Vorschlag, bitte prüfen)» oder der Satz, dass der Standard gilt */
export function MailFinds({ mail, draft, context, onChoose }: FindsProps) {
  if (mail.finds.length === 0) {
    const { newTaskStart, newEventStart } = context.settings
    const standard = draft.type === 'task' ? newTaskStart : newEventStart
    return (
      <div class="dayp" data-part="finds">
        {t('mailNoFind', standard === 'allDay' ? t('mailStandardAllDay') : formatMinutes(standard))}
      </div>
    )
  }
  return (
    <div class="fld" data-part="finds">
      <span class="lb">{t('mailFindsTitle')}</span>
      <div class="finds">
        {mail.finds.map((find, index) => (
          <button
            key={`${find.index}/${find.dayMs}`}
            type="button"
            class={`find${find.isWeak ? ' weak' : ''}`}
            aria-pressed={index === mail.chosen}
            onClick={() => onChoose(index)}
          >
            <b>{findLabel(find, draft, context)}</b>{' '}
            <span class="muted">· {findReason(find, t)}</span>
            <q>
              {find.quote.before}
              <mark>{find.quote.match}</mark>
              {find.quote.after}
            </q>
          </button>
        ))}
      </div>
    </div>
  )
}

interface SectionProps {
  draft: Draft
  /** Die Mail, aus der der Entwurf eben entsteht; `null` bei einem bestehenden Eintrag */
  source: MailLink | null
  /** Was im gewählten Kalender gespeichert wird; `ask`: Das Feld fragt beim Speichern */
  level: ExcerptLevel | 'ask'
  isLocked: boolean
  onChange(mail: MailLink): void
}

/** Der Block «Auszug der Mail», oder der Satz, dass nur der Verweis gespeichert wird */
export function MailSection({ draft, source, level, isLocked, onChange }: SectionProps) {
  const link = draft.mail
  const action = useMailAction(link?.messageId ?? '')
  if (!link) return null
  const kept = draft.item?.mail ?? null
  // Ein neuer Eintrag zeigt schon, was die Einstellung des Kalenders übrig lässt
  const shown = source ? atLevel(link, level === 'ask' ? 'full' : level) : link
  const restorable = source?.excerpt ? source : kept?.excerpt ? kept : null
  const wasRemoved = link.excerpt === null
  const { excerpt } = shown

  const openButton = (
    <>
      <button type="button" class="btn sm" data-act="mail-open" onClick={action.run('open')}>
        <Icon name="mail" />
        {t('mailOpen')}
      </button>
      <button type="button" class="btn sm" data-act="mail-show" onClick={action.run('show')}>
        <Icon name="folder" />
        {t('mailShow')}
      </button>
      {action.note}
    </>
  )

  if (!excerpt) {
    const isStored = kept !== null && kept.excerpt === null && wasRemoved
    return (
      <div class="dayp maillink" data-part="mail-link">
        <span class="txt">{t(isStored ? 'mailLinkOnlyIs' : 'mailLinkOnlyWillBe')}</span>
        <div class="frow">
          {openButton}
          {wasRemoved && restorable && !isLocked && (
            <button
              type="button"
              class="btn sm"
              data-act="excerpt-restore"
              onClick={() => onChange(restorable)}
            >
              {t('mailExcerptRestore')}
            </button>
          )}
        </div>
      </div>
    )
  }

  const names = excerpt.attachments.join(', ')
  const hasGuests = draft.type === 'event' && draft.attendees.trim() !== ''
  return (
    <details class="exc" open>
      <summary>
        <Icon name="mail" />
        <b>{t('mailExcerptTitle')}</b>
        {hasGuests && <span class="badge">{t('mailExcerptToAttendees')}</span>}
      </summary>
      <div class="xb">
        <div class="xh" title={excerpt.from}>
          <b>{excerpt.subject}</b>
          {` · ${senderName(excerpt.from)} · ${formatDateLong(excerpt.sentMs)}, ${formatTime(excerpt.sentMs)}`}
        </div>
        {excerpt.text ? (
          <div class="xq">{excerpt.text}</div>
        ) : (
          source &&
          level === 'headers' && (
            <div class="muted xn" data-note="headers-only">
              {t('mailHeadersOnly')}
            </div>
          )
        )}
        <div class="frow">
          {openButton}
          {!isLocked && (
            <button
              type="button"
              class="btn sm"
              data-act="excerpt-remove"
              onClick={() => onChange({ messageId: link.messageId, excerpt: null })}
            >
              {t('mailExcerptRemove')}
            </button>
          )}
          {names && (
            <span class="muted" data-note="attachments">
              <Icon name="clip" />
              {t(excerpt.attachments.length > 1 ? 'mailStayInMail' : 'mailStaysInMail', names)}
            </span>
          )}
        </div>
      </div>
    </details>
  )
}

/** Die Mail eines Eintrags nur zum Lesen: in der Erinnerung und im Bereich Heute */
export function MailQuote({ link }: { link: MailLink }) {
  const action = useMailAction(link.messageId)
  const { excerpt } = link
  return (
    <div class="mq" data-part="mail">
      {excerpt && (
        <div class="xh" title={excerpt.from}>
          <b>{excerpt.subject}</b>
          {` · ${senderName(excerpt.from)} · ${formatDateLong(excerpt.sentMs)}, ${formatTime(excerpt.sentMs)}`}
        </div>
      )}
      {excerpt?.text && <div class="xq">{excerpt.text}</div>}
      <div class="frow">
        <button type="button" class="btn sm" data-act="mail-open" onClick={action.run('open')}>
          <Icon name="mail" />
          {t('mailOpen')}
        </button>
        <button type="button" class="btn sm" data-act="mail-show" onClick={action.run('show')}>
          <Icon name="folder" />
          {t('mailShow')}
        </button>
        {action.note}
      </div>
    </div>
  )
}

interface DialogProps {
  calendarName: string
  /** `null`: abgebrochen, es wird nichts gespeichert */
  onAnswer(level: ExcerptLevel | null): void
}

export const excerptLevelLabel = (level: ExcerptLevel): string => t(EXCERPT_LEVEL_LABELS[level])

/** Beim ersten Eintrag aus einer Mail in einen Kalender auf einem Server (V72) */
export function ExcerptDialog({ calendarName, onAnswer }: DialogProps) {
  const dialog = useRef<HTMLDivElement>(null)
  const primary = useRef<HTMLButtonElement>(null)
  const onKeyDown = useDialog(dialog, () => onAnswer(null), primary)
  const chosen = (): ExcerptLevel => {
    const value = dialog.current?.querySelector<HTMLInputElement>('input[name="level"]:checked')
    return EXCERPT_LEVELS.find((level) => level === value?.value) ?? 'full'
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
        aria-labelledby="excerpt-title"
        aria-describedby="excerpt-text"
        ref={dialog}
        onKeyDown={onKeyDown}
      >
        <h2 id="excerpt-title">{t('excerptAskTitle', calendarName)}</h2>
        <p id="excerpt-text">{t('excerptAskText')}</p>
        <div class="opts" role="radiogroup" aria-labelledby="excerpt-text">
          {EXCERPT_LEVELS.map((level) => (
            <label key={level}>
              <input type="radio" name="level" value={level} defaultChecked={level === 'full'} />
              {excerptLevelLabel(level)}
            </label>
          ))}
        </div>
        <p class="muted small">{t('excerptAskHint')}</p>
        <div class="acts">
          <button type="button" class="btn" data-answer="cancel" onClick={() => onAnswer(null)}>
            {t('buttonCancel')}
          </button>
          <button
            type="button"
            class="btn pri"
            data-answer="remember"
            ref={primary}
            onClick={() => onAnswer(chosen())}
          >
            {t('excerptAskRemember')}
          </button>
        </div>
      </div>
    </div>
  )
}
