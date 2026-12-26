import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { item } from '../../../tests/support/items'
import { press, release } from '../../../tests/support/pointer'
import { at, type RenderedApp, renderApp } from '../../../tests/support/render-app'

let app: RenderedApp
afterEach(() => app?.unmount())

const HINT = 'Formatierung ist in Thunderbird und Outlook sichtbar, andere Apps zeigen reinen Text.'

const element = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const found = app.$<T>(selector)
  if (!found) throw new Error(`Nicht gefunden: ${selector}`)
  return found
}
const area = () => element('.panel [data-f="description"]')
const button = (command: string) =>
  element<HTMLButtonElement>(`.panel .desc [data-cmd="${command}"]`)
const commands = (bar: string) =>
  app.$$<HTMLButtonElement>(`.panel .desc ${bar} [data-cmd]`).map((entry) => entry.title)
const calls = (name: string) => app.source.callsOf(name)

/** Wartet, bis der nachgeladene Editor steht */
async function editor(): Promise<HTMLElement> {
  for (let round = 0; round < 100 && !app.$('.panel .desc .dtb'); round += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 20))
  }
  await app.settled()
  return area()
}
async function openNew(kind: 'event' | 'task' = 'task'): Promise<HTMLElement> {
  await app.click(`.tb [data-act="new-${kind}"]`)
  return editor()
}
async function open(id: string): Promise<HTMLElement> {
  release(press(element(`[data-item="${id}"]`)))
  await app.settled()
  return editor()
}
async function write(text: string): Promise<void> {
  area().focus()
  await userEvent.keyboard(text)
  await app.settled()
}
async function run(command: string): Promise<void> {
  const target = button(command)
  // Wie ein Klick mit der Maus: Die Markierung im Text bleibt stehen
  target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  target.click()
  await app.settled()
}
async function title(value: string): Promise<void> {
  const input = element<HTMLInputElement>('.panel [data-f="title"]')
  input.value = value
  input.dispatchEvent(new InputEvent('input', { bubbles: true }))
  await app.settled()
}
const save = () => app.click('.panel [data-act="save"]')
const noted = (fields: Partial<ReturnType<typeof item>>) =>
  item({ id: 'sitzung', title: 'Sitzung', startMs: at(12, 9), endMs: at(12, 10), ...fields })

describe('Beschreibung mit dem Editor-Baustein (K3.3)', () => {
  it('zeigt eine kleine Leiste und ein leeres Feld mit Platzhalter', async () => {
    app = await renderApp()

    const text = await openNew()

    expect(app.text('.panel label[for="lk-description"]')).toBe('Beschreibung')
    expect(text.isContentEditable).toBe(true)
    expect(text.getAttribute('role')).toBe('textbox')
    expect(text.getAttribute('aria-label')).toBe('Beschreibung')
    expect(text.dataset.placeholder).toBe('Notiz schreiben …')
    expect(commands('.dtb.main')).toEqual([
      'Fett (Ctrl+B)',
      'Kursiv (Ctrl+I)',
      'Unterstrichen (Ctrl+U)',
      'Aufzählung',
      'Nummerierte Liste',
      'Tabelle einfügen',
      'Formatierung entfernen',
      'Rückgängig (Ctrl+Z)',
      'Wiederholen (Ctrl+Y)',
    ])
    expect(app.$('.panel .desc .dtb.tbl')).toBeNull()
    expect(app.$('.panel .desc .hint')).toBeNull()
  })

  it('speichert Getipptes ohne Formatierung als reinen Text', async () => {
    app = await renderApp()
    await openNew()
    await title('Belege')

    await write('Erste Zeile{Enter}Zweite Zeile')
    await save()

    expect(calls('addItem')[0]?.[0]).toMatchObject({ descriptionText: 'Erste Zeile\nZweite Zeile' })
    expect(calls('addItem')[0]?.[0]).not.toHaveProperty('descriptionHtml')
    expect(app.$('.panel')).toBeNull()
  })

  it('formatiert mit Ctrl+B, sagt, wer das sieht, und speichert die formatierte Fassung', async () => {
    app = await renderApp()
    await openNew()
    await title('Belege')

    await write('Bitte {Control>}b{/Control}heute')

    expect(button('bold').getAttribute('aria-pressed')).toBe('true')
    expect(area().querySelector('b, strong')?.textContent).toBe('heute')
    expect(app.text('.panel .desc .hint')).toBe(HINT)

    await save()
    const [draft] = calls('addItem')[0] as [{ descriptionHtml: string }]
    expect(draft.descriptionHtml).toMatch(/Bitte <(b|strong)>heute<\/(b|strong)>/)
    expect(draft).not.toHaveProperty('descriptionText')
  })

  it('schaltet Fett, Kursiv und Unterstrichen über die Leiste', async () => {
    app = await renderApp()
    await openNew()
    await write('Wort')
    document.getSelection()?.selectAllChildren(area())
    await app.settled()

    await run('bold')
    await run('italic')
    await run('underline')

    expect(area().querySelector('b, strong')).not.toBeNull()
    expect(area().querySelector('i, em')).not.toBeNull()
    expect(area().querySelector('u')).not.toBeNull()
    expect(button('italic').getAttribute('aria-pressed')).toBe('true')

    await run('clear')

    expect(area().innerHTML).toBe('<p>Wort</p>')
    expect(button('bold').getAttribute('aria-pressed')).toBe('false')
    expect(app.$('.panel .desc .hint')).toBeNull()
  })

  it('macht aus Absätzen eine Aufzählung oder eine nummerierte Liste', async () => {
    app = await renderApp()
    await openNew()
    await write('Eins{Enter}Zwei')
    document.getSelection()?.selectAllChildren(area())
    await app.settled()

    await run('bullet')
    expect([...area().querySelectorAll('ul > li')].map((li) => li.textContent)).toEqual([
      'Eins',
      'Zwei',
    ])
    expect(button('bullet').getAttribute('aria-pressed')).toBe('true')

    await run('number')
    expect(area().querySelectorAll('ol > li')).toHaveLength(2)
    expect(area().querySelector('ul')).toBeNull()
  })

  it('fügt eine Tabelle ein und zeigt dann die Befehle für Zeilen und Spalten', async () => {
    app = await renderApp()
    await openNew()
    await write('Liste')

    await run('table')

    const table = element<HTMLTableElement>('.panel [data-f="description"] table')
    expect(table.rows).toHaveLength(3)
    expect(table.rows[0]?.cells).toHaveLength(3)
    expect(commands('.dtb.tbl')).toEqual([
      'Zeile darunter einfügen',
      'Spalte rechts einfügen',
      'Zeile löschen',
      'Spalte löschen',
      'Tabelle löschen',
    ])

    await run('row-add')
    await run('column-add')
    expect(table.rows).toHaveLength(4)
    expect(table.rows[0]?.cells).toHaveLength(4)

    await run('row-delete')
    await run('column-delete')
    expect(table.rows).toHaveLength(3)
    expect(table.rows[0]?.cells).toHaveLength(3)

    await run('table-delete')
    expect(area().querySelector('table')).toBeNull()
    expect(app.$('.panel .desc .dtb.tbl')).toBeNull()
  })

  it('geht mit Tab in die nächste Zelle', async () => {
    app = await renderApp()
    await openNew()
    await run('table')

    await write('A{Tab}B')

    const cells = [...area().querySelectorAll('table tr:first-child > *')]
    expect(cells.map((cell) => cell.textContent)).toEqual(['A', 'B', ''])
  })

  it('macht aus Text von Excel eine Tabelle', async () => {
    app = await renderApp()
    const text = await openNew()
    text.focus()
    const data = new DataTransfer()
    data.setData('text/plain', 'Name\tOrt\nAnna\tBern\n')

    // Firefox reicht die Daten eines selbst gebauten Ereignisses nicht durch: darum angehängt
    const paste = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(paste, 'clipboardData', { value: data })
    text.dispatchEvent(paste)
    await app.settled()

    const rows = [...text.querySelectorAll('table tr')]
    expect(rows.map((row) => [...row.children].map((cell) => cell.textContent))).toEqual([
      ['Name', 'Ort'],
      ['Anna', 'Bern'],
    ])
  })

  it('nimmt Schritte zurück und stellt sie wieder her', async () => {
    app = await renderApp()
    await openNew()
    expect(button('undo').disabled).toBe(true)
    expect(button('redo').disabled).toBe(true)

    await write('Hallo')
    await run('bullet')
    expect(button('undo').disabled).toBe(false)

    await run('undo')
    expect(area().querySelector('ul')).toBeNull()
    expect(button('redo').disabled).toBe(false)

    await run('redo')
    expect(area().querySelector('ul')).not.toBeNull()

    area().focus()
    await userEvent.keyboard('{Control>}z{/Control}')
    await app.settled()
    expect(area().querySelector('ul')).toBeNull()
  })

  it('formatiert beim Tippen: «- » beginnt eine Liste, «->» wird zum Pfeil', async () => {
    app = await renderApp()
    await openNew()

    await write('- Muster -> Beispiel')

    expect(area().querySelector('ul li')?.textContent).toBe('Muster → Beispiel')
  })

  it('lädt die formatierte Beschreibung eines Eintrags und speichert nur, was sich ändert', async () => {
    app = await renderApp({
      items: [
        noted({ descriptionText: 'Mit Nachdruck', descriptionHtml: '<p>Mit <b>Nachdruck</b></p>' }),
      ],
    })

    const text = await open('sitzung')

    expect(text.innerHTML).toBe('<p>Mit <strong>Nachdruck</strong></p>')
    expect(app.text('.panel .desc .hint')).toBe(HINT)

    await title('Runde')
    await save()

    expect(calls('modifyItem')[0]?.[1]).toEqual({ title: 'Runde' })
  })

  it('lädt reinen Text als Absätze', async () => {
    app = await renderApp({
      items: [noted({ descriptionText: 'Eins\nZwei', descriptionHtml: '' })],
    })

    const text = await open('sitzung')

    expect(text.innerHTML).toBe('<p>Eins</p><p>Zwei</p>')
    expect(app.$('.panel .desc .hint')).toBeNull()

    await write('{Control>}{End}{/Control}!')
    await save()

    expect(calls('modifyItem')[0]?.[1]).toEqual({ descriptionText: 'Eins\nZwei!' })
  })

  it('lädt aus fremdem HTML nichts Ausführbares und keine Bilder', async () => {
    const foreign =
      '<p onclick="window.hit = 1">Hallo <img src="https://example.org/a.png" alt="Logo">' +
      '<script>window.hit = 2</script><a href="javascript:window.hit = 3">Link</a></p>'
    app = await renderApp({
      items: [noted({ descriptionText: 'Hallo Link', descriptionHtml: foreign })],
    })

    const text = await open('sitzung')

    expect(text.querySelector('img, script, [onclick]')).toBeNull()
    expect(text.querySelector('a')?.getAttribute('href') ?? '').not.toContain('javascript')
    expect(text.textContent).toContain('Hallo')
    expect((window as { hit?: number }).hit).toBeUndefined()
  })

  it('lässt einen schreibgeschützten Eintrag nur lesen', async () => {
    app = await renderApp({
      items: [noted({ isReadOnly: true, descriptionText: 'Fest', descriptionHtml: '<p>Fest</p>' })],
    })

    release(press(element('[data-item="sitzung"]')))
    await app.settled()
    for (let round = 0; round < 100 && area().textContent !== 'Fest'; round += 1) {
      await new Promise<void>((resolve) => setTimeout(resolve, 20))
    }

    expect(area().textContent).toBe('Fest')
    expect(area().isContentEditable).toBe(false)
    expect(app.$('.panel .desc .dtb')).toBeNull()
  })

  it('zeigt die neuere Fassung von anderswo und sagt es (V35)', async () => {
    const before = noted({ descriptionText: 'Alt', descriptionHtml: '<p>Alt</p>' })
    app = await renderApp({ items: [before] })
    await open('sitzung')
    await write('{Control>}{End}{/Control} und meins')
    expect(app.$('.panel .desc .warn')).toBeNull()

    const elsewhere = {
      ...before,
      descriptionText: 'Von anderswo',
      descriptionHtml: '<p>Von anderswo</p>',
    }
    app.source.items = [elsewhere]
    app.source.emit({ what: 'modified', item: elsewhere })
    await app.settled()

    expect(area().innerHTML).toBe('<p>Von anderswo</p>')
    expect(app.text('.panel .desc .warn')).toBe(
      'Die Beschreibung wurde anderswo geändert. Du siehst die neuere Fassung.',
    )
  })
})
