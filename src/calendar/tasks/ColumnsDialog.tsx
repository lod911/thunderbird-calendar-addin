// Dialog «Spalten Anzeige anpassen»: ein- und ausblenden, mit dem Griff oder den Pfeilen ordnen.
import { useRef, useState } from 'preact/hooks'
import { columnTitle } from '../../core/tasks/table'
import {
  type ColumnId,
  moveColumn,
  type TaskView,
  toggleVisible,
  visibleColumns,
} from '../../core/tasks/task-view'
import { t } from '../app-context'
import { useDialog } from '../feedback/use-dialog'
import { Icon } from '../icons'

interface Props {
  view: TaskView
  onView(view: TaskView): void
  onClose(): void
}

export function ColumnsDialog({ view, onView, onClose }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const onKeyDown = useDialog(root, onClose)
  const [dragged, setDragged] = useState<ColumnId | null>(null)
  const isLastShown = visibleColumns(view).length === 1

  /** Die Zeile unter dem Zeiger: Dorthin rückt die gezogene Spalte */
  const indexAt = (y: number): number => {
    const lines = [...(list.current?.children ?? [])]
    const index = lines.findIndex((line) => y < line.getBoundingClientRect().bottom)
    return index < 0 ? lines.length - 1 : index
  }

  return (
    <div
      class="scrim"
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        class="dlg tcols"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tcols-title"
        tabIndex={-1}
        ref={root}
        onKeyDown={onKeyDown}
      >
        <h2 id="tcols-title">{t('tasksColumnsTitle')}</h2>
        <ul ref={list}>
          {view.columns.map((column, index) => {
            const title = columnTitle(column.id, t)
            return (
              <li key={column.id} data-col={column.id} class={dragged === column.id ? 'drag' : ''}>
                <span
                  class="grip"
                  title={t('tasksColumnDrag', title)}
                  aria-hidden="true"
                  onPointerDown={(event) => {
                    event.preventDefault()
                    try {
                      event.currentTarget.setPointerCapture(event.pointerId)
                    } catch {
                      // Ohne echten Zeiger gibt es nichts festzuhalten
                    }
                    setDragged(column.id)
                  }}
                  onPointerMove={(event) => {
                    if (dragged !== column.id) return
                    const to = indexAt(event.clientY)
                    if (to !== index) onView(moveColumn(view, column.id, to))
                  }}
                  onPointerUp={() => setDragged(null)}
                  onPointerCancel={() => setDragged(null)}
                >
                  ⠿
                </span>
                <label>
                  <input
                    type="checkbox"
                    checked={column.visible}
                    disabled={column.visible && isLastShown}
                    onChange={() => onView(toggleVisible(view, column.id))}
                  />
                  {title}
                </label>
                <button
                  type="button"
                  class="ib"
                  data-move="up"
                  aria-label={t('tasksColumnUp', title)}
                  title={t('tasksColumnUp', title)}
                  disabled={index === 0}
                  onClick={() => onView(moveColumn(view, column.id, index - 1))}
                >
                  <span aria-hidden="true">▲</span>
                </button>
                <button
                  type="button"
                  class="ib"
                  data-move="down"
                  aria-label={t('tasksColumnDown', title)}
                  title={t('tasksColumnDown', title)}
                  disabled={index === view.columns.length - 1}
                  onClick={() => onView(moveColumn(view, column.id, index + 1))}
                >
                  <span aria-hidden="true">▼</span>
                </button>
              </li>
            )
          })}
        </ul>
        <div class="acts">
          <button type="button" class="btn pri" data-act="close" onClick={onClose}>
            <Icon name="check" />
            {t('buttonClose')}
          </button>
        </div>
      </div>
    </div>
  )
}
