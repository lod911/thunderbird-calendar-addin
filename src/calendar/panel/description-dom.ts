// Die Beschreibung im DOM: fremdes HTML entschärfen und die Textfassung ablesen.
import { cleanClipboardHtml } from '../../../vendor/linus-editor/index'

/**
 * HTML einer Beschreibung, wie es der Editor laden darf: nichts Ausführbares, keine Bilder (V35).
 * Die Beschreibung kann aus jeder App und von jedem Absender stammen.
 */
export function safeHtml(html: string): string {
  const box = document.createElement('div')
  box.append(cleanClipboardHtml(html, true))
  for (const image of box.querySelectorAll('img, picture')) {
    image.replaceWith(image.getAttribute('alt') ?? '')
  }
  return box.innerHTML
}

const BLOCK = /^(P|DIV|H[1-6]|LI|UL|OL|TABLE|THEAD|TBODY|TFOOT|BLOCKQUOTE|PRE)$/

/** Die Textfassung: ein Absatz pro Zeile, Listenpunkte mit Strich, Zellen mit Tabulator */
export function plainTextOf(root: Node): string {
  const lines: string[] = []
  let open: string | null = null
  const close = () => {
    if (open !== null) lines.push(open)
    open = null
  }
  const visit = (node: Node) => {
    for (const child of node.childNodes) {
      if (child instanceof Text) open = (open ?? '') + child.data
      else if (child instanceof HTMLBRElement) {
        lines.push(open ?? '')
        open = null
      } else if (child instanceof HTMLTableRowElement) {
        close()
        lines.push([...child.cells].map((cell) => plainTextOf(cell).replace(/\n/g, ' ')).join('\t'))
      } else if (child instanceof HTMLElement && BLOCK.test(child.tagName)) {
        close()
        const before = lines.length
        if (child instanceof HTMLLIElement) {
          const list = child.parentElement
          open =
            list instanceof HTMLOListElement ? `${[...list.children].indexOf(child) + 1}. ` : '- '
        }
        visit(child)
        close()
        if (lines.length === before) lines.push('')
      } else visit(child)
    }
  }
  visit(root)
  close()
  return lines.join('\n').replace(/\n+$/, '')
}

/** Steht im Feld noch nichts? Ein leerer Absatz zählt als nichts. */
export const isBlank = (root: Element): boolean =>
  (root.textContent ?? '') === '' && !root.querySelector('table, li, hr')
