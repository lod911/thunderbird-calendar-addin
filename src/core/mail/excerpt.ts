// Mailverweis und Auszug (V39, V72, V136, V137): was von einer Mail am Eintrag steht.
import { decodeWaiting, encodeWaiting } from '../assign/waiting'
import type { Calendar, Item, ItemChanges, MailExcerpt, MailLink } from '../calendar/types'
import { formatDateLong, formatTime, type Translate } from '../format/format'

/** Eine Mail, wie Thunderbird sie liefert */
export interface MailSource {
  /** Message-ID ohne spitze Klammern */
  messageId: string
  subject: string
  from: string
  sentMs: number
  /** Der Text der Mail, ohne Formatierung */
  text: string
  attachments: string[]
}

/** Was von der Mail gespeichert wird: ganzer Text, nur Kopfdaten, nur der Verweis */
export const EXCERPT_LEVELS = ['full', 'headers', 'link'] as const
export type ExcerptLevel = (typeof EXCERPT_LEVELS)[number]
export type ExcerptLevels = Record<string, ExcerptLevel>

/** Unter diesen Schlüsseln stehen die Namen der Stufen in `_locales` */
export const EXCERPT_LEVEL_LABELS: Record<ExcerptLevel, string> = {
  full: 'excerptLevelFull',
  headers: 'excerptLevelHeaders',
  link: 'excerptLevelLink',
}

export const MAX_EXCERPT_LENGTH = 10_000

/** So liegen Verweis und Auszug am Eintrag in Thunderbird (`X-LINUS-MAIL-ID`, `-EXCERPT`) */
export interface StoredMail {
  mailId: string
  mailExcerpt: string
}
/** «wartet auf …» liegt als eine kodierte Zeile am Eintrag (`X-LINUS-WAITING`); leer: wartet nicht */
export interface StoredWaiting {
  waiting: string
}
export type StoredItem = Omit<Item, 'mail' | 'waiting'> & StoredMail & StoredWaiting
export type StoredChanges = Omit<ItemChanges, 'mail' | 'waiting'> &
  Partial<StoredMail & StoredWaiting>

/** Als Kalender auf einem Server gilt jeder, den Thunderbird nicht lokal speichert (V137) */
export const isServerCalendar = (calendar: Calendar): boolean => calendar.type !== 'storage'

/** Die Stufe für einen Eintrag in diesem Kalender; `ask`: Beim ersten Mal wird gefragt (V72) */
export function excerptChoice(
  calendar: Calendar | undefined,
  levels: ExcerptLevels,
): ExcerptLevel | 'ask' {
  if (!calendar || !isServerCalendar(calendar)) return 'full'
  return levels[calendar.id] ?? 'ask'
}

const tidyText = (text: string): string =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

/** Verweis und ganzer Auszug einer Mail; ein sehr langer Text wird gekürzt und sagt es */
export function mailLinkOf(mail: MailSource, t: Translate): MailLink {
  const text = tidyText(mail.text)
  return {
    messageId: mail.messageId,
    excerpt: {
      from: mail.from,
      sentMs: mail.sentMs,
      subject: mail.subject,
      text:
        text.length > MAX_EXCERPT_LENGTH
          ? `${text.slice(0, MAX_EXCERPT_LENGTH)}\n${t('mailExcerptCut')}`
          : text,
      attachments: mail.attachments,
    },
  }
}

/** Was in dieser Stufe gespeichert wird */
export function atLevel(link: MailLink, level: ExcerptLevel): MailLink {
  if (!link.excerpt || level === 'full') return link
  if (level === 'link') return { messageId: link.messageId, excerpt: null }
  return { ...link, excerpt: { ...link.excerpt, text: '', attachments: [] } }
}

// ── Ablage am Eintrag ───────────────────────────────────────────────────────────────────────

const isExcerpt = (value: unknown): value is MailExcerpt => {
  if (typeof value !== 'object' || value === null) return false
  const { from, sentMs, subject, text, attachments } = value as Record<string, unknown>
  return (
    typeof from === 'string' &&
    typeof sentMs === 'number' &&
    typeof subject === 'string' &&
    typeof text === 'string' &&
    Array.isArray(attachments) &&
    attachments.every((name) => typeof name === 'string')
  )
}

/** Der Auszug reist prozentkodiert: Zeilenumbrüche, Kommas und Strichpunkte zerlegten ihn sonst */
export const encodeMail = (mail: MailLink | null): StoredMail => ({
  mailId: mail?.messageId ?? '',
  mailExcerpt: mail?.excerpt ? encodeURIComponent(JSON.stringify(mail.excerpt)) : '',
})

export function decodeMail({ mailId, mailExcerpt }: StoredMail): MailLink | null {
  if (!mailId) return null
  let excerpt: MailExcerpt | null = null
  try {
    const value: unknown = mailExcerpt ? JSON.parse(decodeURIComponent(mailExcerpt)) : null
    if (isExcerpt(value)) excerpt = value
  } catch {
    // Unlesbar: Es bleibt beim Verweis
  }
  return { messageId: mailId, excerpt }
}

/** Der Absender für die Anzeige; gespeichert bleibt er samt Adresse */
export function senderName(from: string): string {
  const name = from.replace(/<[^>]*>/g, '').replace(/^[\s"']+|[\s"']+$/g, '')
  return name || from.replace(/[<>]/g, '').trim()
}

// ── Der Auszug in der Beschreibung ──────────────────────────────────────────────────────────

const HTML_START = '<div class="linus-mail">'
const marker = (t: Translate) => `--- ${t('mailExcerptTitle')} ---`

/** Kopf, Absätze des Textes, Zeile zu den Anhängen */
function blockParts(excerpt: MailExcerpt, t: Translate): string[][] {
  const head = [
    marker(t),
    excerpt.subject,
    `${excerpt.from} · ${formatDateLong(excerpt.sentMs)}, ${formatTime(excerpt.sentMs)}`,
  ]
  const paragraphs = excerpt.text
    ? excerpt.text.split(/\n{2,}/).map((part) => part.split('\n'))
    : []
  const names = excerpt.attachments.join(', ')
  const kept = excerpt.attachments.length > 1 ? 'mailAttachmentsKept' : 'mailAttachmentKept'
  return [head, ...paragraphs, ...(names ? [[t(kept, names)]] : [])]
}

const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const blockText = (parts: string[][]): string => parts.map((lines) => lines.join('\n')).join('\n\n')
const blockHtml = (parts: string[][]): string =>
  `${HTML_START}${parts.map((lines) => `<p>${lines.map(escapeHtml).join('<br>')}</p>`).join('')}</div>`

/**
 * Macht aus einem Änderungsauftrag, was Thunderbird speichert. Der Auszug steht doppelt am
 * Eintrag: als Angabe für Linus-Kalender und als Text am Ende der Beschreibung, damit ihn jedes
 * Gerät und jede eingeladene Person lesen kann (Schlüsselentscheidung 4 und 11).
 */
export function changesToStored(changes: ItemChanges, t: Translate): StoredChanges {
  const { waiting, mail, ...rest } = changes
  const stored: StoredChanges = { ...rest }
  if ('waiting' in changes) stored.waiting = encodeWaiting(waiting ?? null)
  if (!('mail' in changes)) return stored
  Object.assign(stored, encodeMail(mail ?? null))
  if (!mail?.excerpt) return stored
  const parts = blockParts(mail.excerpt, t)
  if (rest.descriptionHtml !== undefined) {
    stored.descriptionHtml = rest.descriptionHtml + blockHtml(parts)
  } else if (rest.descriptionText !== undefined) {
    stored.descriptionText = [rest.descriptionText, blockText(parts)].filter(Boolean).join('\n\n')
  } else {
    throw new Error('Ein Auszug der Mail braucht die Beschreibung im selben Auftrag')
  }
  return stored
}

function noteText(text: string, t: Translate): string {
  const at = text.lastIndexOf(marker(t))
  return at < 0 || (at > 0 && text[at - 1] !== '\n') ? text : text.slice(0, at).trimEnd()
}

/**
 * Zu reinem Text erzeugt Thunderbird die formatierte Fassung selbst (Zeilen mit `<br>`); der
 * Auszug steht dann ohne eigenen Abschnitt darin und beginnt bei seiner ersten Zeile.
 */
function noteHtml(html: string, t: Translate): string {
  const at = html.lastIndexOf(HTML_START)
  if (at >= 0) return html.slice(0, at)
  const generated = html.lastIndexOf(marker(t))
  return generated < 0 ? html : html.slice(0, generated).replace(/(\s|<br\s*\/?>)+$/, '')
}

/** Macht aus dem Gespeicherten den Eintrag: Die Beschreibung ist wieder nur die eigene Notiz */
export function itemFromStored(stored: StoredItem, t: Translate): Item {
  const { mailId, mailExcerpt, waiting: storedWaiting, ...rest } = stored
  const item = { ...rest, waiting: decodeWaiting(storedWaiting ?? '') }
  const mail = decodeMail({ mailId, mailExcerpt })
  if (!mail?.excerpt) return { ...item, mail }
  return {
    ...item,
    descriptionText: noteText(item.descriptionText, t),
    descriptionHtml: noteHtml(item.descriptionHtml, t),
    mail,
  }
}
