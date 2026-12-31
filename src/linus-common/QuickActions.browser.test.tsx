// «Quick Actions» im gemeinsamen Dialog «Einstellungen», mit einem Zugang aus dem Test: ohne
// Thunderbird, ohne die Stile eines Add-ins.
import { render } from 'preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { dragTo, release } from '../../tests/support/pointer'
import { useDraggable } from '../calendar/feedback/drag-dialog'
import { LINUS_CALENDAR_ID, LINUS_MAIL_ID } from './addons'
import type {
  ListedQuickAction,
  QuickActionAccount,
  QuickActionChange,
  QuickActionFolder,
  QuickActionsAnswer,
  QuickActionsState,
} from './quick-actions'
import { answerQuickActions, quickActionsOver } from './quick-actions-conversation'
import { SettingsDialog, type SettingsDialogProps, type SiblingAccess } from './SettingsDialog'
import { parseSiblingSettings } from './settings'
import './settings-dialog.css'

const CHECK = { key: 'header', label: 'Kopfzeilen', kind: 'check', value: true }

const FOLDERS: QuickActionFolder[] = [
  {
    path: '/INBOX',
    name: 'Posteingang',
    folders: [
      { path: '/INBOX/K&APw-ndigungen', name: 'Kündigungen' },
      { path: '/INBOX/Rechnungen', name: 'Rechnungen' },
    ],
  },
  { path: '/Archiv', name: 'Archiv' },
]
const action = (
  id: string,
  name: string,
  folderPath: string,
  folderName: string,
  accountId = 'office',
): ListedQuickAction => ({ id, name, color: '#1a7f37', accountId, folderPath, folderName })

const filled = (): QuickActionsState => ({
  accounts: [
    { id: 'office', name: 'Büro', address: 'anna@example.org', folders: FOLDERS },
    { id: 'club', name: 'Verein', address: 'kasse@example.org', folders: [] },
  ],
  actions: [
    action('a', 'Offene Rechnungen', '/INBOX/Rechnungen', 'Rechnungen'),
    action('b', 'Belege', '/Weg', 'Weg'),
  ],
})

let host: HTMLElement
let state: QuickActionsState
let notify: () => void
let answer: (change: QuickActionChange) => Promise<QuickActionsAnswer | null>
let changes: QuickActionChange[]
let onClose: ReturnType<typeof vi.fn<() => void>>

const settled = async () => {
  for (let round = 0; round < 3; round += 1) {
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))
  }
}
const $ = <T extends HTMLElement = HTMLElement>(selector: string) => host.querySelector<T>(selector)
const $$ = (selector: string) => [...host.querySelectorAll<HTMLElement>(selector)]
const texts = (selector: string) => $$(selector).map((each) => each.textContent)
const click = async (selector: string) => {
  const target = $(selector)
  if (!target) throw new Error(`${selector} fehlt`)
  await userEvent.click(target)
  await settled()
}
const press = async (keys: string) => {
  await userEvent.keyboard(keys)
  await settled()
}
const nameField = () => $<HTMLInputElement>('.qad .qname')
const typeName = async (name: string) => {
  const field = nameField()
  if (!field) throw new Error('Feld «Name» fehlt')
  await userEvent.fill(field, name)
  await settled()
}
const folder = (path: string) => `.qad [role="treeitem"][data-path="${path}"]`
const errors = () => texts('.qad [role="alert"]')
/** Als hätte ein anderes Fenster etwas geändert */
const changeElsewhere = async (next: QuickActionsState) => {
  state = next
  notify()
  await settled()
}

async function show(frame: Pick<SettingsDialogProps, 'useFrame' | 'asPage'> = {}) {
  render(
    <SettingsDialog
      own={{
        id: LINUS_MAIL_ID,
        name: 'Linus-Mail',
        subgroup: 'Linus-Editor',
        sections: [
          { id: 'text', title: 'Text', fields: [] },
          { id: 'send', title: 'Senden', fields: [] },
        ],
        change: () => {},
        quickActions: {
          load: async () => state,
          change: async (change) => {
            changes.push(change)
            return answer(change)
          },
          onChanged: (listener) => {
            notify = listener
            return () => {
              notify = () => {}
            }
          },
        },
      }}
      siblings={{ settings: async () => null, setSetting: async () => null }}
      onClose={onClose}
      {...frame}
    />,
    host,
  )
  await settled()
  await click('#settings-tab-quick-actions')
}

beforeEach(async () => {
  await page.viewport(1100, 760)
  localStorage.clear()
  state = filled()
  notify = () => {}
  changes = []
  answer = async () => ({ state })
  onClose = vi.fn<() => void>()
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(() => {
  render(null, host)
  host.remove()
  document.documentElement.style.colorScheme = ''
})

describe('Platz in der Seitenleiste', () => {
  const sidebar = () => texts('.setn .tabs > button')

  it('steht neben der Untergruppe, die sich für sich einklappen lässt', async () => {
    await show()
    expect(sidebar()).toEqual(['Linus-Mail', 'Linus-Editor', 'Text', 'Senden', 'Quick Actions'])

    await click('.setn .subgrp')
    expect(sidebar()).toEqual(['Linus-Mail', 'Linus-Editor', 'Quick Actions'])
    expect($('.setn .subgrp')?.getAttribute('aria-expanded')).toBe('false')

    await click('.setn .grp')
    expect(sidebar()).toEqual(['Linus-Mail'])
  })

  it('wird von der Suche gefunden', async () => {
    await show()
    await userEvent.fill($('.setq') as HTMLElement, 'quick')
    await settled()
    await click('[data-open="quick-actions"]')
    expect($('.qas h3')?.textContent).toBe('Quick Actions')
  })
})

describe('In den anderen Linus-Add-ins', () => {
  const TAB = '#settings-tab-editor-quick-actions'
  const PLAIN = { sections: [{ id: 'text', title: 'Text', fields: [CHECK] }] }
  const NEW = { ...PLAIN, name: 'Linus-Mail', subgroup: 'Linus-Editor', quickActions: true }
  /** `false`: Linus-Mail ist beendet */
  let isRunning: boolean

  /** Der Dialog in Linus-Kalender; jede Frage und jede Antwort reist als Nachricht */
  async function showInCalendar(mail: object, hasAccess = true) {
    isRunning = true
    const owner = {
      load: async () => state,
      change: async (change: QuickActionChange) => {
        changes.push(change)
        return answer(change)
      },
    }
    const siblings: SiblingAccess = {
      settings: async (id) => (id === LINUS_MAIL_ID ? parseSiblingSettings(id, mail) : null),
      setSetting: async () => null,
      ...(hasAccess && {
        quickActions: quickActionsOver(async (request) =>
          isRunning
            ? structuredClone(await answerQuickActions(owner, structuredClone(request)))
            : null,
        ),
      }),
    }
    render(
      <SettingsDialog
        own={{
          id: LINUS_CALENDAR_ID,
          name: 'Linus-Kalender',
          sections: [{ id: 'general', title: 'Allgemein', fields: [] }],
          change: () => {},
        }}
        siblings={siblings}
        onClose={onClose}
      />,
      host,
    )
    await settled()
  }
  const sidebar = () => texts('.setn .tabs > button')

  it('steht der Punkt in der Gruppe von Linus-Mail, neben «Linus-Editor»', async () => {
    await showInCalendar(NEW)
    expect(sidebar()).toEqual([
      'Linus-Kalender',
      'Allgemein',
      'Linus-Mail',
      'Linus-Editor',
      'Text',
      'Quick Actions',
    ])
    await click('.setn .subgrp')
    expect(sidebar().slice(2)).toEqual(['Linus-Mail', 'Linus-Editor', 'Quick Actions'])
    await userEvent.fill($('.setq') as HTMLElement, 'quick')
    await settled()
    expect(texts('.whole span')).toEqual(['Linus-Mail · Quick Actions'])
  })

  it('sieht er gleich aus wie in Linus-Mail selbst', async () => {
    await show()
    const [own, ownStyle] = [$('.qas')?.outerHTML, $('.qas')?.getBoundingClientRect().toJSON()]
    render(null, host)
    await showInCalendar(NEW)
    await click(TAB)
    expect($('.qas')?.outerHTML).toBe(own)
    expect($('.qas')?.getBoundingClientRect().toJSON()).toEqual(ownStyle)
  })

  it('fehlt er, wenn Linus-Mail älter ist; alles andere steht wie bisher da', async () => {
    await showInCalendar(PLAIN)
    expect(sidebar()).toEqual(['Linus-Kalender', 'Allgemein', 'Linus-Editor', 'Text'])
    render(null, host)
    await showInCalendar({ ...NEW, quickActions: 'ja' })
    expect($(TAB)).toBeNull()
    render(null, host)
    await showInCalendar(NEW, false)
    expect($(TAB)).toBeNull()
  })

  it('legt an, löscht und holt zurück, wie in Linus-Mail', async () => {
    await showInCalendar(NEW)
    await click(TAB)
    await click('[data-add="office"]')
    await typeName(' Neu ')
    await click(folder('/Archiv'))
    const added = action('neu-1', 'Neu', '/Archiv', 'Archiv')
    answer = async () => {
      state = { ...state, actions: [...state.actions, added] }
      return { state, id: added.id }
    }
    await click('.qad [data-act="save"]')
    expect($('.qad')).toBeNull()
    expect(document.activeElement).toBe($('[data-edit="neu-1"]'))

    answer = async () => {
      state = { ...state, actions: state.actions.filter(({ id }) => id !== added.id) }
      return { state }
    }
    await click('[data-remove="neu-1"]')
    expect(document.activeElement).toBe($('[data-act="undo"]'))
    answer = async () => {
      state = { ...state, actions: [...state.actions, added] }
      return { state, id: added.id }
    }
    await press('{Enter}')
    expect($('[data-action="neu-1"]')).not.toBeNull()
    expect(changes.map(({ kind }) => kind)).toEqual(['add', 'remove', 'restore'])
  })

  it('zeigt, was anderswo geändert wurde, sobald der User zurückkehrt', async () => {
    await showInCalendar(NEW)
    await click(TAB)
    const names = () => texts('.qa .t > div:first-child')
    state = { ...state, actions: [action('n', 'Neu', '/Archiv', 'Archiv')] }
    // In den Abschnitt …
    await click('#settings-tab-general')
    await click(TAB)
    expect(names()).toEqual(['Neu'])
    // … und ins Fenster
    state = { ...state, actions: [action('m', 'Noch neuer', '/Archiv', 'Archiv')] }
    window.dispatchEvent(new Event('focus'))
    await settled()
    expect(names()).toEqual(['Noch neuer'])
  })

  it('behält die Eingaben, wenn Linus-Mail beendet wird, und speichert, wenn es wieder da ist', async () => {
    await showInCalendar(NEW)
    await click(TAB)
    await click('[data-add="office"]')
    await typeName('Neu')
    await click(folder('/Archiv'))
    isRunning = false
    window.dispatchEvent(new Event('focus'))
    await settled()
    await click('.qad [data-act="save"]')
    expect(errors()).toEqual(['Linus-Mail antwortet gerade nicht. Versuche es nochmals.'])
    expect(nameField()?.value).toBe('Neu')

    isRunning = true
    await click('.qad [data-act="save"]')
    expect($('.qad')).toBeNull()
    expect(changes).toMatchObject([{ kind: 'add', draft: { name: 'Neu', folderPath: '/Archiv' } }])
  })

  it('sagt beim Öffnen des Abschnitts, wenn Linus-Mail inzwischen weg ist', async () => {
    await showInCalendar(NEW)
    isRunning = false
    await click(TAB)
    expect($('.tabp')?.textContent).toMatch(/^Das liess sich nicht laden/)
  })
})

describe('Listen je Konto', () => {
  it('zeigt Konto, Name und Ordnernamen, nie den Pfad des Servers', async () => {
    state.actions.push(action('c', 'Austritte', '/INBOX/K&APw-ndigungen', 'Kündigungen'))
    await show()
    expect(texts('.qach h4')).toEqual(['Büro', 'Verein'])
    expect($('[data-account="office"] .qach .hint')?.textContent).toBe('anna@example.org')
    expect($('[data-action="c"] .sub')?.textContent).toBe('Posteingang / Kündigungen')
    expect($('.qas')?.innerHTML).not.toContain('&amp;APw-')
  })

  it('sagt bei einem Konto ohne Quick Action, dass es noch keine gibt', async () => {
    await show()
    expect($('[data-account="club"] .none')?.textContent).toBe('Noch keine Quick Action')
    expect($('[data-account="office"] .none')).toBeNull()
  })

  it('hebt einen fehlenden Zielordner hervor und bietet an, einen neuen zu wählen', async () => {
    await show()
    expect($('[data-action="b"]')?.classList).toContain('miss')
    expect($('[data-action="b"] .sub')?.textContent).toBe(
      'Zielordner «Weg» fehlt, der Knopf ist gesperrt',
    )
    await click('[data-edit="b"]')
    expect(errors()).toEqual(['Zielordner fehlt. Neuen Ordner wählen.'])
    expect(document.activeElement).toBe($('.qad .qfind'))
  })

  it('zeigt Quick Actions eines gelöschten Kontos; sie lassen sich nur löschen', async () => {
    state.actions.push(action('x', 'Alt', '/Alt', 'Alt', 'weg'))
    await show()
    expect(texts('.qach h4')).toEqual(['Büro', 'Verein', 'Gelöschtes Konto'])
    expect(texts('[data-action="x"] button')).toEqual(['Löschen'])
    await click('[data-remove="x"]')
    expect(changes).toEqual([{ kind: 'remove', id: 'x' }])
  })

  it('führt nach, was ein anderes Fenster ändert', async () => {
    await show()
    await changeElsewhere({ ...state, actions: [action('n', 'Neu', '/Archiv', 'Archiv')] })
    expect(texts('.qa .t > div:first-child')).toEqual(['Neu'])
  })

  it('sagt, wenn sich nichts laden lässt', async () => {
    state = null as unknown as QuickActionsState
    await show()
    expect($('.tabp')?.textContent).toMatch(/^Das liess sich nicht laden/)
  })
})

describe('Anlegen und Bearbeiten', () => {
  it('legt mit Name, Farbe und Ordner an und führt den Fokus zur neuen Zeile', async () => {
    answer = async (change) => {
      if (change.kind !== 'add') return null
      const added = { ...change.draft, id: 'neu', folderName: 'Archiv' }
      state = { ...state, actions: [...state.actions, added] }
      return { state, id: 'neu' }
    }
    await show()
    await click('[data-add="office"]')
    expect($('.qad h2')?.textContent).toBe('Neue Quick Action für Büro')
    expect(document.activeElement).toBe(nameField())

    await typeName('  Ablage ')
    const color = $<HTMLInputElement>('.qad input[type="color"]') as HTMLInputElement
    color.value = '#123456'
    color.dispatchEvent(new Event('input', { bubbles: true }))
    await click(folder('/Archiv'))
    await click('.qad [data-act="save"]')

    expect(changes).toEqual([
      {
        kind: 'add',
        draft: { name: 'Ablage', color: '#123456', accountId: 'office', folderPath: '/Archiv' },
      },
    ])
    expect($('.qad')).toBeNull()
    expect(document.activeElement).toBe($('[data-edit="neu"]'))
  })

  it('sagt, was fehlt, und speichert so lange nicht', async () => {
    await show()
    await click('[data-add="office"]')
    expect(errors()).toEqual([])
    await click('.qad [data-act="save"]')
    expect(errors()).toEqual(['Name fehlt.', 'Zielordner wählen.'])
    expect(nameField()?.getAttribute('aria-invalid')).toBe('true')
    expect($(`#${nameField()?.getAttribute('aria-describedby')}`)?.textContent).toBe('Name fehlt.')

    await typeName('OFFENE rechnungen')
    expect(errors()[0]).toBe('«OFFENE rechnungen» gibt es in Büro schon.')
    await typeName('x'.repeat(31))
    expect(errors()[0]).toBe('Der Name darf höchstens 30 Zeichen lang sein.')
    await typeName('Neu')
    expect(errors()).toEqual(['Zielordner wählen.'])
    await click('.qad [data-act="save"]')
    expect(changes).toEqual([])
  })

  it('weist auf den gleichen Namen in einem anderen Konto hin, ohne zu sperren', async () => {
    await show()
    await click('[data-add="club"]')
    await typeName('belege')
    expect(errors()).toEqual([])
    expect($('.qad .hint')?.textContent).toBe(
      '«belege» gibt es auch in Büro. Die Knöpfe heissen dann gleich.',
    )
  })

  it('speichert beim Bearbeiten nur, was geändert wurde', async () => {
    await show()
    await click('[data-edit="a"]')
    expect($('.qad h2')?.textContent).toBe('Quick Action bearbeiten')
    expect($(folder('/INBOX/Rechnungen'))?.getAttribute('aria-selected')).toBe('true')
    await typeName('Bezahlt')
    await press('{Enter}')
    expect(changes).toEqual([{ kind: 'edit', id: 'a', changes: { name: 'Bezahlt' } }])
  })

  it('schliesst ohne Änderung, ohne etwas zu speichern', async () => {
    await show()
    await click('[data-edit="a"]')
    await click('.qad [data-act="save"]')
    expect($('.qad')).toBeNull()
    expect(changes).toEqual([])
  })

  it('folgt dem Zielordner, wenn er umbenannt wird, während der Dialog offen ist', async () => {
    await show()
    await click('[data-edit="a"]')
    await typeName('Bezahlt')
    await changeElsewhere({
      accounts: [
        {
          id: 'office',
          name: 'Büro',
          folders: [{ path: '/Rechnungen 26', name: 'Rechnungen 26' }],
        },
      ],
      actions: [action('a', 'Offene Rechnungen', '/Rechnungen 26', 'Rechnungen 26')],
    })
    expect(nameField()?.value).toBe('Bezahlt')
    expect($(folder('/Rechnungen 26'))?.getAttribute('aria-selected')).toBe('true')
    expect(errors()).toEqual([])
    await click('.qad [data-act="save"]')
    expect(changes).toEqual([{ kind: 'edit', id: 'a', changes: { name: 'Bezahlt' } }])
  })

  it('verlangt einen neuen Ordner, wenn der eben gewählte verschwindet', async () => {
    await show()
    await click('[data-add="office"]')
    await typeName('Ablage')
    await click(folder('/Archiv'))
    const [office, ...others] = state.accounts
    if (!office) throw new Error('Konto fehlt')
    await changeElsewhere({
      ...state,
      accounts: [{ ...office, folders: [{ path: '/Ablage', name: 'Ablage' }] }, ...others],
    })
    expect(errors()).toEqual(['Zielordner fehlt. Neuen Ordner wählen.'])
    await click('.qad [data-act="save"]')
    expect(changes).toEqual([])
  })

  it('sagt es, wenn ein anderes Fenster die Quick Action inzwischen gelöscht hat', async () => {
    await show()
    await click('[data-edit="a"]')
    await changeElsewhere({ ...state, actions: [] })
    expect(errors()).toContain('Diese Quick Action wurde inzwischen gelöscht.')
    await click('.qad [data-act="save"]')
    expect(changes).toEqual([])
  })

  it('zeigt, was erst beim Speichern auffällt, und lässt den Dialog offen', async () => {
    await show()
    await click('[data-add="office"]')
    await typeName('Neu')
    await click(folder('/Archiv'))
    answer = async () => ({ state, problem: 'folderReadOnly' })
    await click('.qad [data-act="save"]')
    expect(errors()).toEqual([
      'In diesen Ordner lassen sich keine Mails legen. Anderen Ordner wählen.',
    ])
    await click(folder('/INBOX'))
    expect(errors()).toEqual([])

    answer = async () => {
      throw new Error('Speicher voll')
    }
    await click('.qad [data-act="save"]')
    expect(errors()).toEqual(['Das hat nicht geklappt. Versuche es nochmals.'])
    expect(nameField()?.value).toBe('Neu')
  })

  it('behält die Eingaben, wenn Linus-Mail gerade nicht antwortet, und sagt es', async () => {
    await show()
    await click('[data-add="office"]')
    await typeName('Neu')
    await click(folder('/Archiv'))
    answer = async () => null
    await click('.qad [data-act="save"]')
    expect(errors()).toEqual(['Linus-Mail antwortet gerade nicht. Versuche es nochmals.'])
    expect(nameField()?.value).toBe('Neu')
    expect($(folder('/Archiv'))?.getAttribute('aria-selected')).toBe('true')

    // Wieder da: Derselbe Dialog speichert
    answer = async () => ({ state })
    await click('.qad [data-act="save"]')
    expect($('.qad')).toBeNull()
    expect(changes).toHaveLength(2)
  })

  it('erkennt einen vergebenen Namen auch mit zwei Leerschlägen', async () => {
    await show()
    await click('[data-add="office"]')
    await typeName('Offene  Rechnungen')
    expect(errors()).toEqual(['«Offene Rechnungen» gibt es in Büro schon.'])
  })

  it.each([
    ['nameTaken', '«Neu» gibt es in Büro schon.'],
    ['nameTooLong', 'Der Name darf höchstens 30 Zeichen lang sein.'],
    ['nameMissing', 'Name fehlt.'],
    ['folderMissing', 'Zielordner fehlt. Neuen Ordner wählen.'],
    ['folderReadOnly', 'In diesen Ordner lassen sich keine Mails legen. Anderen Ordner wählen.'],
    ['gone', 'Diese Quick Action wurde inzwischen gelöscht.'],
  ] as const)(
    'zeigt die Ablehnung «%s», auch wenn der Dialog nichts fand',
    async (problem, text) => {
      await show()
      await click('[data-add="office"]')
      await typeName('Neu')
      await click(folder('/Archiv'))
      answer = async () => ({ state, problem })
      await click('.qad [data-act="save"]')
      expect(errors()).toEqual([text])
    },
  )

  it('nimmt die Ablehnung des Namens zurück, sobald er geändert wird', async () => {
    await show()
    await click('[data-add="office"]')
    await typeName('Neu')
    await click(folder('/Archiv'))
    answer = async () => ({ state, problem: 'nameTaken' })
    await click('.qad [data-act="save"]')
    await typeName('Neuer')
    expect(errors()).toEqual([])
  })

  it('speichert auch bei einem Doppelklick nur einmal', async () => {
    let done: (answer: QuickActionsAnswer) => void = () => {}
    answer = () =>
      new Promise((resolve) => {
        done = resolve
      })
    await show()
    await click('[data-add="office"]')
    await typeName('Neu')
    await click(folder('/Archiv'))
    await click('.qad [data-act="save"]')
    $('.qad [data-act="save"]')?.click()
    done({ state })
    await settled()
    expect(changes).toHaveLength(1)
  })

  it('sagt bei einem Konto ohne Ordner, dass es keinen gibt', async () => {
    await show()
    await click('[data-add="club"]')
    expect($('.qad .qtree')?.textContent).toBe('Dieses Konto hat noch keinen Ordner.')
  })
})

describe('Kopieren', () => {
  const accountField = () => $<HTMLSelectElement>('.qad .qaccount') as HTMLSelectElement
  const chooseAccount = async (id: string) => {
    await userEvent.selectOptions(accountField(), id)
    await settled()
  }
  const chosenFolder = () =>
    $('.qad [role="treeitem"][aria-selected="true"]')?.getAttribute('data-path')
  const color = () => $<HTMLInputElement>('.qad input[type="color"]')?.value
  const [OFFICE, CLUB] = filled().accounts as [QuickActionAccount, QuickActionAccount]
  /** «Rechnungen» gibt es dort mit gleichem Pfad, «Kündigungen» nicht */
  const LOCAL: QuickActionAccount = {
    id: 'local',
    name: 'Lokale Ordner',
    folders: [
      {
        path: '/INBOX',
        name: 'Posteingang',
        folders: [{ path: '/INBOX/Rechnungen', name: 'Rechnungen' }],
      },
      { path: '/Ablage', name: 'Ablage' },
    ],
  }

  it('steht in jeder Zeile zwischen «Bearbeiten» und «Löschen», ausser ohne Konto', async () => {
    state.actions.push(action('x', 'Alt', '/Alt', 'Alt', 'weg'))
    await show()
    expect(texts('[data-action="a"] button')).toEqual(['Bearbeiten', 'Kopieren', 'Löschen'])
    expect(texts('[data-action="b"] button')).toEqual(['Ordner wählen …', 'Kopieren', 'Löschen'])
    expect(texts('[data-action="x"] button')).toEqual(['Löschen'])
    expect($('[data-copy="a"]')?.getAttribute('aria-label')).toBe('Kopieren: Offene Rechnungen')
  })

  it('legt im nächsten Konto eine eigene an, mit Name, Farbe und gleichem Ordner', async () => {
    state.accounts = [OFFICE, LOCAL, CLUB]
    const before = structuredClone(state.actions)
    answer = async (change) => {
      if (change.kind !== 'add') return null
      const added = { ...change.draft, id: 'kopie', folderName: 'Rechnungen' }
      state = { ...state, actions: [...state.actions, added] }
      return { state, id: 'kopie' }
    }
    await show()
    await click('[data-copy="a"]')
    expect($('.qad h2')?.textContent).toBe('Quick Action kopieren')
    expect(texts('.qad :is(label, .lbl)')).toEqual([
      'Konto',
      'Name',
      'Farbe',
      'Zielordner in Lokale Ordner',
    ])
    expect([...accountField().options].map(({ text }) => text)).toEqual([
      'Büro (anna@example.org)',
      'Lokale Ordner',
      'Verein (kasse@example.org)',
    ])
    expect(accountField().value).toBe('local')
    expect(document.activeElement).toBe(accountField())
    expect(nameField()?.value).toBe('Offene Rechnungen')
    expect(color()).toBe('#1a7f37')
    expect(chosenFolder()).toBe('/INBOX/Rechnungen')
    expect(errors()).toEqual([])

    await click('.qad [data-act="save"]')
    expect(changes).toEqual([
      {
        kind: 'add',
        draft: {
          name: 'Offene Rechnungen',
          color: '#1a7f37',
          accountId: 'local',
          folderPath: '/INBOX/Rechnungen',
        },
      },
    ])
    expect($('.qad')).toBeNull()
    expect(state.actions.slice(0, 2)).toEqual(before)
    expect(document.activeElement).toBe($('[data-account="local"] [data-edit="kopie"]'))
  })

  it('wählt beim Wechsel des Kontos den Ordner neu; Name und Farbe bleiben', async () => {
    state.accounts = [OFFICE, LOCAL, CLUB]
    await show()
    await click('[data-copy="a"]')
    await typeName('Bezahlt')
    const field = $<HTMLInputElement>('.qad input[type="color"]') as HTMLInputElement
    field.value = '#123456'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await userEvent.fill($('.qad .qfind') as HTMLElement, 'ablage')
    await settled()
    await click(folder('/Ablage'))

    await chooseAccount('office')
    expect($<HTMLInputElement>('.qad .qfind')?.value).toBe('')
    expect(chosenFolder()).toBe('/INBOX/Rechnungen')
    await chooseAccount('local')
    expect(chosenFolder()).toBe('/INBOX/Rechnungen')
    expect([nameField()?.value, color()]).toEqual(['Bezahlt', '#123456'])
  })

  it('sagt, welchen Ordner es im Konto nicht gibt, und speichert erst mit einem anderen', async () => {
    state.accounts = [OFFICE, LOCAL]
    state.actions = [action('a', 'Austritte', '/INBOX/K&APw-ndigungen', 'Kündigungen')]
    await show()
    await click('[data-copy="a"]')
    const missing =
      'Den Ordner «Posteingang / Kündigungen» gibt es in Lokale Ordner nicht. Zielordner wählen.'
    expect(errors()).toEqual([missing])
    await click('.qad [data-act="save"]')
    expect(errors()).toEqual([missing])
    expect(document.activeElement).toBe($('.qad .qfind'))
    expect(changes).toEqual([])

    await click(folder('/Ablage'))
    expect(errors()).toEqual([])
    await click('.qad [data-act="save"]')
    expect(changes).toMatchObject([
      { kind: 'add', draft: { accountId: 'local', folderPath: '/Ablage' } },
    ])
  })

  it('nennt bei einem Konto ohne Ordner nur das, und speichert nicht', async () => {
    await show()
    await click('[data-copy="a"]')
    expect(accountField().value).toBe('club')
    expect($('.qad .qtree')?.textContent).toBe('Dieses Konto hat noch keinen Ordner.')
    expect(errors()).toEqual([])
    await click('.qad [data-act="save"]')
    expect(errors()).toEqual(['Zielordner wählen.'])
    expect(changes).toEqual([])
  })

  it('nennt die Adresse nur einmal, wenn das Konto so heisst', async () => {
    state.accounts = [OFFICE, { ...CLUB, name: 'kasse@example.org' }]
    await show()
    await click('[data-copy="a"]')
    expect(accountField().selectedOptions[0]?.text).toBe('kasse@example.org')
  })

  it('nennt den Ordner auch, wenn ihn schon das Original nicht mehr hat', async () => {
    state.accounts = [OFFICE, LOCAL]
    await show()
    await click('[data-copy="b"]')
    expect(errors()).toEqual([
      'Den Ordner «Weg» gibt es in Lokale Ordner nicht. Zielordner wählen.',
    ])
  })

  it('verlangt bei nur einem Konto einen neuen Namen', async () => {
    state.accounts = [OFFICE]
    await show()
    await click('[data-copy="a"]')
    expect(accountField().value).toBe('office')
    expect(chosenFolder()).toBe('/INBOX/Rechnungen')
    expect(errors()).toEqual(['«Offene Rechnungen» gibt es in Büro schon.'])
    expect(document.activeElement).toBe(nameField())
    await click('.qad [data-act="save"]')
    expect(changes).toEqual([])

    await typeName('Offene Rechnungen 2')
    expect(errors()).toEqual([])
    await click('.qad [data-act="save"]')
    expect(changes).toMatchObject([
      { kind: 'add', draft: { name: 'Offene Rechnungen 2', accountId: 'office' } },
    ])
  })

  it('meldet einen Namen, den es im gewählten Konto schon gibt', async () => {
    state.accounts = [OFFICE, LOCAL]
    state.actions.push(action('c', 'offene rechnungen', '/Ablage', 'Ablage', 'local'))
    await show()
    await click('[data-copy="a"]')
    expect(errors()).toEqual(['«Offene Rechnungen» gibt es in Lokale Ordner schon.'])
  })

  it('nimmt eine Ablehnung zurück, sobald ein anderes Konto gewählt ist', async () => {
    state.accounts = [OFFICE, LOCAL]
    await show()
    await click('[data-copy="a"]')
    await typeName('Neu')
    answer = async () => ({ state, problem: 'nameTaken' })
    await click('.qad [data-act="save"]')
    expect(errors()).toEqual(['«Neu» gibt es in Lokale Ordner schon.'])
    await chooseAccount('office')
    expect(errors()).toEqual([])
  })

  it('bleibt offen, wenn das gewählte Konto verschwindet; ein anderes lässt sich wählen', async () => {
    state.accounts = [OFFICE, LOCAL, CLUB]
    await show()
    await click('[data-copy="a"]')
    await typeName('Neu')
    await changeElsewhere({ ...state, accounts: [OFFICE, CLUB] })
    expect(errors()).toEqual(['Dieses Konto gibt es nicht mehr.'])
    expect(accountField().selectedOptions[0]?.text).toBe('Gelöschtes Konto')
    await click('.qad [data-act="save"]')
    expect(changes).toEqual([])

    await chooseAccount('office')
    expect(errors()).toEqual([])
    expect([...accountField().options]).toHaveLength(2)
    await click('.qad [data-act="save"]')
    expect(changes).toMatchObject([
      { kind: 'add', draft: { name: 'Neu', accountId: 'office', folderPath: '/INBOX/Rechnungen' } },
    ])
  })

  it('geht auch, wenn das Original inzwischen gelöscht wird', async () => {
    state.accounts = [OFFICE, LOCAL]
    await show()
    await click('[data-copy="a"]')
    await changeElsewhere({ ...state, actions: [] })
    expect(errors()).toEqual([])
    await click('.qad [data-act="save"]')
    expect(changes).toMatchObject([
      { kind: 'add', draft: { name: 'Offene Rechnungen', folderPath: '/INBOX/Rechnungen' } },
    ])
  })

  describe('solange gespeichert wird', () => {
    let done: (late: QuickActionsAnswer | null) => Promise<void>
    const saveButton = () => $('.qad [data-act="save"]')

    /** Der Dialog kopiert nach «Lokale Ordner» und wartet, bis der Test mit `done` antwortet */
    const openCopy = async () => {
      state.accounts = [OFFICE, LOCAL]
      answer = () =>
        new Promise((resolve) => {
          done = async (late) => {
            resolve(late)
            await settled()
          }
        })
      await show()
      await click('[data-copy="a"]')
      await typeName('Neu')
    }

    it('ist die Kontowahl gesperrt; eine Ablehnung nennt das Konto, für das gespeichert wurde', async () => {
      await openCopy()
      expect(accountField().disabled).toBe(false)
      await click('.qad [data-act="save"]')
      expect(accountField().disabled).toBe(true)
      expect(accountField().value).toBe('local')

      await done({ state, problem: 'nameTaken' })
      expect(errors()).toEqual(['«Neu» gibt es in Lokale Ordner schon.'])
      expect(accountField().disabled).toBe(false)
      await chooseAccount('office')
      expect(accountField().value).toBe('office')
    })

    it('ist die Kontowahl nach einer fehlenden Antwort wieder bedienbar', async () => {
      await openCopy()
      await click('.qad [data-act="save"]')
      await done(null)
      expect(errors()).toEqual(['Linus-Mail antwortet gerade nicht. Versuche es nochmals.'])
      expect(accountField().disabled).toBe(false)
    })

    it('geht Tab an der gesperrten Kontowahl vorbei im Kreis', async () => {
      await openCopy()
      await click('.qad [data-act="save"]')
      expect(document.activeElement).toBe(saveButton())
      await press('{Tab}')
      expect(document.activeElement).toBe(nameField())
      await press('{Shift>}{Tab}{/Shift}')
      expect(document.activeElement).toBe(saveButton())
    })

    it('behält der Dialog den Fokus, auch wenn er in der Kontowahl lag; Escape schliesst', async () => {
      await openCopy()
      accountField().focus()
      $<HTMLFormElement>('.qad form')?.requestSubmit()
      await settled()
      expect(accountField().disabled).toBe(true)
      expect(document.activeElement).toBe(saveButton())
      await press('{Escape}')
      expect($('.qad')).toBeNull()
    })
  })

  it('kehrt mit Escape zum Knopf «Kopieren» zurück, ohne etwas zu speichern', async () => {
    await show()
    await click('[data-copy="a"]')
    await press('{Escape}')
    expect($('.qad')).toBeNull()
    expect(document.activeElement).toBe($('[data-copy="a"]'))
    expect(changes).toEqual([])
  })

  it('lässt dem Namen auch in einem schmalen Fenster Platz', async () => {
    await page.viewport(480, 760)
    await show()
    const row = $('[data-action="b"]') as HTMLElement
    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth)
    expect($('[data-action="a"] .t')?.clientWidth).toBeGreaterThan(100)
  })
})

describe('Linus-Mail braucht lange zum Speichern', () => {
  let done: (answer: QuickActionsAnswer | null) => Promise<void>
  const saveButton = () => $('.qad [data-act="save"]')
  const sectionErrors = () => texts('.qas > [role="alert"]')

  /** Der Dialog hat gespeichert und wartet, bis der Test mit `done` antwortet */
  const saveSlowly = async () => {
    answer = () =>
      new Promise((resolve) => {
        done = async (late) => {
          resolve(late)
          await settled()
        }
      })
    await show()
    await click('[data-add="office"]')
    await typeName('Eins')
    await click(folder('/Archiv'))
    saveButton()?.focus()
    await press('{Enter}')
  }
  const added = () => {
    state = {
      ...state,
      actions: [...state.actions, action('neu-1', 'Eins', '/Archiv', 'Archiv')],
    }
    return { state, id: 'neu-1' }
  }

  it('sagt so lange «Speichert …», nimmt keinen zweiten Klick an und behält den Fokus', async () => {
    await saveSlowly()
    expect(saveButton()?.textContent).toBe('Speichert …')
    expect(saveButton()?.getAttribute('aria-disabled')).toBe('true')
    expect(saveButton()?.getAttribute('aria-live')).toBe('polite')
    expect(document.activeElement).toBe(saveButton())

    await press('{Enter}')
    saveButton()?.click()
    expect(changes).toHaveLength(1)

    await done(null)
    expect(saveButton()?.textContent).toBe('Speichern')
    expect(saveButton()?.getAttribute('aria-disabled')).toBe('false')
    expect(document.activeElement).toBe(saveButton())
    expect(errors()).toEqual(['Linus-Mail antwortet gerade nicht. Versuche es nochmals.'])
  })

  it('schliesst mit der späten Antwort nur den Dialog, der gespeichert hat', async () => {
    await saveSlowly()
    await press('{Escape}')
    await click('[data-add="office"]')
    await typeName('Zwei')
    await done(added())
    expect($('[data-action="neu-1"]')).not.toBeNull()
    expect(nameField()?.value).toBe('Zwei')
    expect(document.activeElement).toBe(nameField())

    await press('{Escape}')
    expect(document.activeElement).toBe($('[data-add="office"]'))
  })

  it('holt nach dem Abbrechen den Fokus nicht weg, wenn doch noch gespeichert wird', async () => {
    await saveSlowly()
    await press('{Escape}')
    $('[data-edit="a"]')?.focus()
    await done(added())
    expect($('[data-action="neu-1"]')).not.toBeNull()
    expect(document.activeElement).toBe($('[data-edit="a"]'))
  })

  it('sagt im Abschnitt, wenn das Speichern nach dem Abbrechen scheitert', async () => {
    await saveSlowly()
    await press('{Escape}')
    await done(null)
    expect(sectionErrors()).toEqual(['Linus-Mail antwortet gerade nicht. Versuche es nochmals.'])
  })

  it('nennt dabei den Namen und das Konto, und ein neuer Dialog bleibt ohne Meldung', async () => {
    await saveSlowly()
    await press('{Escape}')
    await click('[data-add="club"]')
    await done({ state, problem: 'nameTaken' })
    expect(sectionErrors()).toEqual(['«Eins» gibt es in Büro schon.'])
    expect(errors()).toEqual([])
  })
})

describe('Löschen und «Rückgängig»', () => {
  beforeEach(() => {
    const all = state.actions
    answer = async (change) => {
      if (change.kind === 'remove') {
        state = { ...state, actions: state.actions.filter(({ id }) => id !== change.id) }
      } else if (change.kind === 'restore') {
        state = { ...state, actions: all.filter((each) => each.id === change.action.id) }
      }
      return { state }
    }
  })

  it('löscht ohne Rückfrage und holt mit derselben Kennung an denselben Platz zurück', async () => {
    await show()
    await click('[data-remove="b"]')
    expect($('[data-action="b"]')).toBeNull()
    expect($('.qas [role="status"]')?.textContent).toBe(
      '«Belege» gelöscht, auch aus der Symbolleiste.',
    )
    expect(document.activeElement).toBe($('[data-act="undo"]'))

    await press('{Enter}')
    const { folderName: _, ...restored } = action('b', 'Belege', '/Weg', 'Weg')
    expect(changes).toEqual([
      { kind: 'remove', id: 'b' },
      { kind: 'restore', action: restored, at: 1 },
    ])
    expect(document.activeElement).toBe($('[data-edit="b"]'))
    expect($('[data-act="undo"]')).toBeNull()
  })

  it('nimmt für dieselbe Zeile keinen zweiten Klick an, solange die Antwort aussteht', async () => {
    await show()
    const remove = answer
    const waiting: (() => void)[] = []
    answer = async (change) => {
      if (state.actions.every(({ id }) => change.kind !== 'remove' || id !== change.id)) {
        return { state, problem: 'gone' }
      }
      await new Promise<void>((resolve) => waiting.push(resolve))
      return remove(change)
    }
    await click('[data-remove="b"]')
    await click('[data-remove="b"]')
    expect(changes).toEqual([{ kind: 'remove', id: 'b' }])
    expect(document.activeElement).toBe($('[data-remove="b"]'))

    // Eine andere Zeile wartet nicht mit
    await click('[data-remove="a"]')
    expect(changes).toHaveLength(2)

    for (const go of waiting) go()
    await settled()
    expect(texts('.qas [role="alert"]')).toEqual([])
    expect($$('.qas [data-action]')).toEqual([])
    expect(document.activeElement).toBe($('[data-act="undo"]'))
  })

  it('nimmt nach einer ausgebliebenen Antwort wieder einen Klick an', async () => {
    await show()
    answer = async () => null
    await click('[data-remove="b"]')
    await click('[data-remove="b"]')
    expect(changes).toHaveLength(2)
  })

  it('holt nach mehreren Löschungen eine nach der anderen zurück', async () => {
    await show()
    await click('[data-remove="a"]')
    await click('[data-remove="b"]')
    await click('[data-act="undo"]')
    await click('[data-act="undo"]')
    expect(changes.slice(2)).toMatchObject([
      { kind: 'restore', action: { id: 'b' }, at: 0 },
      { kind: 'restore', action: { id: 'a' }, at: 0 },
    ])
  })

  it('sagt, warum «Rückgängig» nicht geht, und behält es bereit', async () => {
    await show()
    await click('[data-remove="b"]')
    answer = async () => ({ state, problem: 'nameTaken' })
    await click('[data-act="undo"]')
    expect($('.qas [role="alert"]')?.textContent).toMatch(/^«Belege» gibt es .* inzwischen wieder/)
    expect($('[data-act="undo"]')).not.toBeNull()
  })

  it('sagt es, wenn Linus-Mail beim Löschen nicht antwortet; die Zeile bleibt', async () => {
    await show()
    answer = async () => null
    await click('[data-remove="b"]')
    expect(texts('.qas [role="alert"]')).toEqual([
      'Linus-Mail antwortet gerade nicht. Versuche es nochmals.',
    ])
    expect($('[data-action="b"]')).not.toBeNull()
  })

  it('bietet «Rückgängig» auch an, wenn nur die Antwort auf das Löschen verloren ging', async () => {
    await show()
    const remove = answer
    answer = async (change) => {
      await remove(change)
      return null
    }
    await click('[data-remove="a"]')
    answer = async () => ({ state, problem: 'gone' })
    await click('[data-remove="a"]')
    expect($('[data-action="a"]')).toBeNull()
    expect(texts('.qas [role="alert"]')).toEqual([])
    expect(document.activeElement).toBe($('[data-act="undo"]'))

    answer = remove
    await press('{Enter}')
    expect(changes.at(-1)).toMatchObject({ kind: 'restore', action: { id: 'a' }, at: 0 })
    expect($('[data-action="a"]')).not.toBeNull()

    // Zurückgeholt und dann anderswo gelöscht: Das «Rückgängig» dafür steht dort
    answer = async () => ({ state: { ...state, actions: [] }, problem: 'gone' })
    await click('[data-remove="a"]')
    expect(texts('.qas [role="alert"]')).toEqual(['Diese Quick Action wurde inzwischen gelöscht.'])
    expect($('[data-act="undo"]')).toBeNull()
  })
})

describe('Zwei Fenster: Der Fokus bleibt im Dialog «Einstellungen»', () => {
  /** Escape und der Kreis von Tab gelten nur, solange der Fokus im Dialog liegt */
  const expectFocusInside = async () => {
    expect($('.setd')?.contains(document.activeElement)).toBe(true)
    await press('{Escape}')
    expect(onClose).toHaveBeenCalledOnce()
  }

  it('wenn die bearbeitete Quick Action anderswo gelöscht wird und der Dialog zugeht', async () => {
    await show()
    await click('[data-edit="a"]')
    await changeElsewhere({ ...state, actions: [] })
    await press('{Escape}')
    expect($('.qad')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    await expectFocusInside()
  })

  it('wenn «Löschen» eine Zeile trifft, die es nicht mehr gibt; das steht dann auch da', async () => {
    await show()
    answer = async () => {
      state = { ...state, actions: [] }
      return { state, problem: 'gone' }
    }
    await click('[data-remove="b"]')
    expect(texts('.qas [role="alert"]')).toEqual(['Diese Quick Action wurde inzwischen gelöscht.'])
    expect($('[data-act="undo"]')).toBeNull()
    await expectFocusInside()
  })

  it('wenn die Zeile mit dem Fokus anderswo gelöscht wird', async () => {
    await show()
    $('[data-edit="b"]')?.focus()
    await changeElsewhere({ ...state, actions: [] })
    await expectFocusInside()
  })

  it('holt ihn nicht her, wenn er anderswo im Dialog liegt', async () => {
    await show()
    $('.setq')?.focus()
    await changeElsewhere({ ...state, actions: [] })
    expect(document.activeElement).toBe($('.setq'))
  })
})

describe('Tastatur und Ordnerbaum', () => {
  const focused = () => document.activeElement?.getAttribute('data-path')

  it('bewegt sich mit den Pfeilen, klappt auf und zu und wählt mit der Leertaste', async () => {
    await show()
    await click('[data-add="office"]')
    await userEvent.click($('.qad .qfind') as HTMLElement)
    await press('{ArrowDown}')
    expect(focused()).toBe('/INBOX')
    await press('{ArrowRight}')
    expect($(folder('/INBOX'))?.getAttribute('aria-expanded')).toBe('true')
    await press('{ArrowRight}{ArrowDown}')
    expect(focused()).toBe('/INBOX/Rechnungen')
    await press(' ')
    expect($(folder('/INBOX/Rechnungen'))?.getAttribute('aria-selected')).toBe('true')
    expect($('.qad .qfl > .hint')?.textContent).toBe('Posteingang / Rechnungen')
    await press('{ArrowLeft}{ArrowLeft}')
    expect(focused()).toBe('/INBOX')
    expect($(folder('/INBOX'))?.getAttribute('aria-expanded')).toBe('false')
    await press('{End}')
    expect(focused()).toBe('/Archiv')
    // Genau eine Zeile liegt auf dem Weg von Tab
    expect($$('.qad [role="treeitem"][tabindex="0"]')).toHaveLength(1)
  })

  it('schliesst mit Escape nur den kleinen Dialog und kehrt zum Knopf zurück', async () => {
    await show()
    await click('[data-edit="a"]')
    await press('{Escape}')
    expect($('.qad')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    expect(document.activeElement).toBe($('[data-edit="a"]'))
  })

  it('hält Tab im kleinen Dialog', async () => {
    await show()
    await click('[data-edit="a"]')
    await press('{Shift>}{Tab}{/Shift}')
    expect(document.activeElement).toBe($('.qad [data-act="save"]'))
    await press('{Tab}')
    expect(document.activeElement).toBe(nameField())
  })

  it('findet auch unter sehr vielen Ordnern den richtigen', async () => {
    const many = Array.from({ length: 3000 }, (_, index) => ({
      path: `/Kunde ${index}`,
      name: `Kunde ${index}`,
      folders: [{ path: `/Kunde ${index}/Offen`, name: 'Offen' }],
    }))
    state.accounts = [{ id: 'office', name: 'Büro', folders: many }]
    await show()
    await click('[data-add="office"]')
    expect($$('.qad [role="treeitem"]')).toHaveLength(3000)
    await userEvent.fill($('.qad .qfind') as HTMLElement, 'kunde 2999')
    await settled()
    expect(texts('.qad [role="treeitem"]')).toEqual(['Kunde 2999'])
    await userEvent.fill($('.qad .qfind') as HTMLElement, 'gibt es nicht')
    await settled()
    expect($('.qad .qtree')?.textContent).toBe('Kein Ordner gefunden.')
  })
})

describe('Den kleinen Dialog verschieben', () => {
  const TITLE = '.qad h2'
  const place = (selector: string) => {
    const { left, top } = ($(selector) as HTMLElement).getBoundingClientRect()
    return { left: Math.round(left), top: Math.round(top) }
  }
  const moved = (from: { left: number; top: number }, dx: number, dy: number) => ({
    left: from.left + dx,
    top: from.top + dy,
  })
  /** Zieht am Element um `dx`, `dy` und lässt los */
  const drag = async (selector: string, dx: number, dy: number, offset = { x: 8, y: 6 }) => {
    const target = $(selector) as HTMLElement
    const { left, top } = target.getBoundingClientRect()
    release(dragTo(target, { x: left + offset.x + dx, y: top + offset.y + dy }, offset))
    await settled()
  }

  it('bewegt am Titel ihn und nicht die Einstellungen dahinter', async () => {
    await show({ useFrame: useDraggable })
    await click('[data-edit="a"]')
    const [small, large] = [place('.qad'), place('.setd')]

    await drag(TITLE, 90, 40)
    expect(place('.setd')).toEqual(large)
    expect(place('.qad')).toEqual(moved(small, 90, 40))

    // Ein zweites Mal setzt dort fort, wo er steht
    await drag(TITLE, -30, 10)
    expect(place('.qad')).toEqual(moved(small, 60, 50))
  })

  it('geht auch, wenn das Add-in die Einstellungen nicht verschiebt oder im Tab zeigt', async () => {
    for (const frame of [{}, { asPage: true }]) {
      await show(frame)
      await click('[data-add="office"]')
      const [small, large] = [place('.qad'), place('.setd')]
      await drag(TITLE, 90, 40)
      expect(place('.qad')).toEqual(moved(small, 90, 40))
      expect(place('.setd')).toEqual(large)
      render(null, host)
    }
  })

  it('geht am Rand des Dialogs, aber nicht am abgedunkelten Hintergrund', async () => {
    await show({ useFrame: useDraggable })
    await click('[data-edit="a"]')
    const [small, large] = [place('.qad'), place('.setd')]
    // Ein Klick auf den Hintergrund trifft das <dialog> selbst
    await drag('.qad', 50, 30, { x: -40, y: 20 })
    expect(place('.qad')).toEqual(small)
    await drag('.qad', 50, 30, { x: 6, y: 6 })
    expect(place('.qad')).toEqual(moved(small, 50, 30))
    expect(place('.setd')).toEqual(large)
  })

  it('verschiebt nichts beim Ziehen in Feldern, Farbwahl, Ordnerbaum und Knöpfen', async () => {
    await show({ useFrame: useDraggable })
    await click('[data-edit="a"]')
    const [small, large] = [place('.qad'), place('.setd')]
    for (const selector of [
      '.qad .qname',
      '.qad [type="color"]',
      '.qad .qfind',
      '.qad .qtree',
      folder('/INBOX'),
      '.qad [data-act="cancel"]',
    ]) {
      await drag(selector, 60, 30)
      expect(place('.qad'), selector).toEqual(small)
      expect(place('.setd'), selector).toEqual(large)
    }
  })

  it('verschiebt auch an der Kontowahl einer Kopie nichts', async () => {
    await show()
    await click('[data-copy="a"]')
    const small = place('.qad')
    await drag('.qad .qaccount', 60, 30)
    expect(place('.qad')).toEqual(small)
  })

  it('bleibt im Fenster fassbar, auch wenn weit hinausgezogen wird', async () => {
    await show()
    await click('[data-edit="a"]')
    await drag(TITLE, -5000, -5000)
    let box = ($('.qad') as HTMLElement).getBoundingClientRect()
    expect(box.top).toBeGreaterThanOrEqual(0)
    expect(box.right).toBeGreaterThanOrEqual(80)
    await drag(TITLE, 9000, 9000)
    box = ($('.qad') as HTMLElement).getBoundingClientRect()
    expect(box.top).toBeLessThanOrEqual(window.innerHeight - 40)
    expect(box.left).toBeLessThanOrEqual(window.innerWidth - 80)
  })

  it('steht beim nächsten Öffnen am Platz; die Einstellungen lassen sich weiter verschieben', async () => {
    await show({ useFrame: useDraggable })
    await click('[data-edit="a"]')
    const [small, large] = [place('.qad'), place('.setd')]
    await drag(TITLE, 90, 40)
    await press('{Escape}')
    await drag('.setd .shead h2', 30, 20)
    expect(place('.setd')).toEqual(moved(large, 30, 20))
    await click('[data-edit="a"]')
    expect(place('.qad')).toEqual(small)
  })
})

describe('Farben', () => {
  /** Kontrast zweier Farben nach WCAG; gemischte Farben rechnet die Zeichenfläche in RGB um */
  const contrast = (one: string, two: string) => {
    const canvas = document.createElement('canvas')
    const pen = canvas.getContext('2d', { willReadFrequently: true })
    if (!pen) throw new Error('Keine Zeichenfläche')
    const lightness = (color: string) => {
      pen.fillStyle = color
      pen.fillRect(0, 0, 1, 1)
      const [red = 0, green = 0, blue = 0] = [...pen.getImageData(0, 0, 1, 1).data].map((part) => {
        const share = part / 255
        return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue
    }
    const [dark = 0, light = 0] = [lightness(one), lightness(two)].sort((a, b) => a - b)
    return (light + 0.05) / (dark + 0.05)
  }
  const style = (selector: string) => getComputedStyle($(selector) as HTMLElement)

  it.each([
    [
      'hell',
      { '--linus-text': '#1f2328', '--linus-surface': '#ffffff', '--linus-warn': '#7d4e00' },
    ],
    [
      'dunkel',
      { '--linus-text': '#e6edf3', '--linus-surface': '#22272e', '--linus-warn': '#eac54f' },
    ],
  ])('Warnung und Fehler sind im Design «%s» lesbar', async (_, colors) => {
    for (const [name, value] of Object.entries(colors)) host.style.setProperty(name, value)
    await show()
    const warning = style('[data-action="b"] .sub').color
    expect(contrast(warning, style('[data-action="b"]').backgroundColor)).toBeGreaterThan(4.5)
    await click('[data-edit="b"]')
    const { backgroundColor } = style('.qad')
    expect(contrast(style('.qad .err').color, backgroundColor)).toBeGreaterThan(4.5)
    expect(contrast(style('.qad h2').color, backgroundColor)).toBeGreaterThan(4.5)
  })

  const iconColor = () => style('[data-action="a"] .qicon path').stroke

  it('zeigt das Symbol im hellen Design in der gespeicherten Farbe', async () => {
    document.documentElement.style.colorScheme = 'light'
    await show()
    expect(iconColor()).toBe('rgb(26, 127, 55)')
  })

  it.each(['#1a7f37', '#856000', '#57606a', '#000000', '#ffe066'])(
    'hellt %s im dunklen Design auf, ohne die gespeicherte Farbe zu ändern',
    async (color) => {
      document.documentElement.style.colorScheme = 'dark'
      host.style.setProperty('--linus-surface', '#22272e')
      const [first] = state.actions
      if (first) first.color = color
      await show()
      expect(contrast(iconColor(), '#22272e')).toBeGreaterThan(4.5)
      await click('[data-edit="a"]')
      expect(contrast(style('.qad .qcol .qicon path').stroke, '#22272e')).toBeGreaterThan(4.5)
      expect($<HTMLInputElement>('.qad .qcol input')?.value).toBe(color)
      await click('.qad [data-act="save"]')
      expect(changes).toEqual([])
    },
  )
})
