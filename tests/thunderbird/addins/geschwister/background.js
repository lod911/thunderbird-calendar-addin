// Test-Add-in mit der Kennung eines anderen Linus-Add-ins. Es beschreibt Linus-Kalender ein paar
// erfundene Einstellungen und merkt sich, was dieser ändert. Seine Seite `geschwister.html` steht
// offen, damit die Prüfung von dort aus Linus-Kalender fragen kann.
const LINUS_CALENDAR_ID = 'calendar-addin@lod911'

const values = { zoom: '100', mark: '', winmail: true }

const describe = () => ({
  name: 'Test-Viewer',
  sections: [
    {
      id: 'view',
      title: 'Ansicht',
      fields: [
        {
          key: 'zoom',
          kind: 'select',
          label: 'Vergrösserung beim Öffnen',
          value: values.zoom,
          options: [
            { value: '100', label: '100 %' },
            { value: 'fit', label: 'Ganze Seite' },
          ],
        },
        { key: 'mark', kind: 'color', label: 'Farbe der Fundstellen', value: values.mark },
        {
          key: 'winmail',
          kind: 'check',
          label: 'winmail.dat auspacken',
          hint: 'Gesperrt: In dieser Version immer an.',
          value: values.winmail,
          disabled: true,
        },
        { key: 'tomorrow', kind: 'slider', label: 'Eine Feldart von morgen', value: 3 },
      ],
    },
  ],
})

browser.runtime.onMessageExternal.addListener((message, sender) => {
  if (sender.id !== LINUS_CALENDAR_ID || !message) return undefined
  if (message.type === 'settings') return Promise.resolve(describe())
  if (message.type !== 'setSetting') return undefined
  const isKnown = message.key === 'zoom' || message.key === 'mark'
  if (isKnown) values[message.key] = message.value
  return Promise.resolve({ ...describe(), changed: isKnown })
})

browser.windows.create({ type: 'popup', url: 'geschwister.html', width: 320, height: 200 })
