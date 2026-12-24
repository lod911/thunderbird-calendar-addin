// Macht aus dem, was Thunderbird zu einer Mail liefert, die Mail fürs seitliche Feld.
import type { MailSource } from './excerpt'

/** Kopfdaten einer Mail, wie `messenger.messages.get` sie liefert */
export interface MailHeader {
  headerMessageId: string
  subject?: string
  author?: string
  date: Date
}

/** Ein Textteil der Mail, wie `messenger.messages.listInlineTextParts` ihn liefert */
export interface MailTextPart {
  contentType: string
  content: string
}

const isType = (part: MailTextPart, type: string) => part.contentType.toLowerCase().startsWith(type)

/**
 * @param toPlainText Thunderbirds eigene Umwandlung von HTML in Text; gebraucht nur für Mails,
 *   die keinen reinen Text mitbringen
 */
export async function mailSourceOf(
  header: MailHeader,
  parts: MailTextPart[],
  attachments: { name: string }[],
  toPlainText: (html: string) => Promise<string>,
): Promise<MailSource> {
  const messageId = header.headerMessageId.replace(/^<|>$/g, '')
  if (!messageId) throw new Error('Die Mail hat keine Message-ID')
  const plain = parts.filter((part) => isType(part, 'text/plain')).map((part) => part.content)
  const texts =
    plain.length > 0
      ? plain
      : await Promise.all(
          parts
            .filter((part) => isType(part, 'text/html'))
            .map((part) => toPlainText(part.content)),
        )
  return {
    messageId,
    subject: header.subject ?? '',
    from: header.author ?? '',
    sentMs: header.date.getTime(),
    text: texts.map((text) => text.trim()).join('\n\n'),
    attachments: attachments.map((attachment) => attachment.name).filter(Boolean),
  }
}
