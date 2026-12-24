// Aus einer Mail wird ein Entwurf fürs seitliche Feld (V39): Titel, bester Fund, Ort, Auszug.
import type { ItemType } from '../calendar/types'
import { bestFind, detectDates, type Find } from '../detect/detect'
import { detectPlace } from '../detect/place'
import { formatDateLong, formatTime, type Translate } from '../format/format'
import { type Draft, type DraftContext, newDraft, withFind } from '../panel/draft'
import { type MailSource, mailLinkOf } from './excerpt'

export interface MailDraft {
  draft: Draft
  /** Alle Funde im Mailtext, die guten zuerst */
  finds: Find[]
  /** Der vorgewählte Fund; `-1`: keiner, es gilt der Standard */
  chosen: number
}

/**
 * Der Entwurf für «Aufgabe» oder «Termin» bei einer Mail. Die Art wechselt nie von selbst: Es gilt
 * der gedrückte Knopf (V138). Ohne brauchbaren Fund bleibt es beim Standard eines neuen Eintrags.
 */
export function mailDraft(
  mail: MailSource,
  type: ItemType,
  context: DraftContext,
  t: Translate,
): MailDraft {
  const finds = detectDates(mail.text, { sentMs: mail.sentMs, nowMs: context.nowMs })
  const best = bestFind(finds, type)
  const base: Draft = {
    ...newDraft(type, context),
    title: mail.subject.trim(),
    location: type === 'event' ? (detectPlace(mail.text) ?? '') : '',
    mail: mailLinkOf(mail, t),
  }
  return {
    draft: best ? withFind(base, best, context) : base,
    finds,
    chosen: best ? finds.indexOf(best) : -1,
  }
}

/** Was der Knopf eines Fundes zeigt: Tag mit Jahr und die Zeit, die er setzen würde */
export function findLabel(find: Find, draft: Draft, context: DraftContext): string {
  const { startMs, endMs, isAllDay } = withFind(draft, find, context)
  if (startMs === null || endMs === null) return ''
  const day = formatDateLong(startMs)
  if (isAllDay) return day
  const end = draft.type === 'event' ? `–${formatTime(endMs)}` : ''
  return `${day}, ${formatTime(startMs)}${end}`
}
