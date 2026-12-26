// Test-Add-in mit der Kennung eines anderen Linus-Add-ins. Es beschreibt Linus-Kalender ein paar
// erfundene Einstellungen und Befehle und merkt sich, was dieser ändert und ausführen lässt. Seine Seite `geschwister.html` steht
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

// Befehls-Gespräch: zwei erfundene Befehle und einer, dem die Kennung fehlt. Was Linus-Kalender
// ausführen lässt, steht in `runs`; die Prüfung liest es über die Seite des Add-ins.
const commands = () => ({
  name: 'Test-Viewer',
  commands: [
    {
      id: 'zoom-in',
      title: 'Anhang grösser zeigen',
      hint: 'Vergrössert den offenen Anhang',
      keys: 'Ctrl++',
      keywords: ['Lupe'],
    },
    { id: 'refuse', title: 'Anhang drucken' },
    { title: 'Ohne Kennung' },
  ],
})
window.runs = []

browser.runtime.onMessageExternal.addListener((message, sender) => {
  if (sender.id !== LINUS_CALENDAR_ID || !message) return undefined
  if (message.type === 'settings') return Promise.resolve(describe())
  if (message.type === 'commands') return Promise.resolve(commands())
  if (message.type === 'runCommand') {
    window.runs.push(message.id)
    return Promise.resolve({ ok: message.id !== 'refuse' })
  }
  if (message.type !== 'setSetting') return undefined
  const isKnown = message.key === 'zoom' || message.key === 'mark'
  if (isKnown) values[message.key] = message.value
  return Promise.resolve({ ...describe(), changed: isKnown })
})

browser.windows.create({ type: 'popup', url: 'geschwister.html', width: 320, height: 200 })
