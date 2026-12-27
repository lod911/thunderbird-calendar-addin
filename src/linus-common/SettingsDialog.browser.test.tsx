// Der gemeinsame Dialog «Einstellungen», für sich allein: ohne die Stile und Dienste eines Add-ins.
import { render } from 'preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LinusAbout } from './about'
import { LINUS_CALENDAR_ID, LINUS_MAIL_ID, LINUS_SEARCH_ID, LINUS_VIEWER_ID } from './addons'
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
      {
        key: 'sound',
        kind: 'check',
        label: 'Ton bei Erinnerung',
        value: false,
        tip: 'Spielt den Ton des Systems.',
      },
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
  more: { about?: SiblingAccess['about']; openLink?(url: string): void; asPage?: boolean } = {},
): Promise<Shown> {
  const changed: Shown['changed'] = []
  const set = vi.fn(async (addonId: string) => answers.find((each) => each.addonId === addonId))
  const onClose = vi.fn()
  const siblings: SiblingAccess = {
    settings: async (addonId) => answers.find((each) => each.addonId === addonId) ?? null,
    setSetting: set as unknown as SiblingAccess['setSetting'],
    ...(more.about && { about: more.about }),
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
      {...(more.openLink && { openLink: more.openLink })}
      {...(more.asPage && { asPage: true })}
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

  it('zeigt die Einzelheiten zu einem Feld als Tooltip, nicht als Zeile darunter', async () => {
    await show()
    expect($('[data-row="sound"]')?.getAttribute('title')).toBe('Spielt den Ton des Systems.')
    expect($('[data-row="sound"] .sub')).toBeNull()
    expect($('[data-row="start"]')?.hasAttribute('title')).toBe(false)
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

  it('findet eine Einstellung auch über ein Wort aus ihrem Tooltip', async () => {
    await show()
    const field = $<HTMLInputElement>('input[type="search"]')
    if (!field) throw new Error('Suchfeld fehlt')
    field.value = 'systems'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await settled()
    expect($$('.fnd [data-row]').map((row) => row.getAttribute('data-row'))).toEqual(['sound'])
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

const aboutOf = (name: string, over: Partial<LinusAbout> = {}): LinusAbout => ({
  name,
  version: '1.2.0',
  copyright: 'Copyright (C) 2026 Li.O.',
  repository: 'https://github.com/lod911/beispiel',
  licenseNote: `${name} ist freie Software.`,
  notice: `NOTICE von ${name}`,
  license: 'LICENSE-Text',
  changelog: [
    { version: '1.2.0', date: '2026-12-20', changes: ['Neu: Zweites'] },
    { version: '1.0.0', date: '2026-12-01', changes: ['Erstes'] },
  ],
  newer: [],
  libraries: {
    bundled: [
      {
        name: 'preact',
        version: '11.3.0',
        license: 'MIT',
        npmUrl: 'https://www.npmjs.com/package/preact',
        sourceUrl: 'https://github.com/preactjs/preact',
      },
    ],
    tools: [
      {
        name: 'vite',
        version: '8.0.0',
        license: 'MIT',
        npmUrl: 'https://www.npmjs.com/package/vite',
        sourceUrl: null,
      },
    ],
    note: 'Dazu kommt der Editor.',
  },
  ...over,
})

describe('«Über»: ein Eintrag je Add-in, darin Change-Log, 3rd-Party Libraries und Über', () => {
  const viewer = (): SiblingSettings => ({
    addonId: LINUS_VIEWER_ID,
    name: 'Linus-Mail-Viewer',
    sections: [],
  })
  const names: Record<string, string> = {
    [LINUS_MAIL_ID]: 'Linus-Editor',
    [LINUS_VIEWER_ID]: 'Linus-Mail-Viewer',
  }
  const asked = vi.fn(async (addonId: string) => aboutOf(names[addonId] ?? addonId))
  const sideTabs = () => $$('.setn [role="tab"]').map((tab) => tab.textContent)
  const innerTabs = () => $$('.abt [role="tab"]').map((tab) => tab.textContent)
  const panel = () => $('.abt [role="tabpanel"]')?.textContent ?? ''
  const openAbout = async (id = 'about') => {
    $(`#settings-tab-${id}`)?.click()
    await settled()
  }
  const openInner = async (name: string) => {
    $(`.abt [role="tab"][data-about="${name}"]`)?.click()
    await settled()
  }
  const withAbout = (over: Partial<LinusAbout> = {}, openLink?: (url: string) => void) =>
    show(
      [mail(), viewer()],
      { about: async () => aboutOf('Linus-Kalender', over) },
      { about: asked, ...(openLink && { openLink }) },
    )

  beforeEach(() => asked.mockClear())

  it('steht als letzter Eintrag in jeder Gruppe, auch bei einem Add-in ohne Einstellungen', async () => {
    await withAbout()
    expect(groups()).toEqual(['Linus-Kalender', 'Linus-Editor', 'Linus-Mail-Viewer'])
    expect(sideTabs()).toEqual(['Allgemein', 'Ansichten', 'Über', 'Text', 'Über', 'Über'])
  })

  it('fehlt, wo das Add-in keine Angaben dazu macht', async () => {
    await show([mail()])
    expect(sideTabs()).toEqual(['Allgemein', 'Ansichten', 'Text'])
  })

  it('zeigt drei Tabs und zuerst «Über»', async () => {
    await withAbout()
    await openAbout()
    expect(innerTabs()).toEqual(['Über', 'Change-Log', '3rd-Party Libraries'])
    expect($('.abt [role="tab"][aria-selected="true"]')?.textContent).toBe('Über')
    expect($('.abt [role="tabpanel"]')?.getAttribute('aria-labelledby')).toBe('about-tab-about')
    expect($('.abt [role="tabpanel"] h3')?.textContent).toBe('Linus-Kalender')
    expect($('.abt .clog')).toBeNull()
  })

  it('zeigt den Change-Log bis zur installierten Version', async () => {
    await withAbout()
    await openAbout()
    await openInner('changelog')
    expect(panel()).toContain('Installiert: Version 1.2.0')
    expect($$('.abt .clog h4').map((heading) => heading.textContent)).toEqual([
      '1.2.0 20.12.2026',
      '1.0.0 01.12.2026',
    ])
    expect(panel()).toContain('Neu: Zweites')
    expect(panel()).toContain('Du hast die neueste Version.')
  })

  it('meldet eine neuere Version mit dem, was dazukommt', async () => {
    await withAbout({
      newer: [{ version: '1.3.0', date: '2026-12-26', changes: ['Neu: Drittes'] }],
    })
    await openAbout()
    await openInner('changelog')
    expect($('.abt .upd h3')?.textContent).toBe('Version 1.3.0 steht bereit')
    expect($('.abt .upd')?.textContent).toContain('Neu: Drittes')
  })

  it('sagt, wenn sich nicht prüfen liess, ob es Neueres gibt', async () => {
    await withAbout({ newer: null })
    await openAbout()
    await openInner('changelog')
    expect(panel()).toContain('liess sich nicht feststellen')
    expect(panel()).toContain('Neu: Zweites')
  })

  it('schweigt zu Neuerem bei einem Add-in, das nicht selbst nachsieht', async () => {
    await withAbout({ newer: undefined })
    await openAbout()
    await openInner('changelog')
    expect($('.abt [role="status"]')).toBeNull()
    expect(panel()).toContain('Neu: Zweites')
  })

  it('listet die Pakete; ihre Links gehen im Browser auf', async () => {
    const openLink = vi.fn()
    await withAbout({}, openLink)
    await openAbout()
    await openInner('libraries')
    expect($$('.abt .libs tbody th').map((cell) => cell.textContent)).toEqual(['preact', 'vite'])
    expect(panel()).toContain('Dazu kommt der Editor.')
    const links = $$('.abt .libs a')
    expect(links.map((link) => link.textContent)).toEqual(['npm', 'Quellcode', 'npm'])
    links[1]?.click()
    expect(openLink).toHaveBeenCalledWith('https://github.com/preactjs/preact')
  })

  it('nennt unter «Über» Name, Version, Vermerk und Lizenz', async () => {
    await withAbout()
    await openAbout()
    expect($('.abt [role="tabpanel"] h3')?.textContent).toBe('Linus-Kalender')
    expect(panel()).toContain('Version 1.2.0')
    expect(panel()).toContain('Copyright (C) 2026 Li.O.')
    expect(panel()).toContain('Linus-Kalender ist freie Software.')
    expect($$('.abt details pre').map((text) => text.textContent)).toEqual([
      'NOTICE von Linus-Kalender',
      'LICENSE-Text',
    ])
    expect(getComputedStyle($('.abt .ver') as Element).userSelect).not.toBe('none')
  })

  it('wechselt die Tabs auch mit den Pfeiltasten', async () => {
    await withAbout()
    await openAbout()
    $('.abt [role="tablist"]')?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    )
    await settled()
    expect($('.abt [role="tab"][aria-selected="true"]')?.textContent).toBe('Change-Log')
    expect(document.activeElement?.textContent).toBe('Change-Log')
  })

  it('fragt für die Gruppe eines anderen Add-ins dieses Add-in', async () => {
    await withAbout()
    expect(asked).not.toHaveBeenCalled()
    await openAbout('viewer-about')
    expect(asked).toHaveBeenCalledWith(LINUS_VIEWER_ID)
    await openInner('about')
    expect($('.abt [role="tabpanel"] h3')?.textContent).toBe('Linus-Mail-Viewer')
  })

  it('sagt es, wenn ein Add-in sich noch nicht beschreibt', async () => {
    await show([mail()], {}, { about: async () => null })
    await openAbout('editor-about')
    expect($('#settings-panel')?.textContent).toContain('erst ab einer neueren Version')
  })

  it('findet «Über» jedes Add-ins über die Suche', async () => {
    await withAbout()
    const field = $<HTMLInputElement>('input[type="search"]')
    if (!field) throw new Error('Suchfeld fehlt')
    field.value = 'über'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await settled()
    expect($$('.row.whole > span').map((name) => name.textContent)).toEqual([
      'Über',
      'Linus-Editor · Über',
      'Linus-Mail-Viewer · Über',
    ])
    $('[data-open="viewer-about"]')?.click()
    await settled()
    expect($('.setn [role="tab"][aria-selected="true"]')?.id).toBe('settings-tab-viewer-about')
  })

  it('sieht mit den Regeln eines Add-ins genau so aus wie ohne', async () => {
    const measure = async () => {
      await withAbout()
      await openAbout()
      await openInner('changelog')
      const box = (selector: string) => {
        const rect = ($(selector) as Element).getBoundingClientRect()
        return [Math.round(rect.width), Math.round(rect.height)]
      }
      const result = [box('.abt [role="tab"]'), box('.abt .clog'), box('.abt .clog h4')]
      render(null, host)
      return result
    }
    const plain = await measure()
    const style = document.createElement('style')
    style.textContent =
      'button { padding: 20px; font-size: 30px; } h4 { margin: 40px; } ul { padding: 50px; }'
    document.head.append(style)
    try {
      expect(await measure()).toEqual(plain)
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

describe('Als einziger Inhalt eines Tabs', () => {
  it('füllt den Tab ohne abgedunkelten Hintergrund; ein Klick daneben schliesst nichts', async () => {
    const { onClose } = await show(undefined, {}, { asPage: true })
    const frame = $('.lsd') as HTMLElement
    expect(frame.classList.contains('page')).toBe(true)
    expect(getComputedStyle(frame).backgroundColor).toBe(
      getComputedStyle($('[role="dialog"]') as Element).backgroundColor,
    )
    frame.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(onClose).not.toHaveBeenCalled()
  })

  it('schliesst mit Escape und mit dem Knopf «Schliessen»', async () => {
    const { onClose } = await show(undefined, {}, { asPage: true })
    $('[role="dialog"]')?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    )
    $<HTMLButtonElement>('.shead .ib')?.click()
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('ist im Dialog über einer Seite nicht so gezeichnet', async () => {
    await show()
    expect($('.lsd')?.classList.contains('page')).toBe(false)
  })
})
