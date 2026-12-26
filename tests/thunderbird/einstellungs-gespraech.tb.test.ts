// K12: Das Einstellungs-Gespräch im echten Thunderbird. Neben Linus-Kalender laufen zwei winzige
// Test-Add-ins aus `addins/`: «geschwister» trägt die Kennung eines anderen Linus-Add-ins, «fremd»
// eine unbekannte. Jedes hält eine Seite offen; von dort aus fragt die Prüfung Linus-Kalender,
// wie es das Add-in selbst täte.
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const ADDINS = path.join(import.meta.dirname, 'addins')
const SIBLING_PAGE = 'geschwister.html'
const FOREIGN_PAGE = 'fremd.html'
const LINUS_CALENDAR_ID = 'calendar-addin@lod911'
const DIALOG = '[role="dialog"].setd'

let thunderbird: RunningThunderbird
let client: CalendarClient

interface Field {
  key: string
  kind: string
  value: string | boolean
  disabled?: boolean
}
interface Answer {
  name: string
  changed?: boolean
  sections: { id: string; title: string; fields: Field[] }[]
}

/**
 * Schickt die Frage aus der Seite des Test-Add-ins an Linus-Kalender. `null`: keine Antwort.
 * Ein Fehler beim Senden kommt als Text zurück.
 */
async function ask(pagePart: string, message: object): Promise<Answer | string | null> {
  const json = await client.inPopup(pagePart, () =>
    client.page<string>(
      `const page = content.wrappedJSObject;
       try {
         const answer = await page.browser.runtime.sendMessage(
           ${JSON.stringify(LINUS_CALENDAR_ID)}, page.JSON.parse(${JSON.stringify(JSON.stringify(message))}));
         return page.JSON.stringify(answer ?? null);
       } catch (error) {
         return page.JSON.stringify('Fehler: ' + error.message);
       }`,
    ),
  )
  return JSON.parse(json) as Answer | string | null
}

async function described(message: object): Promise<Answer> {
  const answer = await ask(SIBLING_PAGE, message)
  if (answer === null || typeof answer === 'string') {
    throw new Error(`Keine Beschreibung: ${String(answer)}`)
  }
  return answer
}
const fieldIn = (answer: Answer, key: string) =>
  answer.sections.flatMap((section) => section.fields).find((field) => field.key === key)
const setFromOutside = (key: string, value: string | boolean) =>
  described({ type: 'setSetting', key, value })

const stored = <T>(key: string) =>
  client.page<T>(
    `const { settings } = await content.wrappedJSObject.messenger.storage.local.get('settings');
     return content.wrappedJSObject.JSON.parse(content.wrappedJSObject.JSON.stringify(settings ?? {}))[${JSON.stringify(key)}] ?? null;`,
  )
const chosen = async (key: string) =>
  (await client.texts(`${DIALOG} select[data-k="${key}"] option:checked`))[0]
const openSection = (label: string) =>
  client.page(
    `const tab = [...content.document.querySelectorAll('${DIALOG} [role="tab"]')]
      .find((entry) => entry.textContent === ${JSON.stringify(label)});
    if (!tab) throw new Error('Kein Abschnitt: ' + ${JSON.stringify(label)});
    tab.click();`,
  )
const closeDialog = async () => {
  await client.click(`${DIALOG} [data-act="close"]`)
  await client.waitFor('Dialog geschlossen', async () => (await client.texts(DIALOG)).length === 0)
}

beforeAll(async () => {
  thunderbird = await startThunderbird({
    extraAddons: [path.join(ADDINS, 'geschwister'), path.join(ADDINS, 'fremd')],
  })
  client = new CalendarClient(thunderbird)
  await client.createCalendar('Arbeit', '#1f6feb')
  await client.openCalendarTab()
  await client.waitForElements('.tb [data-act="settings"]')
  await client.waitFor('Seiten der Test-Add-ins', async () => {
    const urls = await client.popupUrls()
    return [SIBLING_PAGE, FOREIGN_PAGE].every((page) => urls.some((url) => url.endsWith(page)))
  })
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Einstellungs-Gespräch: ein anderes Linus-Add-in fragt Linus-Kalender', () => {
  it('bekommt die Beschreibung der Einstellungen', async () => {
    const answer = await described({ type: 'settings' })

    expect(answer.name).toBe('Linus-Kalender')
    expect(answer.sections.map(({ id, title }) => [id, title])).toEqual([
      ['general', 'Allgemein'],
      ['views', 'Ansichten'],
      ['newItems', 'Neue Einträge'],
      ['findTime', 'Zeit finden'],
    ])
    expect(fieldIn(answer, 'toastSeconds')).toMatchObject({ kind: 'select', value: '5' })
    expect(fieldIn(answer, 'todayColor')).toMatchObject({ kind: 'color', value: '' })
    // Die Übernahme gilt: Der Schalter ist frei
    expect(fieldIn(answer, 'showOld')).toMatchObject({ kind: 'check', value: false })
    expect(fieldIn(answer, 'showOld')?.disabled).toBeUndefined()
  })

  it('ein Add-in mit fremder Kennung bekommt keine Antwort und ändert nichts', async () => {
    expect(await ask(FOREIGN_PAGE, { type: 'settings' })).toBeNull()
    expect(
      await ask(FOREIGN_PAGE, { type: 'setSetting', key: 'toastSeconds', value: '30' }),
    ).toBeNull()

    expect(fieldIn(await described({ type: 'settings' }), 'toastSeconds')?.value).toBe('5')
    expect(await stored('toastSeconds')).toBe(5)
  })

  it('setzt einen Wert: gespeichert, und der offene Dialog im Kalender-Tab zeigt ihn ohne Neuladen', async () => {
    await client.click('.tb [data-act="settings"]')
    await client.waitForElements(`${DIALOG} select[data-k="toastSeconds"]`)
    expect(await chosen('toastSeconds')).toBe('5 Sekunden')

    const answer = await setFromOutside('toastSeconds', '10')

    expect(answer.changed).toBe(true)
    expect(fieldIn(answer, 'toastSeconds')?.value).toBe('10')
    await client.waitFor(
      'Dialog zeigt 10 Sekunden',
      async () => (await chosen('toastSeconds')) === '10 Sekunden',
    )
    expect(await stored('toastSeconds')).toBe(10)
    await closeDialog()
  })

  it('setzt die Farbe für heute: Der offene Kalender-Tab färbt sofort um und wieder zurück', async () => {
    const todayColor = () =>
      client.page<string>(
        `return content.document.querySelector('main.area').style.getPropertyValue('--today-color');`,
      )
    expect(await todayColor()).toBe('')

    await setFromOutside('todayColor', '#D1242F')

    await client.waitFor('eigene Farbe', async () => (await todayColor()) === '#d1242f')
    await client.screenshot('einstellungs-gespraech-farbe.png')

    const back = await setFromOutside('todayColor', '')

    expect(fieldIn(back, 'todayColor')?.value).toBe('')
    await client.waitFor('wieder die Vorgabe', async () => (await todayColor()) === '')
    expect(await stored('todayColor')).toBeNull()
  })

  it('lehnt einen Wert ab, der nicht zur Wahl steht, und einen unbekannten Schlüssel', async () => {
    const wrongValue = await setFromOutside('toastSeconds', '4')
    const wrongKey = await described({ type: 'setSetting', key: 'hiddenCalendarIds', value: 'x' })

    expect([wrongValue.changed, wrongKey.changed]).toEqual([false, false])
    expect(fieldIn(wrongValue, 'toastSeconds')?.value).toBe('10')
    expect(await stored('toastSeconds')).toBe(10)
    expect(await stored('hiddenCalendarIds')).toEqual([])
  })

  it('«Alles Alte wieder einblenden» von aussen gibt Thunderbirds Kalender zurück und übernimmt ihn wieder', async () => {
    expect(await client.old<boolean>('isTakenOver()')).toBe(true)

    await setFromOutside('showOld', true)
    await client.waitFor('zurückgegeben', async () => !(await client.old<boolean>('isTakenOver()')))

    await setFromOutside('showOld', false)
    await client.waitFor('übernommen', () => client.old<boolean>('isTakenOver()'))
  })

  it('weckt den schlafenden Hintergrund: Auch dann kommt die Antwort', async () => {
    await client.terminateBackground()
    expect(await client.isBackgroundRunning()).toBe(false)

    const answer = await described({ type: 'settings' })

    expect(fieldIn(answer, 'toastSeconds')?.value).toBe('10')
    expect(await client.isBackgroundRunning()).toBe(true)
  })

  it('der offene Tab «Linus-Aufgaben» zieht ebenso nach', async () => {
    await client.openTasksTab()
    await client.click('.tb [data-act="table-menu"]')
    await client.click('.tmenu [data-cmd="settings"]')
    await client.waitForElements(`${DIALOG} select[data-k="startArea"]`)
    expect(await chosen('startArea')).toBe('Planen')

    await setFromOutside('startArea', 'today')

    await client.waitFor('Dialog zeigt Heute', async () => (await chosen('startArea')) === 'Heute')
    await setFromOutside('startArea', 'plan')
    await client.waitFor('wieder Planen', async () => (await chosen('startArea')) === 'Planen')
    await closeDialog()
    await client.closeTasksTab()
  })
})

describe('Einstellungs-Gespräch: Linus-Kalender zeigt die Einstellungen eines anderen Linus-Add-ins', () => {
  const field = (key: string) => `${DIALOG} [data-from="viewer"] [data-mk="${key}"]`
  const openGroup = async () => {
    await client.openCalendarTab()
    await client.click('.tb [data-act="settings"]')
    await client.waitFor(
      'Gruppe des Test-Add-ins',
      async () => (await client.texts(`${DIALOG} .setn .grp`)).length === 2,
    )
    await openSection('Ansicht')
    await client.waitForElements(field('zoom'))
  }

  it('als eigene Gruppe mit dem Namen, den es selbst nennt; das fremde Add-in fehlt', async () => {
    await openGroup()

    expect(await client.texts(`${DIALOG} .setn .grp`)).toEqual(['Linus-Kalender', 'Test-Viewer'])
    // Jede Gruppe endet mit «Über», auch die eines Add-ins, das die Frage noch nicht kennt
    expect((await client.texts(`${DIALOG} .setn [role="tab"]`)).slice(6)).toEqual([
      'Ansicht',
      'Über',
    ])
    expect(await client.texts(`${DIALOG} [role="tabpanel"] .row .rl`)).toEqual([
      'Vergrösserung beim Öffnen',
      'Farbe der Fundstellen',
      'winmail.dat auspacken',
    ])
    expect(await client.texts(`${DIALOG} [role="tabpanel"] .hint`)).toEqual([
      'Diese Einstellungen gehören zum Add-in Test-Viewer und gelten sofort.',
    ])
    await client.screenshot('einstellungs-gespraech-gruppe.png')
    await closeDialog()
  })

  it('ändert Auswahl und Farbe dort; beim nächsten Öffnen nennt das Add-in die neuen Werte', async () => {
    await openGroup()
    expect(await client.values(field('zoom'))).toEqual(['100'])

    await client.fill(field('zoom'), 'fit')
    await client.page(
      `const color = content.document.querySelector(${JSON.stringify(field('mark'))});
       color.value = '#1a7f37';
       color.dispatchEvent(new content.Event('change', { bubbles: true }));`,
    )
    await client.waitFor(
      'Farbe gesetzt',
      async () =>
        (await client.texts(`${DIALOG} [data-from="viewer"] [data-reset="mark"]:not(:disabled)`))
          .length === 1,
    )
    await closeDialog()
    await openGroup()

    expect(await client.values(field('zoom'))).toEqual(['fit'])
    expect(await client.values(field('mark'))).toEqual(['#1a7f37'])
    await closeDialog()
  })

  it('ein gesperrtes Feld ist gesperrt und sagt, warum', async () => {
    await openGroup()

    const locked = await client.page<{ disabled: boolean; checked: boolean; hint: string }>(
      `const box = content.document.querySelector(${JSON.stringify(field('winmail'))});
       const hint = content.document.getElementById(box.getAttribute('aria-describedby'));
       return { disabled: box.disabled, checked: box.checked, hint: hint.textContent };`,
    )

    expect(locked).toEqual({
      disabled: true,
      checked: true,
      hint: 'Gesperrt: In dieser Version immer an.',
    })
    await client.setDark(true)
    await client.screenshot('einstellungs-gespraech-gruppe-dunkel.png')
    await client.setDark(false)
    await closeDialog()
  })
})
