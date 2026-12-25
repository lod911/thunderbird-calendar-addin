// Erfundene Mails als Quelltext (RFC 5322) für die Prüfungen im echten Thunderbird.

export interface TestAttachment {
  name: string
  contentType: string
  /** Der Inhalt, schon als Base64 */
  base64: string
}

export interface TestMail {
  messageId: string
  subject: string
  from: string
  date: Date
  body: string
  /** Empfänger; ohne Angabe das Testkonto */
  to?: string
  /** Die Einladung als eigener Teil `text/calendar` neben dem Text */
  calendar?: { method: string; ics: string }
  attachments?: TestAttachment[]
}

const DEFAULT_TO = 'Ben Muster <ben.muster@example.com>'

const part = (headers: string[], content: string): string => [...headers, '', content].join('\r\n')

const multipart = (kind: string, boundary: string, parts: string[]): string =>
  part(
    [`Content-Type: multipart/${kind}; boundary="${boundary}"`],
    [...parts.map((each) => `--${boundary}\r\n${each}`), `--${boundary}--`, ''].join('\r\n'),
  )

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

const toBase64 = (text: string): string => bytesToBase64(new TextEncoder().encode(text))

/** Base64 in Zeilen zu 76 Zeichen, wie es Mails verlangen */
const wrapped = (base64: string): string => base64.match(/.{1,76}/g)?.join('\r\n') ?? ''

/**
 * Der Quelltext der Mail, ohne die Trennzeile «From » des Ordners: Die setzt Thunderbird beim
 * Ablegen selbst. Eine eigene würde es als Text maskieren; dann stimmt die vermerkte Grösse
 * nicht mehr, und Thunderbird kann nur noch die letzte Mail des Ordners als Ganzes lesen.
 */
export function mailSource(mail: TestMail): string {
  const text = part(
    ['Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: 8bit'],
    mail.body,
  )
  const calendar = mail.calendar
    ? part(
        [
          `Content-Type: text/calendar; charset=UTF-8; method=${mail.calendar.method}`,
          'Content-Transfer-Encoding: base64',
        ],
        wrapped(toBase64(mail.calendar.ics)),
      )
    : null
  const main = calendar ? multipart('alternative', 'linus-alt', [text, calendar]) : text
  const attachments = (mail.attachments ?? []).map((attachment) =>
    part(
      [
        `Content-Type: ${attachment.contentType}; name="${attachment.name}"`,
        `Content-Disposition: attachment; filename="${attachment.name}"`,
        'Content-Transfer-Encoding: base64',
      ],
      wrapped(attachment.base64),
    ),
  )
  const content =
    attachments.length > 0 ? multipart('mixed', 'linus-mixed', [main, ...attachments]) : main
  return [
    `Message-ID: <${mail.messageId}>`,
    `Date: ${mail.date.toUTCString()}`,
    `From: ${mail.from}`,
    `To: ${mail.to ?? DEFAULT_TO}`,
    `Subject: ${mail.subject}`,
    'MIME-Version: 1.0',
    content,
    '',
  ].join('\r\n')
}

/** Text als Anhang, z. B. eine Einladung als Datei `.ics` */
export const textAttachment = (
  name: string,
  contentType: string,
  text: string,
): TestAttachment => ({
  name,
  contentType,
  base64: toBase64(text),
})

/** Eine Datei als Anhang, z. B. ein erfundenes `winmail.dat` */
export const bytesAttachment = (
  name: string,
  contentType: string,
  bytes: Uint8Array,
): TestAttachment => ({
  name,
  contentType,
  base64: bytesToBase64(bytes),
})
