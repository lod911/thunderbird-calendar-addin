import { describe, expect, it } from 'vitest'
import { calendar, item } from '../../../tests/support/items'
import { t } from '../../../tests/support/texts'
import { encodeWaiting } from '../assign/waiting'
import type { MailLink, Waiting } from '../calendar/types'
import {
  atLevel,
  changesToStored,
  decodeMail,
  encodeMail,
  excerptChoice,
  isServerCalendar,
  itemFromStored,
  MAX_EXCERPT_LENGTH,
  type MailSource,
  mailLinkOf,
  senderName,
} from './excerpt'

describe('senderName', () => {
  it('nennt den Namen ohne die Adresse', () => {
    expect(senderName('Petra Keller <petra.keller@example.com>')).toBe('Petra Keller')
  })

  it('löst Anführungszeichen um den Namen', () => {
    expect(senderName('"Keller, Petra" <petra.keller@example.com>')).toBe('Keller, Petra')
  })

  it('ohne Namen bleibt die Adresse', () => {
    expect(senderName('<info@example.com>')).toBe('info@example.com')
    expect(senderName('info@example.com')).toBe('info@example.com')
  })
})

const sentMs = new Date(2027, 0, 11, 16, 5).getTime()
const mail = (fields: Partial<MailSource> = {}): MailSource => ({
  messageId: 'offerte-17@example.com',
  subject: 'Offerte Umbau',
  from: 'Petra Keller <petra.keller@example.com>',
  sentMs,
  text: 'Guten Tag\n\nKönnten Sie mir bis Freitag die Offerte senden?\n\nFreundliche Grüsse\nPetra Keller',
  attachments: ['Plan.pdf'],
  ...fields,
})
const link = (fields: Partial<MailSource> = {}) => mailLinkOf(mail(fields), t)

describe('mailLinkOf', () => {
  it('nimmt Kennung, Absender, Datum, Betreff, Text und die Namen der Anhänge', () => {
    expect(link()).toEqual({
      messageId: 'offerte-17@example.com',
      excerpt: {
        from: 'Petra Keller <petra.keller@example.com>',
        sentMs,
        subject: 'Offerte Umbau',
        text: 'Guten Tag\n\nKönnten Sie mir bis Freitag die Offerte senden?\n\nFreundliche Grüsse\nPetra Keller',
        attachments: ['Plan.pdf'],
      },
    })
  })

  it('räumt den Text auf: Zeilenenden, Rand, mehr als eine Leerzeile', () => {
    expect(link({ text: '\r\n  Hallo\r\n\r\n\r\n\r\nBis bald  \r\n\r\n' }).excerpt?.text).toBe(
      'Hallo\n\nBis bald',
    )
  })

  it('kürzt nach 10 000 Zeichen und sagt es', () => {
    const { excerpt } = link({ text: 'a'.repeat(MAX_EXCERPT_LENGTH + 500) })

    expect(excerpt?.text).toBe(
      `${'a'.repeat(MAX_EXCERPT_LENGTH)}\n… gekürzt. Die ganze Mail steht über «Mail öffnen» bereit.`,
    )
  })

  it('lässt einen Text von genau 10 000 Zeichen ganz', () => {
    expect(link({ text: 'a'.repeat(MAX_EXCERPT_LENGTH) }).excerpt?.text).toHaveLength(
      MAX_EXCERPT_LENGTH,
    )
  })
})

describe('atLevel', () => {
  it('«Ganzer Text» lässt alles stehen', () => {
    expect(atLevel(link(), 'full')).toEqual(link())
  })

  it('«Nur Absender, Datum und Betreff» lässt Text und Anhänge weg', () => {
    expect(atLevel(link(), 'headers').excerpt).toEqual({
      from: 'Petra Keller <petra.keller@example.com>',
      sentMs,
      subject: 'Offerte Umbau',
      text: '',
      attachments: [],
    })
  })

  it('«Nur der Verweis» behält allein die Kennung', () => {
    expect(atLevel(link(), 'link')).toEqual({ messageId: 'offerte-17@example.com', excerpt: null })
  })

  it('ein entfernter Auszug bleibt entfernt', () => {
    expect(atLevel({ messageId: 'a@b', excerpt: null }, 'full').excerpt).toBeNull()
  })
})

describe('excerptChoice', () => {
  const server = calendar({ id: 'cloud', type: 'caldav' })

  it('gilt jeder Kalender als «auf einem Server», den Thunderbird nicht lokal speichert', () => {
    expect(isServerCalendar(calendar({ type: 'storage' }))).toBe(false)
    expect(isServerCalendar(calendar({ type: 'caldav' }))).toBe(true)
    expect(isServerCalendar(calendar({ type: 'ics' }))).toBe(true)
  })

  it('speichert in einem lokalen Kalender den ganzen Text, ohne zu fragen', () => {
    expect(excerptChoice(calendar(), {})).toBe('full')
    expect(excerptChoice(calendar(), { work: 'link' })).toBe('full')
  })

  it('fragt bei einem Kalender auf einem Server, solange nichts gemerkt ist', () => {
    expect(excerptChoice(server, {})).toBe('ask')
    expect(excerptChoice(server, { other: 'full' })).toBe('ask')
  })

  it('nimmt die gemerkte Stufe des Kalenders', () => {
    expect(excerptChoice(server, { cloud: 'headers' })).toBe('headers')
  })

  it('fragt nicht ohne Kalender', () => {
    expect(excerptChoice(undefined, {})).toBe('full')
  })
})

describe('encodeMail und decodeMail', () => {
  it('ergeben zusammen wieder den Mailverweis', () => {
    expect(decodeMail(encodeMail(link()))).toEqual(link())
  })

  it('verschlüsseln den Auszug so, dass eine Kalenderdatei ihn nicht zerlegt', () => {
    const { mailExcerpt } = encodeMail(link({ subject: 'A; B, C\nD "E" \\F' }))

    expect(mailExcerpt).toMatch(/^[A-Za-z0-9%._~!*'()-]+$/)
  })

  it('ohne Mail bleiben beide Angaben leer', () => {
    expect(encodeMail(null)).toEqual({ mailId: '', mailExcerpt: '' })
    expect(decodeMail({ mailId: '', mailExcerpt: '' })).toBeNull()
  })

  it('nur der Verweis: kein Auszug', () => {
    expect(encodeMail({ messageId: 'a@b', excerpt: null })).toEqual({
      mailId: 'a@b',
      mailExcerpt: '',
    })
    expect(decodeMail({ mailId: 'a@b', mailExcerpt: '' })).toEqual({
      messageId: 'a@b',
      excerpt: null,
    })
  })

  it('ein unlesbarer Auszug zählt als «nur der Verweis»', () => {
    for (const mailExcerpt of ['%E0%A4%A', 'kein JSON', '%7B%22from%22%3A1%7D', 'null']) {
      expect(decodeMail({ mailId: 'a@b', mailExcerpt })).toEqual({
        messageId: 'a@b',
        excerpt: null,
      })
    }
  })

  it('ein Auszug ohne Kennung der Mail zählt nicht', () => {
    expect(decodeMail({ mailId: '', mailExcerpt: encodeMail(link()).mailExcerpt })).toBeNull()
  })
})

const BLOCK = [
  '--- Auszug der Mail ---',
  'Offerte Umbau',
  'Petra Keller <petra.keller@example.com> · Mo. 11. Januar 2027, 16:05',
  '',
  'Guten Tag',
  '',
  'Könnten Sie mir bis Freitag die Offerte senden?',
  '',
  'Freundliche Grüsse',
  'Petra Keller',
  '',
  'Anhang, bleibt in der Mail: Plan.pdf',
].join('\n')

describe('changesToStored', () => {
  it('lässt Änderungen ohne Mail, wie sie sind', () => {
    expect(changesToStored({ title: 'Neu', descriptionText: 'Notiz' }, t)).toEqual({
      title: 'Neu',
      descriptionText: 'Notiz',
    })
  })

  it('kodiert «wartet auf …» zu einer Zeile und leert sie, wenn die Antwort da ist (V172)', () => {
    const waiting: Waiting = { to: ['rita@example.org'], sinceMs: 1000, form: 'outlook' }

    expect(changesToStored({ waiting }, t)).toEqual({ waiting: encodeWaiting(waiting) })
    expect(changesToStored({ waiting: null, isCompleted: true }, t)).toEqual({
      waiting: '',
      isCompleted: true,
    })
  })

  it('hängt den Auszug als Text an die Notiz: Andere Geräte und Eingeladene lesen ihn so', () => {
    const stored = changesToStored({ descriptionText: 'Bis Donnerstag!', mail: link() }, t)

    expect(stored).toEqual({
      descriptionText: `Bis Donnerstag!\n\n${BLOCK}`,
      ...encodeMail(link()),
    })
  })

  it('ohne Notiz steht der Auszug allein', () => {
    expect(changesToStored({ descriptionText: '', mail: link() }, t).descriptionText).toBe(BLOCK)
  })

  it('nennt mehrere Anhänge in der Mehrzahl und lässt die Zeile ohne Anhang weg', () => {
    const many = changesToStored(
      { descriptionText: '', mail: link({ attachments: ['Plan.pdf', 'Foto.jpg'] }) },
      t,
    )
    const none = changesToStored({ descriptionText: '', mail: link({ attachments: [] }) }, t)

    expect(many.descriptionText).toMatch(/\n\nAnhänge, bleiben in der Mail: Plan\.pdf, Foto\.jpg$/)
    expect(none.descriptionText).toMatch(/\nPetra Keller$/)
  })

  it('in der Stufe «nur Kopfdaten» stehen Betreff, Absender und Datum', () => {
    const stored = changesToStored({ descriptionText: '', mail: atLevel(link(), 'headers') }, t)

    expect(stored.descriptionText).toBe(
      '--- Auszug der Mail ---\nOfferte Umbau\nPetra Keller <petra.keller@example.com> · Mo. 11. Januar 2027, 16:05',
    )
  })

  it('hängt den Auszug an eine formatierte Notiz als eigenen Abschnitt', () => {
    const stored = changesToStored(
      {
        descriptionHtml: '<p>Bis <b>Donnerstag</b>!</p>',
        mail: link({
          subject: 'A < B',
          text: 'Zeile 1\nZeile 2\n\nAbsatz & Schluss',
          attachments: [],
        }),
      },
      t,
    )

    expect(stored.descriptionText).toBeUndefined()
    expect(stored.descriptionHtml).toBe(
      '<p>Bis <b>Donnerstag</b>!</p>' +
        '<div class="linus-mail"><p>--- Auszug der Mail ---<br>A &lt; B<br>' +
        'Petra Keller &lt;petra.keller@example.com&gt; · Mo. 11. Januar 2027, 16:05</p>' +
        '<p>Zeile 1<br>Zeile 2</p><p>Absatz &amp; Schluss</p></div>',
    )
  })

  it('nur der Verweis: Die Beschreibung bleibt die Notiz', () => {
    expect(
      changesToStored({ descriptionText: 'Notiz', mail: { messageId: 'a@b', excerpt: null } }, t),
    ).toEqual({ descriptionText: 'Notiz', mailId: 'a@b', mailExcerpt: '' })
  })

  it('ohne Mail verschwinden Verweis und Auszug', () => {
    expect(changesToStored({ descriptionText: 'Notiz', mail: null }, t)).toEqual({
      descriptionText: 'Notiz',
      mailId: '',
      mailExcerpt: '',
    })
  })

  it('weigert sich, einen Auszug ohne die Notiz zu speichern: Sie ginge sonst verloren', () => {
    expect(() => changesToStored({ title: 'Neu', mail: link() }, t)).toThrow(/Beschreibung/)
  })
})

describe('itemFromStored', () => {
  const { mail: _mail, waiting: _waiting, ...plain } = item({ id: 'offerte', type: 'task' })
  const stored = (fields = {}) => ({
    ...plain,
    mailId: '',
    mailExcerpt: '',
    waiting: '',
    ...fields,
  })
  const withMail = (mailLink: MailLink, fields = {}) =>
    stored({ ...encodeMail(mailLink), ...fields })

  it('ein Eintrag ohne Mail bleibt, wie er ist', () => {
    expect(itemFromStored(stored({ descriptionText: 'Notiz' }), t)).toEqual({
      ...plain,
      descriptionText: 'Notiz',
      mail: null,
      waiting: null,
    })
  })

  it('liest «wartet auf …» aus seiner kodierten Zeile (V172)', () => {
    const waiting: Waiting = { to: ['Rita <rita@example.org>'], sinceMs: 1000, form: 'ics' }

    expect(itemFromStored(stored({ waiting: encodeWaiting(waiting) }), t).waiting).toEqual(waiting)
    expect(itemFromStored(stored({ waiting: 'unlesbar' }), t).waiting).toBeNull()
  })

  it('liest einen Eintrag aus einer älteren Fassung ohne die Zeile als «wartet nicht»', () => {
    const { waiting: _none, ...old } = stored()

    expect(itemFromStored(old as ReturnType<typeof stored>, t).waiting).toBeNull()
  })

  it('trennt den Auszug wieder von der Notiz', () => {
    const read = itemFromStored(
      withMail(link(), { descriptionText: `Bis Donnerstag!\n\n${BLOCK}` }),
      t,
    )

    expect(read.descriptionText).toBe('Bis Donnerstag!')
    expect(read.mail).toEqual(link())
    expect(read).not.toHaveProperty('mailId')
    expect(read).not.toHaveProperty('mailExcerpt')
  })

  it('ohne Notiz bleibt die Beschreibung leer', () => {
    expect(itemFromStored(withMail(link(), { descriptionText: BLOCK }), t).descriptionText).toBe('')
  })

  it('trennt auch, wenn der Auszug anderswo verändert wurde', () => {
    const read = itemFromStored(
      withMail(link(), {
        descriptionText: 'Notiz\n\n--- Auszug der Mail ---\nOfferte Umbau\nanderswo gekürzt',
      }),
      t,
    )

    expect(read.descriptionText).toBe('Notiz')
  })

  it('trennt auch in der Fassung, die Thunderbird aus reinem Text selbst erzeugt', () => {
    const text = `Bis Donnerstag!\n\n${BLOCK}`
    const read = itemFromStored(
      withMail(link(), { descriptionText: text, descriptionHtml: text.replace(/\n/g, '<br>') }),
      t,
    )

    expect(read.descriptionHtml).toBe('Bis Donnerstag!')
  })

  it('ohne Notiz bleibt auch die erzeugte Fassung leer', () => {
    const read = itemFromStored(
      withMail(link(), { descriptionText: BLOCK, descriptionHtml: BLOCK.replace(/\n/g, '<br>') }),
      t,
    )

    expect(read.descriptionHtml).toBe('')
  })

  it('lässt die Beschreibung ganz, wenn der Auszug darin nicht mehr zu finden ist', () => {
    const read = itemFromStored(withMail(link(), { descriptionText: 'Alles neu geschrieben' }), t)

    expect(read.descriptionText).toBe('Alles neu geschrieben')
    expect(read.mail).toEqual(link())
  })

  it('schneidet nichts ab, wenn nur der Verweis gespeichert ist', () => {
    const text = `Notiz\n\n${BLOCK}`

    expect(
      itemFromStored(withMail({ messageId: 'a@b', excerpt: null }, { descriptionText: text }), t)
        .descriptionText,
    ).toBe(text)
  })

  it('trennt bei einer formatierten Notiz beide Fassungen', () => {
    const read = itemFromStored(
      withMail(link(), {
        descriptionHtml:
          '<p>Bis <b>Donnerstag</b>!</p><div class="linus-mail"><p>--- Auszug der Mail ---<br>Offerte Umbau</p></div>',
        descriptionText: 'Bis *Donnerstag*!\n\n--- Auszug der Mail ---\nOfferte Umbau',
      }),
      t,
    )

    expect(read.descriptionHtml).toBe('<p>Bis <b>Donnerstag</b>!</p>')
    expect(read.descriptionText).toBe('Bis *Donnerstag*!')
  })

  it('was changesToStored schreibt, liest itemFromStored wieder', () => {
    for (const note of [
      { descriptionText: 'Notiz\n\nmit Absatz' },
      { descriptionText: '' },
      { descriptionHtml: '<p>Eine <i>formatierte</i> Notiz</p>' },
    ]) {
      const written = changesToStored({ ...note, mail: link() }, t)
      const read = itemFromStored(
        stored({ descriptionText: '', descriptionHtml: '', ...written }),
        t,
      )

      expect(read).toMatchObject({ descriptionText: '', descriptionHtml: '', ...note })
      expect(read.mail).toEqual(link())
    }
  })
})
