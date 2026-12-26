// Der gemeinsame Dialog «Einstellungen», für sich allein: ohne die Stile und Dienste eines Add-ins.
import { render } from 'preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LINUS_CALENDAR_ID, LINUS_MAIL_ID, LINUS_SEARCH_ID } from './addons'
import {
  CLOSED_GROUPS_KEY,
  type OwnSettings,
  SettingsDialog,
  type SiblingAccess,
} from './SettingsDialog'
import type { SettingSection, SiblingSettings } from './settings'
import './settings-dialog.css'

const OWN_SECTIONS: SettingSection[] = [
  {
    id: 'general',
    title: 'Allgemein',
    fields: [
      {
        key: 'start',
        kind: 'select',
        label: 'Startbereich',
        value: 'today',
        options: [
          { value: 'today', label: 'Heute' },
          { value: 'plan', label: 'Planen' },
        ],
      },
      { key: 'sound', kind: 'check', label: 'Ton bei Erinnerung', value: false },
    ],
  },
  {
    id: 'views',
    title: 'Ansichten',
    fields: [
      { key: 'today', kind: 'color', label: 'Farbe für heute', value: '', fallback: '#1f6feb' },
    ],
  },
]

const mail = (): SiblingSettings => ({
  addonId: LINUS_MAIL_ID,
  name: 'Linus-Editor',
  sections: [
    {
      id: 'text',
      title: 'Text',
      fields: [
        {
          key: 'font',
          kind: 'select',
          label: 'Schriftart',
          value: 'Arial',
          options: [
            { value: 'Arial', label: 'Arial' },
            { value: 'Verdana', label: 'Verdana' },
          ],
        },
        { key: 'mark', kind: 'color', label: 'Farbe der Fundstellen', value: '' },
      ],
    },
  ],
})

const search = (): SiblingSettings => ({
  addonId: LINUS_SEARCH_ID,
  name: 'Linus-Suche',
  sections: [
    {
      id: 'use',
      title: 'Bedienung',
      fields: [{ key: 'quick', kind: 'check', label: 'Direkt suchen', value: true }],
    },
  ],
})

let host: HTMLElement
// Preact führt Effekte erst nach dem Zeichnen aus; danach kommen die Antworten der Add-ins
const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))
const settled = async () => {
  await frame()
  await frame()
}
const $ = <T extends HTMLElement>(selector: string) => host.querySelector<T>(selector)
const $$ = (selector: string) => [...host.querySelectorAll<HTMLElement>(selector)]
const tabs = () => $$('[role="tab"]').map((tab) => tab.textContent)
const groups = () => $$('.setn .grp').map((group) => group.textContent)
const group = (name: string) => {
  const found = $$('.setn .grp').find((candidate) => candidate.textContent === name)
  if (!found) throw new Error(`Gruppe «${name}» fehlt`)
  return found
}

interface Shown {
  changed: [string, string | boolean][]
  set: ReturnType<typeof vi.fn>
  onClose: ReturnType<typeof vi.fn>
}

async function show(
  answers: SiblingSettings[] = [mail(), search()],
  own: Partial<OwnSettings> = {},
): Promise<Shown> {
  const changed: Shown['changed'] = []
  const set = vi.fn(async (addonId: string) => answers.find((each) => each.addonId === addonId))
  const onClose = vi.fn()
  const siblings: SiblingAccess = {
    settings: async (addonId) => answers.find((each) => each.addonId === addonId) ?? null,
    setSetting: set as unknown as SiblingAccess['setSetting'],
  }
  render(
    <SettingsDialog
      own={{
        id: LINUS_CALENDAR_ID,
        name: 'Linus-Kalender',
        sections: OWN_SECTIONS,
        change: (key, value) => changed.push([key, value]),
        ...own,
      }}
      siblings={siblings}
      siblingHint={(_, name) => `Gehört zu ${name}.`}
      onClose={onClose}
    />,
    host,
  )
  await settled()
  return { changed, set, onClose }
}

beforeEach(() => {
  localStorage.removeItem(CLOSED_GROUPS_KEY)
  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => {
  render(null, host)
  host.remove()
})

describe('Aufbau: Seitenleiste links, je Add-in eine Gruppe', () => {
  it('zeigt das eigene Add-in zuerst, dann die anderen in fester Reihenfolge', async () => {
    await show([search(), mail()])
    expect(groups()).toEqual(['Linus-Kalender', 'Linus-Editor', 'Linus-Suche'])
    expect(tabs()).toEqual(['Allgemein', 'Ansichten', 'Text', 'Bedienung'])
    expect($('[role="tab"][aria-selected="true"]')?.textContent).toBe('Allgemein')
  })

  it('stellt die Abschnitte links neben den Inhalt, auch ohne Stile des Add-ins', async () => {
    await show()
    const side = $('.setn')?.getBoundingClientRect()
    const panel = $('.tabp')?.getBoundingClientRect()
    const dialog = $('[role="dialog"]')
    expect(side && panel && side.right <= panel.left).toBe(true)
    expect(dialog && getComputedStyle(dialog).backgroundColor).not.toBe('rgba(0, 0, 0, 0)')
    expect(dialog?.getBoundingClientRect().width).toBeGreaterThan(600)
  })

  it('lässt die Gruppe eines Add-ins weg, das nicht antwortet', async () => {
    await show([search()])
    expect(groups()).toEqual(['Linus-Kalender', 'Linus-Suche'])
  })

  it('zeigt unter den Abschnitten eines anderen Add-ins, wem sie gehören', async () => {
    await show()
    $$('[role="tab"]')[2]?.click()
    await settled()
    expect($('.tabp .hint')?.textContent).toBe('Gehört zu Linus-Editor.')
  })
})

describe('Gruppen einklappen', () => {
  it('klappt die Abschnitte eines Add-ins mit einem Klick auf seinen Namen ein und wieder aus', async () => {
    await show()
    expect(group('Linus-Editor').getAttribute('aria-expanded')).toBe('true')

    group('Linus-Editor').click()
    await settled()
    expect(tabs()).toEqual(['Allgemein', 'Ansichten', 'Bedienung'])
    expect(group('Linus-Editor').getAttribute('aria-expanded')).toBe('false')

    group('Linus-Editor').click()
    await settled()
    expect(tabs()).toEqual(['Allgemein', 'Ansichten', 'Text', 'Bedienung'])
  })

  it('klappt auch die eigene Gruppe ein; der gewählte Abschnitt bleibt rechts stehen', async () => {
    await show()
    group('Linus-Kalender').click()
    await settled()
    expect(tabs()).toEqual(['Text', 'Bedienung'])
    expect($('.tabp [data-k="start"]')).not.toBeNull()
  })

  it('merkt sich die eingeklappten Gruppen bis zum nächsten Öffnen', async () => {
    await show()
    group('Linus-Suche').click()
    await settled()
    render(null, host)

    await show()
    expect(tabs()).toEqual(['Allgemein', 'Ansichten', 'Text'])
    expect(group('Linus-Suche').getAttribute('aria-expanded')).toBe('false')
  })

  it('übergeht mit den Pfeiltasten, was eingeklappt ist', async () => {
    await show()
    group('Linus-Editor').click()
    await settled()
    const press = async (key: string) => {
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
      await settled()
    }
    $<HTMLElement>('[role="tab"]')?.focus()
    await press('ArrowDown')
    await press('ArrowDown')
    expect(document.activeElement?.textContent).toBe('Bedienung')
    await press('ArrowDown')
    expect(document.activeElement?.textContent).toBe('Allgemein')
  })

  it('klappt die Gruppe auf, wenn ein Treffer der Suche in sie führt', async () => {
    const About = () => <p>Version 1</p>
    await show([], {
      extras: [{ id: 'about', title: 'Über', load: async () => ({ default: About }) }],
    })
    group('Linus-Kalender').click()
    await settled()
    const field = $<HTMLInputElement>('input[type="search"]')
    if (!field) throw new Error('Suchfeld fehlt')
    field.value = 'über'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await settled()

    $<HTMLElement>('[data-open="about"]')?.click()
    await settled()
    await settled()

    expect(group('Linus-Kalender').getAttribute('aria-expanded')).toBe('true')
    expect($('[role="tab"][aria-selected="true"]')?.textContent).toBe('Über')
    expect($('.tabp')?.textContent).toBe('Version 1')
  })
})

describe('Ändern: gespeichert wird beim Add-in, dem die Einstellung gehört', () => {
  const pick = async (selector: string, value: string) => {
    const field = $<HTMLSelectElement>(selector)
    if (!field) throw new Error(`${selector} fehlt`)
    field.value = value
    field.dispatchEvent(new Event('change', { bubbles: true }))
    await settled()
  }

  it('gibt eine eigene Änderung dem eigenen Add-in', async () => {
    const { changed, set } = await show()
    await pick('select[data-k="start"]', 'plan')
    $<HTMLInputElement>('input[data-k="sound"]')?.click()
    await settled()
    expect(changed).toEqual([
      ['start', 'plan'],
      ['sound', true],
    ])
    expect(set).not.toHaveBeenCalled()
  })

  it('schickt die Änderung an einer fremden Einstellung an deren Add-in', async () => {
    const { changed, set } = await show()
    $$('[role="tab"]')[2]?.click()
    await settled()
    await pick('select[data-mk="font"]', 'Verdana')
    expect(set).toHaveBeenCalledWith(LINUS_MAIL_ID, 'font', 'Verdana')
    expect(changed).toEqual([])
  })

  it('räumt die Gruppe eines Add-ins weg, das auf die Änderung nicht mehr antwortet', async () => {
    const { set } = await show()
    set.mockResolvedValue(undefined)
    $$('[role="tab"]')[2]?.click()
    await settled()
    await pick('select[data-mk="font"]', 'Verdana')
    expect(groups()).toEqual(['Linus-Kalender', 'Linus-Suche'])
    // Der gewählte Abschnitt ist weg: Rechts steht wieder der erste eigene
    expect($('[role="tab"][aria-selected="true"]')?.textContent).toBe(tabs()[0])
  })

  it('zeigt bei einer Farbe ohne eigene Wahl die Vorgabe, wo das Add-in sie nennt', async () => {
    await show()
    $$('[role="tab"]')[1]?.click()
    await settled()
    const own = $<HTMLInputElement>('input[data-k="today"]')
    expect(own?.value).toBe('#1f6feb')
    expect(own?.classList.contains('unset')).toBe(false)
    expect($<HTMLButtonElement>('[data-reset="today"]')?.disabled).toBe(true)

    $$('[role="tab"]')[2]?.click()
    await settled()
    expect($<HTMLInputElement>('input[data-mk="mark"]')?.classList.contains('unset')).toBe(true)
  })
})

describe('Suche über alle Add-ins', () => {
  it('findet eine Einstellung eines anderen Add-ins und nennt dessen Namen', async () => {
    await show()
    const field = $<HTMLInputElement>('input[type="search"]')
    if (!field) throw new Error('Suchfeld fehlt')
    field.value = 'schrift'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await settled()
    expect($$('.fnd h3').map((heading) => heading.textContent)).toEqual(['Linus-Editor · Text'])
    expect($('.fnd mark')?.textContent).toBe('Schrift')
  })
})

describe('Gleich in jedem Add-in', () => {
  // Jedes Add-in hat eigene Regeln für Knöpfe, Zeilen und Beschriftungen; im Dialog gelten sie nicht
  const HOSTILE = `
    .row { position: absolute; left: 0; right: 0; border-bottom: 3px solid red; }
    .tabs { display: flex; flex-direction: row; border-bottom: 3px solid red; }
    .hint { background: red; font-size: 30px; }
    button { background: red; padding: 30px; min-height: 90px; border: 4px solid red; }
    label { display: block; font-size: 40px; padding: 30px; }
    select, input { font-size: 40px; }
    h2 { font-size: 60px; margin: 50px; }
    p { margin: 40px; }
  `
  const boxOf = (selector: string) => {
    const found = $(selector)
    if (!found) throw new Error(`${selector} fehlt`)
    return found.getBoundingClientRect()
  }
  const measure = () => ({
    dialog: boxOf('[role="dialog"]').toJSON(),
    row: boxOf('.tabp .row').toJSON(),
    tab: boxOf('[role="tab"]').toJSON(),
    group: boxOf('.grp').toJSON(),
    title: boxOf('h2').toJSON(),
    select: boxOf('.tabp select').toJSON(),
    close: boxOf('[data-act="close"]').toJSON(),
  })

  it('sieht mit den Regeln eines Add-ins genau so aus wie ohne', async () => {
    await show()
    const plain = measure()
    const tabBackground = getComputedStyle(
      $('[role="tab"]:not([aria-selected="true"])') as Element,
    ).backgroundColor

    const style = document.createElement('style')
    style.textContent = HOSTILE
    document.head.append(style)
    await settled()
    try {
      expect(measure()).toEqual(plain)
      expect(
        getComputedStyle($('[role="tab"]:not([aria-selected="true"])') as Element).backgroundColor,
      ).toBe(tabBackground)
      const row = boxOf('.tabp .row')
      const panel = boxOf('.tabp')
      expect(row.left >= panel.left && row.right <= panel.right).toBe(true)
    } finally {
      style.remove()
    }
  })

  it('lässt dem Add-in die Gestaltung seiner eigenen Abschnitte', async () => {
    const About = () => <p class="mine">Version 1</p>
    const style = document.createElement('style')
    style.textContent = '.mine { margin-left: 37px; }'
    document.head.append(style)
    try {
      await show([], {
        sections: [],
        extras: [{ id: 'about', title: 'Über', load: async () => ({ default: About }) }],
      })
      await settled()
      expect(getComputedStyle($('.mine') as Element).marginLeft).toBe('37px')
    } finally {
      style.remove()
    }
  })
})

describe('Schliessen', () => {
  it('schliesst mit Escape und mit einem Klick neben den Dialog', async () => {
    const { onClose } = await show()
    $('[role="dialog"]')?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    )
    expect(onClose).toHaveBeenCalledTimes(1)
    $('.lsd')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})
