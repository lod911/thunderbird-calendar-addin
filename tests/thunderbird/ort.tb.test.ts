// Vorschläge im Feld «Ort» (K10.4) im echten Thunderbird: Orte aus den Kalendern und Anschriften
// aus dem Adressbuch. Die Dienste im Netz laufen nur auf Wunsch mit:
//   npm run build && TB_ORT_NETZ=1 npx vitest run --project thunderbird ort
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { atMinutes, startOfDay } from '../../src/core/time/days'
import { addDays } from '../../src/core/time/week'
import { ics, icsEvent } from '../support/ics'
import { CalendarClient } from './calendar-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: CalendarClient

const today = startOfDay(Date.now())
const LOCATION = '.panel [data-f="location"]'
const OPTION = '.panel .places [role="option"]'
const DIALOG = '[role="dialog"].setd'

const options = () => client.texts(OPTION)
const suggested = (part: string) =>
  client.waitFor(`Vorschlag mit «${part}»`, async () =>
    (await options()).some((text) => text.includes(part)),
  )

// Alles erfunden.
beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new CalendarClient(thunderbird)
  const calendarId = await client.createCalendar('Arbeit', '#1f6feb')
  await client.addIcs(
    calendarId,
    ics(
      // Vor drei Monaten: weit ausserhalb dessen, was der Kalender-Tab gerade zeigt
      icsEvent({
        uid: 'alt',
        title: 'Rückblick',
        startMs: atMinutes(addDays(today, -90), 9 * 60),
        endMs: atMinutes(addDays(today, -90), 10 * 60),
        extra: ['LOCATION:Sitzungszimmer Nord'],
      }),
    ),
  )
  await client.addContact(
    [
      'BEGIN:VCARD',
      'VERSION:4.0',
      'FN:Erika Beispiel',
      'N:Beispiel;Erika;;;',
      'ADR;TYPE=home:;;Musterweg 1;Bern;;3000;Schweiz',
      'END:VCARD',
    ].join('\r\n'),
  )
  await client.openCalendarTab()
  await client.waitForElements('.tb [data-act="new-event"]')
})
afterAll(async () => {
  await thunderbird?.stop()
})

describe('Vorschläge im Feld «Ort» (K10.4)', () => {
  it('schlägt einen Ort aus einem früheren Termin vor und übernimmt ihn mit einem Klick', async () => {
    await client.click('.tb [data-act="new-event"]')
    await client.waitForElements(LOCATION)

    await client.fill(LOCATION, 'sitz')
    await suggested('Sitzungszimmer Nord')
    expect(await options()).toEqual(['Sitzungszimmer Nordschon verwendet'])

    await client.click(OPTION)
    expect(await client.values(LOCATION)).toEqual(['Sitzungszimmer Nord'])
    expect(await options()).toEqual([])
  })

  it('schlägt die Anschrift aus dem Adressbuch vor, gefunden über den Namen', async () => {
    await client.fill(LOCATION, 'erika')
    await suggested('Musterweg 1')

    expect(await options()).toEqual(['Musterweg 1, 3000 BernErika Beispiel · Adressbuch'])
    await client.screenshot('ort-vorschlaege')
  })
})

describe.skipIf(!process.env.TB_ORT_NETZ)('Vorschläge aus dem Netz (K10.4)', () => {
  it('fragt eingeschaltet geo.admin.ch und Photon und zeigt deren Treffer', async () => {
    await client.fill(LOCATION, '')
    await client.click('.tb [data-act="settings"]')
    await client.waitForElements(DIALOG)
    await client.page(
      `const tab = [...content.document.querySelectorAll('${DIALOG} [role="tab"]')]
        .find((entry) => entry.textContent === 'Neue Einträge');
      tab.click();`,
    )
    await client.waitForElements(`${DIALOG} input[data-k="placesOnline"]`)
    await client.click(`${DIALOG} input[data-k="placesOnline"]`)
    await client.click(`${DIALOG} [data-act="close"]`)

    // Ein öffentliches Gebäude als Beispiel
    await client.fill(LOCATION, 'Bundesplatz 3 Bern')
    await suggested('geo.admin.ch')
    await suggested('OpenStreetMap')

    const texts = await options()
    expect(texts.some((text) => text.startsWith('Bundesplatz 3, 3011 Bern'))).toBe(true)
    expect(await client.texts('.panel .places .credit')).toEqual([
      'Daten: © swisstopo, © OpenStreetMap-Mitwirkende',
    ])
    await client.screenshot('ort-vorschlaege-netz')
  })

  it('nimmt eine Strasse ohne Hausnummer und sucht mit der getippten Nummer weiter', async () => {
    // Eine öffentliche Strasse als Beispiel
    await client.fill(LOCATION, 'Seestrasse Unterseen')
    await suggested('Seestrasse #, 3800 Unterseen')
    expect((await options()).find((text) => text.includes('#'))).toBe(
      'Seestrasse #, 3800 UnterseenHausnummer ergänzen · geo.admin.ch',
    )

    await client.page(
      `const option = [...content.document.querySelectorAll('${OPTION}')]
        .find((entry) => entry.textContent.includes('#'));
      option.click();`,
    )

    expect(await client.values(LOCATION)).toEqual(['Seestrasse , 3800 Unterseen'])
    expect(
      await client.page(
        `const field = content.document.querySelector('${LOCATION}');
        return [field.selectionStart, field.selectionEnd, content.document.activeElement === field];`,
      ),
    ).toEqual([11, 11, true])
    // Die Hausnummern der Strasse kommen, die Strasse ohne Nummer nicht nochmals
    await suggested('Seestrasse 1, 3800 Unterseen')
    expect((await options()).some((text) => text.includes('#'))).toBe(false)

    await client.fill(LOCATION, 'Seestrasse 2, 3800 Unterseen')
    await suggested('Seestrasse 2, 3800 Unterseen')
    await client.screenshot('ort-hausnummer-netz')
  })
})
