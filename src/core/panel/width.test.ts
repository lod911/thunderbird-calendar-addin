import { describe, expect, it } from 'vitest'
import { parseSettings } from '../settings/settings'
import {
  fitPanelWidth,
  MAX_PANEL_WIDTH,
  MIN_PANEL_WIDTH,
  PANEL_WIDTH,
  steppedPanelWidth,
} from './width'

describe('Breite des seitlichen Felds', () => {
  it('hält die Breite zwischen der schmalsten und der breitesten und rundet auf ganze Pixel', () => {
    expect(fitPanelWidth(431.6)).toBe(432)
    expect(fitPanelWidth(10)).toBe(MIN_PANEL_WIDTH)
    expect(fitPanelWidth(5000)).toBe(MAX_PANEL_WIDTH)
  })

  it('nimmt nicht mehr Platz, als ihm zusteht; schmaler als das schmalste Feld wird es nie', () => {
    expect(fitPanelWidth(700, 580)).toBe(580)
    expect(fitPanelWidth(700, 200)).toBe(MIN_PANEL_WIDTH)
    expect(fitPanelWidth(400, 2000)).toBe(400)
  })

  it('geht mit den Pfeiltasten in festen Schritten und bleibt an den Grenzen stehen', () => {
    expect(steppedPanelWidth(372, 1)).toBe(388)
    expect(steppedPanelWidth(372, -1)).toBe(356)
    expect(steppedPanelWidth(MIN_PANEL_WIDTH + 5, -1)).toBe(MIN_PANEL_WIDTH)
    expect(steppedPanelWidth(MAX_PANEL_WIDTH - 5, 1)).toBe(MAX_PANEL_WIDTH)
  })

  it('merkt die Breite in den Einstellungen; Unbrauchbares fällt auf die Vorgabe oder die Grenze', () => {
    expect(parseSettings({}).panelWidth).toBe(PANEL_WIDTH)
    expect(parseSettings({ panelWidth: 480 }).panelWidth).toBe(480)
    expect(parseSettings({ panelWidth: 'breit' }).panelWidth).toBe(PANEL_WIDTH)
    expect(parseSettings({ panelWidth: 50 }).panelWidth).toBe(MIN_PANEL_WIDTH)
    expect(parseSettings({ panelWidth: 9999 }).panelWidth).toBe(MAX_PANEL_WIDTH)
  })
})
