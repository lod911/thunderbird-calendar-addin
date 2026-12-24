// Die Beschreibung eines Eintrags: formatiert (HTML) oder reiner Text. Andere Apps zeigen nur
// den Text; darum wird HTML erst gespeichert, wenn wirklich etwas formatiert ist.

/** Absätze und Zeilenumbrüche ohne eigene Gestaltung gelten als reiner Text */
const PLAIN_TAG = /^<\/?(?:p|div|br)\s*\/?>$/i

/** Zeigt die Beschreibung mehr als Absätze und Zeilenumbrüche? */
export const isFormatted = (html: string): boolean =>
  (html.match(/<[^>]+>/g) ?? []).some((tag) => !PLAIN_TAG.test(tag))

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' }

/** Reiner Text als Absätze, damit der Editor ihn laden kann */
export const htmlOfText = (text: string): string =>
  text === ''
    ? ''
    : text
        .split(/\r?\n/)
        .map(
          (line) => `<p>${line.replace(/[&<>]/g, (char) => ESCAPES[char] ?? char) || '<br>'}</p>`,
        )
        .join('')
