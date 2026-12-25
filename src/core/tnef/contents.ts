// Was ein `winmail.dat` ohne Einladung enthält: Outlook packt bei «Rich-Text» die Anhänge der Mail
// hinein. Thunderbird zeigt dann nur die eine Datei; der Hinweis in der Mail nennt, was darin ist.
import { flagOf, propKey, type TnefFile, textOf } from './tnef'

const PR_ATTACH_LONG_FILENAME = propKey(0x3707)
const PR_ATTACH_FILENAME = propKey(0x3704)
const PR_DISPLAY_NAME = propKey(0x3001)
/** Ein Bild im Text der Mail, kein Anhang für den Leser */
const PR_ATTACHMENT_HIDDEN = propKey(0x7ffe)

/** Die Namen der Dateien in der Reihenfolge der Datei; leer, wo ein Name fehlt */
export function containedFiles(file: TnefFile): string[] {
  return file.attachments
    .filter(({ props }) => flagOf(props, PR_ATTACHMENT_HIDDEN) !== true)
    .map(({ props, title }) =>
      (
        textOf(props, PR_ATTACH_LONG_FILENAME) ||
        textOf(props, PR_ATTACH_FILENAME) ||
        title ||
        textOf(props, PR_DISPLAY_NAME) ||
        ''
      ).trim(),
    )
}

/** So viele Namen nennt der Hinweis; der Rest wird gezählt */
const MAX_NAMES = 5

type Translate = (key: string, ...values: (string | number)[]) => string

/** Die ruhige Zeile in der Mail zu einem `winmail.dat` ohne Einladung */
export function winmailNote(files: string[], t: Translate): string {
  if (files.length === 0) return t('cardWinmailPlain')
  const shown = files
    .slice(0, MAX_NAMES)
    .map((name) => (name ? `«${name}»` : t('cardWinmailUnnamed')))
    .join(', ')
  const more = files.length - MAX_NAMES
  const names = more > 0 ? `${shown} ${t('cardWinmailMore', more)}` : shown
  return files.length === 1
    ? t('cardWinmailFile', names)
    : t('cardWinmailFiles', files.length, names)
}
