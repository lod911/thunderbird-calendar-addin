// Das Rechtsklick-Menü am Eintrag (K3.4, V36). Es geht auch mit der Menütaste und Shift+F10 auf:
// Firefox meldet beides als `contextmenu`.
import { Fragment } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Item } from '../../core/calendar/types'
import { describeChange } from '../../core/drag/drop-rule'
import { describeWhen } from '../../core/format/format'
import { conversionOf, type ItemCommand, itemMenu } from '../../core/menu/item-menu'
import { quickShift } from '../../core/shift/quick-shift'
import { useActions } from '../actions'
import { t } from '../app-context'
import { Icon } from '../icons'
import { useDraftContext } from '../panel/panel-context'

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
}

const EDGE = 4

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
    />
  )
}

interface Props extends Opened {
  /** @param keepsFocus Der Fokus geht zurück auf den Eintrag */
  onClose(keepsFocus: boolean): void
  onEdit(item: Item): void
}

function ItemMenu({ item, x, y, onClose, onEdit }: Props) {
  const actions = useActions()
  const context = useDraftContext()
  const root = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState({ left: x, top: y })
  const menu = itemMenu(item, context, t)
  const close = useRef(onClose)
  close.current = onClose

  // Das Menü bleibt im Fenster; der erste Befehl hat den Fokus
  useLayoutEffect(() => {
    const box = root.current
    if (!box) return
    setPlace({
      left: Math.max(EDGE, Math.min(x, window.innerWidth - box.offsetWidth - EDGE)),
      top: Math.max(EDGE, Math.min(y, window.innerHeight - box.offsetHeight - EDGE)),
    })
    box.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  }, [x, y])

  useEffect(() => {
    const outside = (event: Event) => {
      if (!(event.target instanceof Node && root.current?.contains(event.target))) {
        close.current(false)
      }
    }
    const away = () => close.current(false)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('wheel', outside, true)
    window.addEventListener('blur', away)
    window.addEventListener('resize', away)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('wheel', outside, true)
      window.removeEventListener('blur', away)
      window.removeEventListener('resize', away)
    }
  }, [])

  function run(command: ItemCommand) {
    onClose(true)
    if (command.id === 'edit') return onEdit(item)
    if (command.id === 'toggle') return void actions.toggleDone(item)
    if (command.id === 'shift') {
      const changes = quickShift(item, command.key, context)
      if (Object.keys(changes).length === 0) return
      return void actions.change(item, changes, describeChange(item, changes, t))
    }
    const { target, changes } = conversionOf(item, context)
    // Ein Vorkommen lässt sich nicht allein umwandeln: Die Meldung sagt, dass es alle trifft (V130)
    const scope = item.recurrenceId === null ? '' : t('toastAllOccurrences')
    void actions.move(
      item,
      target,
      changes,
      (entry) =>
        t(
          command.type === 'task' ? 'toastToTask' : 'toastToEvent',
          entry.title,
          describeWhen(entry, t),
        ) + scope,
    )
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const lines = [...(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
    const index = lines.indexOf(document.activeElement as HTMLElement)
    const go = (to: number) => {
      event.preventDefault()
      lines[(to + lines.length) % lines.length]?.focus()
    }
    if (event.key === 'ArrowDown') go(index + 1)
    else if (event.key === 'ArrowUp') go(index - 1)
    else if (event.key === 'Home') go(0)
    else if (event.key === 'End') go(lines.length - 1)
    else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault()
      event.stopPropagation()
      onClose(true)
    }
  }

  return (
    <div
      ref={root}
      class="ctx"
      role="menu"
      aria-label={menu.title}
      style={{ left: `${place.left}px`, top: `${place.top}px` }}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div class="lb">{menu.title}</div>
      {menu.groups.map((group, index) => (
        <Fragment key={group.label ?? index}>
          {index > 0 && <hr />}
          {group.label && <div class="lb">{group.label}</div>}
          {group.entries.map((entry) => (
            <button
              key={entry.label}
              type="button"
              role="menuitem"
              data-cmd={entry.command.id}
              onClick={() => run(entry.command)}
            >
              <Icon name={entry.icon} />
              {entry.label}
            </button>
          ))}
        </Fragment>
      ))}
    </div>
  )
}
