import { describe, expect, it } from 'vitest'
import { mailSourceOf } from './source'

const header = {
  headerMessageId: 'offerte-17@example.com',
  subject: 'Offerte Umbau',
  author: 'Petra Keller <petra.keller@example.com>',
  date: new Date(2027, 0, 11, 16, 5),
}
const toPlainText = async (html: string) => html.replace(/<[^>]+>/g, '')

describe('mailSourceOf', () => {
  it('nimmt Kennung, Betreff, Absender und Sendedatum aus den Kopfdaten', async () => {
    const source = await mailSourceOf(header, [], [], toPlainText)

    expect(source).toEqual({
      messageId: 'offerte-17@example.com',
      subject: 'Offerte Umbau',
      from: 'Petra Keller <petra.keller@example.com>',
      sentMs: new Date(2027, 0, 11, 16, 5).getTime(),
      text: '',
      attachments: [],
    })
  })

  it('nimmt den reinen Text der Mail, wenn es ihn gibt', async () => {
    const parts = [
      { contentType: 'text/html', content: '<p>Hallo <b>Ben</b></p>' },
      { contentType: 'text/plain', content: 'Hallo Ben' },
    ]

    expect((await mailSourceOf(header, parts, [], toPlainText)).text).toBe('Hallo Ben')
  })

  it('macht aus einer Mail nur mit HTML reinen Text: keine aktiven Inhalte', async () => {
    const parts = [{ contentType: 'text/html; charset=utf-8', content: '<p>Hallo <b>Ben</b></p>' }]

    expect((await mailSourceOf(header, parts, [], toPlainText)).text).toBe('Hallo Ben')
  })

  it('fügt mehrere Textteile mit einer Leerzeile zusammen', async () => {
    const parts = [
      { contentType: 'text/plain', content: 'Teil 1\n' },
      { contentType: 'TEXT/PLAIN', content: 'Teil 2' },
    ]

    expect((await mailSourceOf(header, parts, [], toPlainText)).text).toBe('Teil 1\n\nTeil 2')
  })

  it('nennt die Namen der Anhänge und übergeht namenlose', async () => {
    const attachments = [{ name: 'Plan.pdf' }, { name: '' }, { name: 'Foto.jpg' }]

    expect((await mailSourceOf(header, [], attachments, toPlainText)).attachments).toEqual([
      'Plan.pdf',
      'Foto.jpg',
    ])
  })

  it('kommt mit spitzen Klammern um die Kennung und fehlenden Kopfdaten zurecht', async () => {
    const bare = { headerMessageId: '<a@b>', date: new Date(0) }

    expect(await mailSourceOf(bare, [], [], toPlainText)).toMatchObject({
      messageId: 'a@b',
      subject: '',
      from: '',
      sentMs: 0,
    })
  })

  it('weigert sich ohne Kennung: Ohne sie gäbe es keinen Verweis auf die Mail', async () => {
    await expect(
      mailSourceOf({ headerMessageId: '', date: new Date(0) }, [], [], toPlainText),
    ).rejects.toThrow(/Message-ID/)
  })
})
