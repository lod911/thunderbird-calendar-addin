// Das Rechtsklick-Menü am Eintrag (K3.4, V36). Es geht auch mit der Menütaste und Shift+F10 auf:
// Firefox meldet beides als `contextmenu`.
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Item } from '../../core/calendar/types'
import { itemMenu } from '../../core/menu/item-menu'
import { t } from '../app-context'
import { useDraftContext } from '../panel/panel-context'
import { useItemCommand } from './item-command'
import { PopMenu } from './PopMenu'

interface Opened {
  item: Item
  x: number
  y: number
  /** Der Eintrag, an dem das Menü hängt: Dorthin geht der Fokus zurück */
  origin: HTMLElement
}

interface Options {
  findItem(key: string): Item | undefined
  onEdit(item: Item): void
  onSelect(item: Item): void
  /** Nur im Tab der Aufgaben: Das Menü bietet «Im Kalender zeigen» an */
  showInCalendar?(item: Item): void
}

/** Hört auf Rechtsklicks an Einträgen und liefert das offene Menü zum Zeichnen */
export function useItemMenu(options: Options) {
  const [opened, setOpened] = useState<Opened | null>(null)
  const current = useRef(options)
  current.current = options

  useEffect(() => {
    const onContextMenu = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null
      const origin = target?.closest<HTMLElement>('[data-key]')
      // Im Overlay «Wann?» und in Fragen sind die Einträge nur Hintergrund
      if (!origin || origin.closest('[role="dialog"]')) return
      const item = current.current.findItem(origin.dataset.key ?? '')
      if (!item) return
      event.preventDefault()
      current.current.onSelect(item)
      // Über die Tastatur ausgelöst, fehlt die Stelle der Maus: dann unter dem Eintrag
      const box = origin.getBoundingClientRect()
      const hasPoint = event.clientX !== 0 || event.clientY !== 0
      setOpened({
        item,
        origin,
        x: hasPoint ? event.clientX : box.left + 8,
        y: hasPoint ? event.clientY : box.bottom,
      })
    }
    document.addEventListener('contextmenu', onContextMenu)
    return () => document.removeEventListener('contextmenu', onContextMenu)
  }, [])

  if (!opened) return null
  return (
    <ItemMenu
      {...opened}
      onClose={(keepsFocus) => {
        setOpened(null)
        if (keepsFocus && opened.origin.isConnected) opened.origin.focus()
      }}
      onEdit={current.current.onEdit}
      showInCalendar={current.current.showInCalendar}
    />
  )
}

interface Props extends Opened {
  /** @param keepsFocus Der Fokus geht zurück auf den Eintrag */
  onClose(keepsFocus: boolean): void
  onEdit(item: Item): void
  showInCalendar: ((item: Item) => void) | undefined
}

function ItemMenu({ item, x, y, onClose, onEdit, showInCalendar }: Props) {
  const commands = useItemCommand(onEdit, showInCalendar)
  const menu = itemMenu(item, useDraftContext(), t, {
    showsInCalendar: showInCalendar !== undefined,
  })
  return (
    <PopMenu
      title={menu.title}
      groups={menu.groups}
      x={x}
      y={y}
      onClose={onClose}
      onRun={(command) => commands.run(item, command)}
    />
  )
}
