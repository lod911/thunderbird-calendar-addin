// Bedient das Feld für Termine und Aufgaben in der gezeichneten Seite, wie es der User tut.
import { userEvent } from 'vitest/browser'
import { press, release } from './pointer'
import type { RenderedApp } from './render-app'

/** @param running Die gerade gezeichnete Seite; jeder Test zeichnet seine eigene */
export function panelOf(running: () => RenderedApp) {
  const element = <T extends HTMLElement = HTMLElement>(selector: string): T => {
    const found = running().$<T>(selector)
    if (!found) throw new Error(`Nicht gefunden: ${selector}`)
    return found
  }
  const field = (name: string) => element<HTMLInputElement>(`.panel [data-f="${name}"]`)
  const texts = (selector: string) =>
    running()
      .$$(selector)
      .map((found) => found.textContent)

  async function type(name: string, value: string, event = 'input'): Promise<void> {
    const input = field(name)
    input.focus()
    input.value = value
    input.dispatchEvent(new InputEvent(event, { bubbles: true }))
    await running().settled()
  }
  async function keyboard(text: string): Promise<void> {
    await userEvent.keyboard(text)
    await running().settled()
  }
  /** Die Beschreibung; der Editor wird beim ersten Mal nachgeladen */
  async function description(): Promise<HTMLElement> {
    for (let round = 0; round < 100 && !running().$('.panel .desc .dtb'); round += 1) {
      await new Promise<void>((resolve) => setTimeout(resolve, 20))
    }
    await running().settled()
    return field('description')
  }
  /** Schreibt in die Beschreibung */
  async function write(text: string): Promise<void> {
    ;(await description()).focus()
    await keyboard(text)
  }
  async function open(id: string): Promise<void> {
    release(press(element(`[data-item="${id}"]`)))
    await running().settled()
  }

  return {
    element,
    field,
    texts,
    type,
    keyboard,
    description,
    write,
    open,
    title: () => field('title').value,
    openNew: (kind: 'event' | 'task') => running().click(`.tb [data-act="new-${kind}"]`),
    act: (name: string) => running().click(`.panel [data-act="${name}"]`),
    /** Die bleibenden Meldungen, die neueste zuerst */
    kept: () => texts('.toast.kept .msg'),
  }
}
