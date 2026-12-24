// Editor-Baustein: der Kern des Linus-Editors ohne Oberfläche. Bearbeitungsbereich, Verlauf,
// Zeichenformat, Listen, Tabellen und Zwischenablage. Jedes Add-in baut seine eigene Leiste
// darauf; dieser Einstieg nennt, was es dafür braucht.
//
// Der Ordner steht für sich: kein Paket, kein Zugriff nach aussen
// (tests/build/editor-module.test.ts).

/** Stand des Bausteins; steigt mit jeder Änderung, die ein anderes Add-in betrifft */
export const EDITOR_MODULE_VERSION = '1.1.0'

export { cleanClipboardHtml } from './editing/clipboard'
export { firstCaretPoint } from './editing/delete-range'
export type { Edit } from './editing/edit'
export { Editor, type EditorOptions, parseFragment } from './editor'
export { insertBlock } from './format/blocks'
export { type InlineFormat, PLAIN_FORMAT } from './format/inline-format'
export { type ListKind, listKindOf, toggleList } from './format/lists'
export {
  type CellContext,
  cellContext,
  handleCellKey,
  moveToNextCell,
  pasteTable,
} from './table/cell-selection'
export { createTable } from './table/content'
export { applyLayout, DEFAULT_LAYOUT } from './table/layouts'
export {
  caretInCell,
  deleteColumns,
  deleteRows,
  deleteTable,
  insertColumns,
  insertRows,
} from './table/structure'
