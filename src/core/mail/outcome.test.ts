import { describe, expect, it } from 'vitest'
import { t as translate } from '../../../tests/support/texts'
import { failedBecause, MAIL_DONE, MAIL_GONE, MAIL_NO_SENDER, mailProblem } from './outcome'

describe('Was nach «Mail öffnen», «Antworten», «Weiterleiten» steht (V142)', () => {
  it('nichts, wenn es ging', () => {
    expect(mailProblem('open', MAIL_DONE, translate)).toBeNull()
    expect(mailProblem('reply', MAIL_DONE, translate)).toBeNull()
  })

  it('«Mail nicht mehr vorhanden», wenn die Suche nichts findet', () => {
    expect(mailProblem('open', MAIL_GONE, translate)).toBe('Mail nicht mehr vorhanden')
    expect(mailProblem('reply', MAIL_GONE, translate)).toBe('Mail nicht mehr vorhanden')
    expect(mailProblem('forward', MAIL_GONE, translate)).toBe('Mail nicht mehr vorhanden')
  })

  it('je Knopf ein eigener Satz mit dem Grund, wenn das Öffnen scheitert', () => {
    const failed = failedBecause(new Error('Fenster gesperrt'))

    expect(mailProblem('open', failed, translate)).toBe(
      'Die Mail liess sich nicht öffnen. (Fenster gesperrt)',
    )
    expect(mailProblem('show', failed, translate)).toBe(
      'Die Mail liess sich nicht im Ordner anzeigen. (Fenster gesperrt)',
    )
    expect(mailProblem('reply', failed, translate)).toBe(
      'Antworten liess sich nicht öffnen. (Fenster gesperrt)',
    )
    expect(mailProblem('forward', failed, translate)).toBe(
      'Weiterleiten liess sich nicht öffnen. (Fenster gesperrt)',
    )
  })

  it('nennt auch einen Grund, der kein Fehlerobjekt ist', () => {
    expect(mailProblem('open', failedBecause('kaputt'), translate)).toBe(
      'Die Mail liess sich nicht öffnen. (kaputt)',
    )
  })

  it('hat für die neue Mail aus «Zeit finden» eigene Sätze (V155)', () => {
    expect(mailProblem('compose', failedBecause(new Error('Fenster gesperrt')), translate)).toBe(
      'Die neue Mail liess sich nicht öffnen. (Fenster gesperrt)',
    )
    expect(mailProblem('compose', MAIL_NO_SENDER, translate)).toBe(
      'Für eine neue Mail braucht es ein Mailkonto mit Absenderadresse.',
    )
  })

  it('sagt, wenn ein Mailkonto mit Absenderadresse fehlt', () => {
    expect(mailProblem('reply', MAIL_NO_SENDER, translate)).toBe(
      'Zum Antworten braucht es ein Mailkonto mit Absenderadresse.',
    )
    expect(mailProblem('forward', MAIL_NO_SENDER, translate)).toBe(
      'Zum Weiterleiten braucht es ein Mailkonto mit Absenderadresse.',
    )
  })

  it('nennt beim Zuweisen den Grund (V170)', () => {
    expect(mailProblem('assign', MAIL_DONE, translate)).toBeNull()
    expect(mailProblem('assign', MAIL_NO_SENDER, translate)).toBe(
      'Zum Zuweisen braucht es ein Mailkonto mit Absenderadresse.',
    )
    expect(mailProblem('assign', failedBecause(new Error('kaputt')), translate)).toBe(
      'Die Mail liess sich nicht öffnen. (kaputt)',
    )
  })
})
