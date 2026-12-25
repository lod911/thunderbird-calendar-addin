import { describe, expect, it } from 'vitest'
import { bytesAttachment, mailSource, textAttachment } from './mail-source'

const mail = {
  messageId: 'a@example.com',
  subject: 'Workshop',
  from: 'Rita Beispiel <rita@example.com>',
  date: new Date(Date.UTC(2027, 0, 11, 8, 0)),
  body: 'Hallo Ben',
}

describe('Quelltext einer erfundenen Mail', () => {
  // Ohne Trennzeile «From »: Die setzt Thunderbird beim Ablegen selbst. Eine eigene würde es als
  // Text der Mail maskieren, und die Mail liesse sich nicht mehr als Ganzes lesen.
  it('schreibt eine einfache Mail als reinen Text', () => {
    expect(mailSource(mail)).toBe(
      [
        'Message-ID: <a@example.com>',
        'Date: Mon, 11 Jan 2027 08:00:00 GMT',
        'From: Rita Beispiel <rita@example.com>',
        'To: Ben Muster <ben.muster@example.com>',
        'Subject: Workshop',
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: 8bit',
        '',
        'Hallo Ben',
        '',
      ].join('\r\n'),
    )
  })

  it('legt die Einladung als Teil text/calendar mit Methode neben den Text', () => {
    const source = mailSource({ ...mail, calendar: { method: 'REQUEST', ics: 'BEGIN:VCALENDAR' } })

    expect(source).toContain('Content-Type: multipart/alternative; boundary="linus-alt"')
    expect(source).toContain('Content-Type: text/calendar; charset=UTF-8; method=REQUEST')
    expect(source).toContain(btoa('BEGIN:VCALENDAR'))
    expect(source).toContain('--linus-alt--')
  })

  it('hängt Dateien an und nennt einen anderen Empfänger', () => {
    const source = mailSource({
      ...mail,
      to: 'Team <team@example.com>',
      attachments: [textAttachment('einladung.ics', 'text/calendar', 'BEGIN:VCALENDAR')],
    })

    expect(source).toContain('To: Team <team@example.com>')
    expect(source).toContain('Content-Type: multipart/mixed; boundary="linus-mixed"')
    expect(source).toContain('Content-Disposition: attachment; filename="einladung.ics"')
    expect(source).toContain('--linus-mixed--')
  })

  it('hängt auch Dateien an, die kein Text sind', () => {
    const file = bytesAttachment('winmail.dat', 'application/ms-tnef', Uint8Array.of(0, 255, 16))

    expect(file).toEqual({
      name: 'winmail.dat',
      contentType: 'application/ms-tnef',
      base64: 'AP8Q',
    })
  })

  it('bricht Base64 nach 76 Zeichen um', () => {
    const source = mailSource({
      ...mail,
      attachments: [
        { name: 'a.bin', contentType: 'application/octet-stream', base64: 'A'.repeat(100) },
      ],
    })

    expect(source).toContain(`${'A'.repeat(76)}\r\n${'A'.repeat(24)}`)
  })
})
