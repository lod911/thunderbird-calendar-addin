// Unter der Liste der Vorschläge: Tabelle oder Liste, Einfügen in eine Mail, Kopieren, Vorschau.
import { useEffect, useRef, useState } from 'preact/hooks'
import { replySubject } from '../../core/find-time/request'
import type { Slot } from '../../core/find-time/slots'
import {
  hasTimes,
  type MailTable,
  rowLine,
  type TableOptions,
  tableHtml,
  tableRows,
  tableText,
} from '../../core/find-time/table'
import { mailProblem } from '../../core/mail/outcome'
import { findOutputChoices } from '../../core/settings/options'
import type { FindTimeOutput } from '../../core/settings/settings'
import { t, useApp } from '../app-context'
import { Icon } from '../icons'
import type { FindState } from './FindArea'

interface Props {
  slots: Slot[]
  reply: FindState['reply']
  editor: FindState['editor']
  output: FindTimeOutput
  onOutput(output: FindTimeOutput): void
  /** Die Mail im Linus-Editor ist nicht mehr offen */
  onEditorGone(): void
}

/** So lange steht «Kopiert» auf dem Knopf */
const COPIED_MS = 2000

const INSERT_LABELS: Record<FindTimeOutput, Record<'new' | 'reply' | 'editor', string>> = {
  table: { new: 'findInsertNew', reply: 'findInsertReply', editor: 'findInsertEditor' },
  list: { new: 'findInsertNewList', reply: 'findInsertReplyList', editor: 'findInsertEditorList' },
}

/** Formatiert für Confluence und Mails, als Text für WhatsApp und andere, die nur Text nehmen */
const copyRich = ({ html, text }: MailTable): Promise<void> =>
  navigator.clipboard.write([
    new ClipboardItem({
      'text/html': new Blob([html], { type: 'text/html' }),
      'text/plain': new Blob([text], { type: 'text/plain' }),
    }),
  ])

export function ProposalDraft({ slots, reply, editor, output, onOutput, onEditorGone }: Props) {
  const { settings, mail } = useApp()
  const dateFormat = settings.findTimeDateFormat
  const [problem, setProblem] = useState<{ text: string; isGone: boolean } | null>(null)
  const [isCopied, setCopied] = useState(false)
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  // Was sich seither geändert hat, ist nicht kopiert
  useEffect(() => {
    setCopied(false)
    return () => clearTimeout(copiedTimer.current)
  }, [slots, output, dateFormat])

  const render = (options: TableOptions): MailTable => ({
    html: tableHtml(slots, dateFormat, t, { output, ...options }),
    text: tableText(slots, dateFormat, t, { output, ...options }),
  })
  // Öffnet Thunderbirds Fenster zum Verfassen; gesendet wird nur, was der User dort abschickt
  const insert = () => {
    const table = render({})
    if (editor) {
      void mail.insertTable(editor.windowId, table).then((outcome) => {
        const isGone = outcome.status === 'gone'
        const text = isGone ? t('findEditorGone') : mailProblem('compose', outcome, t)
        setProblem(text === null ? null : { text, isGone })
        // Ohne offene Mail bleibt der Weg in eine neue; die Vorschläge bleiben stehen
        if (isGone) onEditorGone()
      })
      return
    }
    const kind = reply ? 'reply' : 'compose'
    const going = reply ? mail.replyWithTable(reply.messageId, table) : mail.composeTable(table)
    void going.then((outcome) => {
      const text = mailProblem(kind, outcome, t)
      setProblem(text === null ? null : { text, isGone: outcome.status === 'gone' })
    })
  }
  const copy = async () => {
    clearTimeout(copiedTimer.current)
    try {
      await copyRich(render({ withIntro: false }))
      setProblem(null)
      setCopied(true)
      copiedTimer.current = setTimeout(() => setCopied(false), COPIED_MS)
    } catch (error) {
      console.error('[Linus-Kalender] Kopieren fehlgeschlagen', error)
      setCopied(false)
      setProblem({ text: t('findCopyFailed'), isGone: false })
    }
  }

  const rows = tableRows(slots, dateFormat, t)
  const withTimes = hasTimes(rows)
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: Knopfgruppe, kein Formular */}
      <div class="seg" role="group" data-act="output" aria-label={t('findOutputLabel')}>
        {findOutputChoices(t).map(({ value, label }) => (
          <button
            key={value}
            type="button"
            data-output={value}
            aria-pressed={value === output}
            onClick={() => onOutput(value)}
          >
            <Icon name={value} />
            {label}
          </button>
        ))}
      </div>
      <button type="button" class="btn pri" data-act="insert" onClick={insert}>
        <Icon name={output} />
        {t(INSERT_LABELS[output][editor ? 'editor' : reply ? 'reply' : 'new'])}
      </button>
      {problem && (
        <span class="muted" data-note={problem.isGone ? 'mail-gone' : 'mail-problem'}>
          {problem.text}
        </span>
      )}
      <div class="draft">
        <div class="dh2">
          <span class="muted">
            {editor
              ? t('findPreviewEditor', editor.subject.trim() || t('mailNoSubject'))
              : reply
                ? t('findPreviewReply', reply.sender, replySubject(reply.subject))
                : t('findPreviewNew')}
          </span>
          <button
            type="button"
            class="btn sm"
            data-act="copy"
            aria-live="polite"
            onClick={() => void copy()}
          >
            <Icon name={isCopied ? 'check' : 'copy'} />
            {t(isCopied ? 'findCopied' : 'findCopy')}
          </button>
        </div>
        <p>{t('findTableIntro')}</p>
        {output === 'list' ? (
          <ul>
            {rows.map((row) => (
              <li key={rowLine(row)}>{rowLine(row)}</li>
            ))}
          </ul>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{t('findTableDate')}</th>
                {withTimes && <th>{t('findTableTime')}</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={rowLine(row)}>
                  <td>{row.date}</td>
                  {withTimes && <td>{row.time}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p class="muted fmt">{t('findFormatHint')}</p>
    </>
  )
}
