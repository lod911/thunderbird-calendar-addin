import { describe, expect, it } from 'vitest'
import { dropPlace, moveColumnBeside, stepColumn } from './column-order'
import { startView, toggleVisible, visibleColumns } from './task-view'

const order = (view: ReturnType<typeof startView>) => view.columns.map((column) => column.id)

describe('Spalte neben eine andere stellen', () => {
  it('stellt die Spalte vor die Zielspalte', () => {
    const view = moveColumnBeside(startView(), 'status', 'title', 'before')

    expect(visibleColumns(view).slice(0, 3)).toEqual(['status', 'title', 'due'])
  })

  it('stellt die Spalte hinter die Zielspalte', () => {
    const view = moveColumnBeside(startView(), 'title', 'calendar', 'after')

    expect(visibleColumns(view).slice(0, 4)).toEqual(['due', 'calendar', 'title', 'status'])
  })

  it('lässt ausgeblendete Spalten, wo sie sind', () => {
    // Am Start stehen «mail», «reminder» und «done» ausgeblendet zwischen «waiting» und «modified»
    const view = moveColumnBeside(startView(), 'title', 'modified', 'before')

    expect(order(view).slice(-5)).toEqual(['mail', 'reminder', 'done', 'title', 'modified'])
  })

  it('gibt dieselbe Ansicht zurück, wenn sich nichts ändert', () => {
    const view = startView()

    expect(moveColumnBeside(view, 'due', 'due', 'before')).toBe(view)
    expect(moveColumnBeside(view, 'due', 'title', 'after')).toBe(view)
    expect(moveColumnBeside(view, 'due', 'calendar', 'before')).toBe(view)
  })

  it('behält Breite und Sichtbarkeit der verschobenen Spalte', () => {
    const start = startView()
    const wide = {
      ...start,
      columns: start.columns.map((column) =>
        column.id === 'status' ? { ...column, width: 300 } : column,
      ),
    }

    const view = moveColumnBeside(wide, 'status', 'title', 'before')

    expect(view.columns[0]).toEqual({ id: 'status', visible: true, width: 300 })
    expect(view.sort).toBe(wide.sort)
  })
})

describe('Spalte mit der Tastatur um eine Stelle schieben', () => {
  it('tauscht mit der sichtbaren Nachbarin', () => {
    expect(visibleColumns(stepColumn(startView(), 'due', -1)).slice(0, 2)).toEqual(['due', 'title'])
    expect(visibleColumns(stepColumn(startView(), 'due', 1)).slice(0, 3)).toEqual([
      'title',
      'calendar',
      'due',
    ])
  })

  it('überspringt ausgeblendete Spalten', () => {
    const view = toggleVisible(startView(), 'due')

    expect(visibleColumns(stepColumn(view, 'title', 1)).slice(0, 2)).toEqual(['calendar', 'title'])
  })

  it('bleibt am Rand stehen', () => {
    const view = startView()

    expect(stepColumn(view, 'title', -1)).toBe(view)
    expect(stepColumn(view, 'modified', 1)).toBe(view)
  })
})

describe('Wohin eine gezogene Spalte fällt', () => {
  const boxes = [
    { id: 'title', left: 40, right: 240 },
    { id: 'due', left: 240, right: 340 },
    { id: 'status', left: 340, right: 440 },
  ] as const

  it('fällt vor die Spalte, in deren linker Hälfte der Zeiger steht', () => {
    expect(dropPlace(boxes, 250)).toEqual({ id: 'due', side: 'before' })
  })

  it('fällt in der rechten Hälfte vor die nächste Spalte, in der letzten hinter sie', () => {
    expect(dropPlace(boxes, 300)).toEqual({ id: 'status', side: 'before' })
    expect(dropPlace(boxes, 430)).toEqual({ id: 'status', side: 'after' })
  })

  it('fällt links und rechts der Tabelle an den Rand', () => {
    expect(dropPlace(boxes, -20)).toEqual({ id: 'title', side: 'before' })
    expect(dropPlace(boxes, 2000)).toEqual({ id: 'status', side: 'after' })
  })

  it('kennt ohne Spalten keinen Platz', () => {
    expect(dropPlace([], 100)).toBeNull()
  })
})
