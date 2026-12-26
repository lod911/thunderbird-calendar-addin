// Test-Add-in mit einer Kennung, die Linus-Kalender nicht kennt. Seine Seite `fremd.html` steht
// offen, damit die Prüfung von dort aus Linus-Kalender fragen kann.
browser.windows.create({ type: 'popup', url: 'fremd.html', width: 320, height: 200 })
