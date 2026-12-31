// Der Ordnerbaum eines Kontos mit Suchfeld. Bedienung wie bei jedem Baum: Pfeile bewegen, klappen
// auf und zu, Leertaste und Enter wählen.
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { FolderIcon } from './FolderIcon'
import { Marked, SearchContext } from './Marked'
import type { QuickActionsTexts } from './quick-action-texts'
import { type FolderPlace, folderRows, type QuickActionFolder } from './quick-actions'

interface FolderTreeProps {
  folders: readonly QuickActionFolder[]
  places: ReadonlyMap<string, FolderPlace>
  /** Pfad des gewählten Ordners */
  selected: string | undefined
  label: string
  /** Kennung des Elements, das sagt, was an der Wahl nicht stimmt */
  problemId: string | undefined
  texts: QuickActionsTexts
  onSelect(path: string): void
}

export function FolderTree({
  folders,
  places,
  selected,
  label,
  problemId,
  texts,
  onSelect,
}: FolderTreeProps) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () => new Set(selected === undefined ? [] : places.get(selected)?.parents),
  )
  const [current, setCurrent] = useState(selected)
  const tree = useRef<HTMLDivElement>(null)
  const rows = useMemo(() => folderRows(folders, open, query), [folders, open, query])
  // Genau eine Zeile ist mit Tab erreichbar: die zuletzt benutzte, sonst die gewählte oder erste
  const indexOf = (path: string | undefined) => rows.findIndex((row) => row.path === path)
  const reachable = Math.max(indexOf(current) === -1 ? indexOf(selected) : indexOf(current), 0)

  // Beim Öffnen ist der gewählte Ordner zu sehen
  useLayoutEffect(() => {
    tree.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'center' })
  }, [])

  const setIsOpen = (path: string, isOpen: boolean) => {
    const next = new Set(open)
    if (isOpen) next.add(path)
    else next.delete(path)
    setOpen(next)
  }
  const focusRow = (index: number) => {
    const row = rows[index]
    const node = tree.current?.children[index]
    if (!row || !(node instanceof HTMLElement)) return
    setCurrent(row.path)
    node.focus()
  }
  const onRowKey = (event: KeyboardEvent, index: number) => {
    const row = rows[index]
    if (!row || event.ctrlKey || event.altKey || event.metaKey) return
    const parent = () => {
      const above = rows.slice(0, index)
      return above.findLastIndex(({ level }) => level < row.level)
    }
    const isSearching = query.trim() !== ''
    const actions: Record<string, () => void> = {
      ArrowDown: () => focusRow(index + 1),
      ArrowUp: () => focusRow(index - 1),
      Home: () => focusRow(0),
      End: () => focusRow(rows.length - 1),
      ArrowRight: () => {
        if (row.isOpen === false) setIsOpen(row.path, true)
        else if (row.isOpen) focusRow(index + 1)
      },
      ArrowLeft: () => {
        // Während der Suche ist immer alles aufgeklappt
        if (row.isOpen && !isSearching) setIsOpen(row.path, false)
        else focusRow(parent())
      },
      Enter: () => onSelect(row.path),
      ' ': () => onSelect(row.path),
    }
    const act = actions[event.key]
    if (!act) return
    event.preventDefault()
    act()
  }

  return (
    <div class="qpick">
      <input
        type="search"
        class="qfind"
        aria-label={texts.folderSearch}
        placeholder={texts.folderSearchShort}
        value={query}
        onInput={(event) => setQuery(event.currentTarget.value)}
        onKeyDown={(event) => {
          // Enter im Suchfeld würde sonst schon speichern
          if (event.key !== 'ArrowDown' && event.key !== 'Enter') return
          event.preventDefault()
          focusRow(query.trim() === '' ? reachable : 0)
        }}
      />
      {rows.length === 0 ? (
        <p class="qtree none" role="status">
          {folders.length === 0 ? texts.noFolders : texts.folderNone}
        </p>
      ) : (
        <SearchContext.Provider value={query}>
          <div
            class="qtree"
            role="tree"
            aria-label={label}
            aria-invalid={problemId !== undefined}
            aria-describedby={problemId}
            ref={tree}
          >
            {rows.map((row, index) => (
              <div
                key={row.path}
                class="qfo"
                role="treeitem"
                data-path={row.path}
                aria-level={row.level}
                aria-posinset={row.position}
                aria-setsize={row.size}
                aria-expanded={row.isOpen ?? undefined}
                aria-selected={row.path === selected}
                tabIndex={index === reachable ? 0 : -1}
                style={{ paddingLeft: `${(row.level - 1) * 16}px` }}
                onClick={() => {
                  setCurrent(row.path)
                  onSelect(row.path)
                }}
                onKeyDown={(event) => onRowKey(event, index)}
              >
                {/* Für die Maus; mit der Tastatur klappen die Pfeile, und die Zeile sagt ihren Stand */}
                <span
                  class={row.isOpen === null ? 'tw leaf' : 'tw'}
                  aria-hidden="true"
                  onClick={(event) => {
                    if (row.isOpen === null) return
                    event.stopPropagation()
                    setIsOpen(row.path, !row.isOpen)
                  }}
                />
                <FolderIcon />
                <span class="qfn">
                  <Marked text={row.name} />
                </span>
              </div>
            ))}
          </div>
        </SearchContext.Provider>
      )}
    </div>
  )
}
