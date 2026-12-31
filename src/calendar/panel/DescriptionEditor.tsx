// Die Beschreibung mit dem Editor-Baustein (K3.3, V117): eine kleine Leiste über dem Kern des
// Linus-Editors. Diese Datei wird erst geladen, wenn das seitliche Feld zum ersten Mal aufgeht.
import { useEffect, useReducer, useRef } from 'preact/hooks'
import {
  applyLayout,
  caretInCell,
  cellContext,
  createTable,
  DEFAULT_LAYOUT,
  deleteColumns,
  deleteRows,
  deleteTable,
  Editor,
  firstCaretPoint,
  handleCellKey,
  type InlineFormat,
  insertBlock,
  insertColumns,
  insertRows,
  type ListKind,
  listKindOf,
  moveToNextCell,
  PLAIN_FORMAT,
  pasteTable,
  toggleList,
} from '../../../vendor/linus-editor/index'
import { isFormatted } from '../../core/panel/description'
import { t } from '../app-context'
import { Icon, type IconName } from '../icons'
import { isBlank, plainTextOf, safeHtml } from './description-dom'
import { useLinkOpener } from './NoteView'

export interface DescriptionContent {
  html: string
  text: string
}

export interface DescriptionProps {
  id: string
  /** Was zu laden ist; gilt, bis sich `loadKey` ändert */
  html: string
  loadKey: string
  /** Was beim Laden im Feld steht; weicht es von `html` ab, ist es eine Eingabe des Users */
  draftHtml: string
  label: string
  placeholder: string
  isLocked: boolean
  /** Meldung über dem Text, z. B. dass anderswo geändert wurde */
  notice: string | null
  /** `null`: Der Text ist wieder der geladene */
  onChange(content: DescriptionContent | null): void
}

type Flag = 'bold' | 'italic' | 'underline'
const FLAGS: { flag: Flag; label: string; letter: string; key: string }[] = [
  { flag: 'bold', label: 'descBold', letter: 'descBoldLetter', key: 'b' },
  { flag: 'italic', label: 'descItalic', letter: 'descItalicLetter', key: 'i' },
  { flag: 'underline', label: 'descUnderline', letter: 'descUnderlineLetter', key: 'u' },
]
const LISTS: { kind: ListKind; label: string; icon: IconName }[] = [
  { kind: 'bullet', label: 'descBullet', icon: 'list' },
  { kind: 'number', label: 'descNumber', icon: 'olist' },
]
const TABLE_ROWS = 3
const TABLE_COLUMNS = 3

export default function Description(props: DescriptionProps) {
  return props.isLocked ? <DescriptionView {...props} /> : <DescriptionEditor {...props} />
}

function DescriptionView({ id, html, label }: DescriptionProps) {
  const open = useLinkOpener()
  return (
    <div class="desc">
      {/* biome-ignore lint/a11y/useSemanticElements: Ein <textarea> zeigt keine Formatierung */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Der Klick gilt nur Links */}
      <div
        onClick={open}
        onAuxClick={open}
        id={id}
        class="note rich"
        data-f="description"
        role="textbox"
        tabIndex={0}
        aria-readonly="true"
        aria-multiline="true"
        aria-label={label}
        // safeHtml lässt nur Harmloses durch
        dangerouslySetInnerHTML={{ __html: safeHtml(html) }}
      />
    </div>
  )
}

function DescriptionEditor(props: DescriptionProps) {
  const { id, html, loadKey, draftHtml, label, placeholder, notice } = props
  const area = useRef<HTMLDivElement>(null)
  const kernel = useRef<Editor | null>(null)
  const loaded = useRef('')
  const reported = useRef<string | null>(null)
  const onChange = useRef(props.onChange)
  onChange.current = props.onChange
  const [, redraw] = useReducer((count: number) => count + 1, 0)

  useEffect(() => {
    const root = area.current
    if (!root) return
    const editor = new Editor(root, {
      onChange: () => {
        const now = editor.html
        const next = now === loaded.current ? null : now
        if (next !== reported.current) {
          reported.current = next
          onChange.current(next === null ? null : { html: next, text: plainTextOf(root) })
        }
        redraw(0)
      },
      onPasteTable: (target, content, own) => {
        const isSingle = Array.isArray(content)
          ? content.length === 1 && content[0]?.length === 1
          : content.rows.length === 1 && content.rows[0]?.cells.length === 1
        // Eine einzelne Zelle aus Excel ist ausserhalb einer Tabelle einfach Text
        if (isSingle && !own && !cellContext(target)) return false
        pasteTable(target, content, own, DEFAULT_LAYOUT)
        return true
      },
    })
    kernel.current = editor
    return () => {
      editor.destroy()
      kernel.current = null
    }
  }, [])

  // Geladen wird nur, wenn der Schlüssel wechselt: `html` und `draftHtml` lösen nichts aus
  useEffect(() => {
    const editor = kernel.current
    if (!editor) return
    // Der Text im Editor ist schon der des Entwurfs, neu ist nur, woran er gemessen wird: Beim
    // Weiterschreiben während des Speicherns bleibt der Cursor stehen
    if (reported.current !== null && draftHtml === reported.current) {
      loaded.current = draftHtml === html ? editor.html : safeHtml(html)
      reported.current = editor.html === loaded.current ? null : editor.html
      return redraw(0)
    }
    editor.load(safeHtml(html))
    loaded.current = editor.html
    if (draftHtml !== html) editor.load(safeHtml(draftHtml))
    reported.current = editor.html === loaded.current ? null : editor.html
    redraw(0)
  }, [loadKey])

  const editor = kernel.current
  const format: InlineFormat = editor?.inlineFormat ?? PLAIN_FORMAT
  const list = editor?.blocks[0]?.closest('.rich ul, .rich ol') ?? null
  const table = editor ? cellContext(editor) : null
  const root = area.current
  const isEmpty = !root || isBlank(root)

  /** Führt einen Befehl aus; der Cursor bleibt im Text */
  const run = (command: (editor: Editor) => void) => {
    const current = kernel.current
    if (!current) return
    current.focus()
    command(current)
    redraw(0)
  }
  const toggle = (flag: Flag) =>
    run((current) =>
      current.changeFormat(`format.${flag}`, (now) => ({ ...now, [flag]: !now[flag] })),
    )
  const insertTable = () =>
    run((current) =>
      current.run('table.insert', (edit) => {
        const created = createTable(document, TABLE_ROWS, TABLE_COLUMNS, true)
        insertBlock(edit, created)
        applyLayout(edit, created, DEFAULT_LAYOUT)
        const first = created.rows[0]?.cells[0]
        if (first) edit.setCaret(firstCaretPoint(first))
      }),
    )
  const inTable = (
    source: string,
    change: (
      edit: Parameters<Parameters<Editor['run']>[1]>[0],
      context: NonNullable<typeof table>,
    ) => void,
  ) =>
    run((current) => {
      const context = cellContext(current)
      if (context) current.run(source, (edit) => change(edit, context))
    })

  const onKeyDown = (event: KeyboardEvent) => {
    const current = kernel.current
    if (!current || event.isComposing) return
    const done = () => {
      event.preventDefault()
      redraw(0)
    }
    if (handleCellKey(current, event)) return done()
    if (event.key === 'Tab' && !event.ctrlKey && !event.altKey && !event.metaKey) {
      // Nur in Liste und Tabelle: sonst geht Tab wie überall zum nächsten Feld
      if (current.selectedItems.length > 0) {
        current.shiftListLevel(event.shiftKey ? 'out' : 'in')
        return done()
      }
      if (moveToNextCell(current, event.shiftKey ? -1 : 1)) done()
      return
    }
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return
    const key = event.key.toLowerCase()
    const flag = FLAGS.find((entry) => entry.key === key && !event.shiftKey)
    if (flag) {
      current.changeFormat(`format.${flag.flag}`, (now) => ({
        ...now,
        [flag.flag]: !now[flag.flag],
      }))
      return done()
    }
    if (key === 'z' || key === 'y') {
      if (key === 'y' || event.shiftKey) current.redo()
      else current.undo()
      done()
    }
  }

  const button = (
    command: string,
    title: string,
    content: preact.ComponentChildren,
    onClick: () => void,
    state: { isOn?: boolean; isDisabled?: boolean } = {},
  ) => (
    <button
      type="button"
      class="tbtn"
      data-cmd={command}
      title={title}
      aria-label={title}
      aria-pressed={state.isOn === undefined ? undefined : state.isOn}
      disabled={state.isDisabled}
      // Ein Klick mit der Maus nimmt dem Text weder Fokus noch Markierung
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      {content}
    </button>
  )

  return (
    <div class="desc">
      <div class="dtb main" role="toolbar" aria-label={t('descToolbar')}>
        {FLAGS.map(({ flag, label, letter, key }) =>
          button(
            flag,
            `${t(label)} (Ctrl+${key.toUpperCase()})`,
            <span class={`ltr ${flag}`}>{t(letter)}</span>,
            () => toggle(flag),
            { isOn: format[flag] },
          ),
        )}
        <span class="sep" />
        {LISTS.map(({ kind, label, icon }) =>
          button(
            kind,
            t(label),
            <Icon name={icon} />,
            () =>
              run((current) =>
                current.changeBlocks(`list.${kind}`, (edit, blocks) =>
                  toggleList(edit, blocks, kind),
                ),
              ),
            { isOn: list !== null && listKindOf(list) === kind },
          ),
        )}
        {button('table', t('descTable'), <Icon name="table" />, insertTable)}
        {button('clear', t('descClear'), <Icon name="clear" />, () =>
          run((current) => current.clearAllFormatting('format.clear')),
        )}
        <span class="sep" />
        {button(
          'undo',
          `${t('descUndo')} (Ctrl+Z)`,
          <Icon name="undo" />,
          () => run((current) => current.undo()),
          { isDisabled: !editor?.history.canUndo },
        )}
        {button(
          'redo',
          `${t('descRedo')} (Ctrl+Y)`,
          <Icon name="redo" />,
          () => run((current) => current.redo()),
          { isDisabled: !editor?.history.canRedo },
        )}
      </div>
      {table && (
        <div class="dtb tbl" role="toolbar" aria-label={t('descTableToolbar')}>
          {button('row-add', t('descRowAdd'), t('descRowAddShort'), () =>
            inTable('table.rowBelow', (edit, { table: target, range }) =>
              insertRows(edit, target, range.bottom + 1, 1, range.bottom),
            ),
          )}
          {button('column-add', t('descColumnAdd'), t('descColumnAddShort'), () =>
            inTable('table.columnRight', (edit, { table: target, range }) =>
              insertColumns(edit, target, range.right + 1, 1, range.right),
            ),
          )}
          {button('row-delete', t('descRowDelete'), t('descRowDeleteShort'), () =>
            inTable('table.deleteRow', (edit, { table: target, range }) => {
              deleteRows(edit, target, range.top, range.bottom)
              if (target.isConnected) caretInCell(edit, target, range.top, range.left)
            }),
          )}
          {button('column-delete', t('descColumnDelete'), t('descColumnDeleteShort'), () =>
            inTable('table.deleteColumn', (edit, { table: target, range }) => {
              deleteColumns(edit, target, range.left, range.right)
              if (target.isConnected) caretInCell(edit, target, range.top, range.left)
            }),
          )}
          {button('table-delete', t('descTableDelete'), t('descTableDeleteShort'), () =>
            inTable('table.delete', (edit, { table: target }) => deleteTable(edit, target)),
          )}
        </div>
      )}
      {notice && (
        <div class="dayp warn" role="status">
          <Icon name="warn" />
          {notice}
        </div>
      )}
      {/* biome-ignore lint/a11y/useSemanticElements: Ein <textarea> zeigt keine Formatierung */}
      <div
        ref={area}
        id={id}
        class={`note rich${isEmpty ? ' empty' : ''}`}
        data-f="description"
        data-placeholder={placeholder}
        contentEditable
        spellcheck
        tabIndex={0}
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        onKeyDown={onKeyDown}
      />
      {editor && isFormatted(editor.html) && <div class="hint muted small">{t('descHint')}</div>}
    </div>
  )
}
