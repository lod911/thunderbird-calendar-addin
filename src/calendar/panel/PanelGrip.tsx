// Der Griff an der linken Kante des seitlichen Felds: Mit ihm stellt der Mensch die Breite ein.
// Gemerkt wird sie in den Einstellungen; so gilt sie im Kalender-Tab und im Tab der Aufgaben.
import type { RefObject, VNode } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import {
  fitPanelWidth,
  MAX_PANEL_WIDTH,
  MIN_PANEL_WIDTH,
  PANEL_REST,
  PANEL_WIDTH,
  steppedPanelWidth,
} from '../../core/panel/width'
import { t, useApp } from '../app-context'

/**
 * @param panel das seitliche Feld
 * @returns die Breite, die das Feld jetzt haben soll, und den Griff; im Fenster bei der Mail gibt
 *   es keinen Griff, dort ist das Feld das ganze Fenster
 */
export function usePanelGrip(panel: RefObject<HTMLElement | null>): {
  width: number
  grip: VNode | null
} {
  const { settings, updateSettings, mailWindow } = useApp()
  /** Die Breite während des Ziehens; gemerkt wird erst beim Loslassen */
  const [live, setLive] = useState<number | null>(null)
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])
  // Die gemerkte Breite ist angekommen: Ab jetzt gilt wieder sie
  useEffect(() => setLive(null), [settings.panelWidth])

  const width = live ?? settings.panelWidth
  if (mailWindow) return { width, grip: null }

  /** So breit ist das Feld gerade wirklich: In einem schmalen Fenster kann das weniger sein */
  const shown = () => panel.current?.getBoundingClientRect().width ?? width
  /** Neben der Ansicht lässt das Feld ihr Platz; liegt es über ihr, darf es die ganze Breite nehmen */
  const room = () => {
    const parent = panel.current?.parentElement
    if (!panel.current || !parent) return MAX_PANEL_WIDTH
    const isOver = getComputedStyle(panel.current).position === 'absolute'
    return parent.clientWidth - (isOver ? 0 : PANEL_REST)
  }

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return
    event.preventDefault()
    stop.current?.()
    const from = { x: event.clientX, width: shown(), room: room() }
    let latest: number | null = null
    const move = (moved: PointerEvent) => {
      latest = fitPanelWidth(from.width + from.x - moved.clientX, from.room)
      setLive(latest)
    }
    const end = () => {
      stop.current?.()
      if (latest !== null) updateSettings({ panelWidth: latest })
    }
    stop.current = () => {
      stop.current = null
      document.removeEventListener('pointermove', move)
      document.removeEventListener('pointerup', end)
      document.removeEventListener('pointercancel', end)
      document.body.classList.remove('resizing')
    }
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', end)
    document.addEventListener('pointercancel', end)
    document.body.classList.add('resizing')
  }

  const onKeyDown = (event: KeyboardEvent) => {
    // Das Feld liegt rechts: Nach links wird es breiter
    const direction = event.key === 'ArrowLeft' ? 1 : event.key === 'ArrowRight' ? -1 : null
    if (direction === null) return
    event.preventDefault()
    event.stopPropagation()
    updateSettings({ panelWidth: steppedPanelWidth(shown(), direction, room()) })
  }

  return {
    width,
    grip: (
      // biome-ignore lint/a11y/useSemanticElements: ein Griff zum Ziehen, kein Trennstrich im Text
      <div
        class="prz"
        role="separator"
        aria-orientation="vertical"
        aria-label={t('panelWidthLabel')}
        aria-valuenow={width}
        aria-valuemin={MIN_PANEL_WIDTH}
        aria-valuemax={MAX_PANEL_WIDTH}
        title={t('panelWidthHint')}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onKeyDown={onKeyDown}
        onDblClick={() => updateSettings({ panelWidth: PANEL_WIDTH })}
      />
    ),
  }
}
