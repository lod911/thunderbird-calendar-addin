# Version veröffentlichen

`npm run release` prüft und packt auf dem eigenen Rechner; danach entsteht auf der Seite [Releases](https://github.com/lod911/thunderbird-calendar-addin/releases) ein Release mit zwei Dateien: der `.xpi` und `updates.json`. Die `.xpi` liegen nur dort. Thunderbird im Alltagsprofil holt sich die neue Version danach automatisch.

## Ablauf

1. Version setzen (nur Zahlen, z. B. `0.1.0`; Thunderbird kennt keine Zusätze wie `-beta`):
   ```
   npm run set-version -- 0.1.0
   ```
   Dazu in `src/changelog.json` zuoberst einen Eintrag mit Version, Datum des Releases und Neuerungen schreiben. Er wird zur Notiz des Release; ohne ihn schlägt `npm test` fehl.
2. Änderung committen und pushen.
3. Veröffentlichen, vom eigenen Rechner aus und ohne GitHub Actions:
   ```
   npm run release -- --dry-run   # alles ausser Tag und Release; Ergebnis in artifacts/
   npm run release
   ```
   `scripts/release.ts` klont den Stand in einen leeren Ordner, installiert frisch, lässt alle Prüfungen der CI laufen, packt die `.xpi`, setzt den Tag, legt das Release an und vergleicht die hochgeladene `.xpi` mit ihrer Prüfsumme. Es braucht die angemeldete GitHub CLI (`gh auth status`) und einmalig `npx playwright install firefox`. Bricht es nach dem Tag ab, lässt es sich nochmals ausführen.
4. Der Tag startet zusätzlich *Actions → Release*: dieselben Prüfungen auf einem frischen Rechner. Das Release gibt es dann schon, es bleibt unverändert. Läuft GitHub Actions nicht, zum Beispiel ohne Guthaben, ändert das am Release nichts. Wer nur den Tag setzt und pusht, bekommt das Release wie früher von GitHub Actions.
5. Nachprüfen, dass sich eine alte Fassung das Release holt (braucht Netz und `artifacts/thunderbird-calendar-addin-0.1.0.xpi`):
   ```
   TB_RELEASE_CHECK=1 npx vitest run --project thunderbird tests/thunderbird/release-update
   ```

Vor Schritt 2 lässt sich dasselbe ohne Netz durchspielen: `npm run pack-xpi`, dann `TB_UPDATE=1 npx vitest run --project thunderbird tests/thunderbird/update`.

## Erste Installation im Alltagsprofil

1. Auf der Seite [Releases](https://github.com/lod911/thunderbird-calendar-addin/releases) beim neuesten Release die `.xpi` herunterladen.
2. Thunderbird: ☰ → *Add-ons und Themes* → ⚙ → **Add-on aus Datei installieren …**
3. Unter ⚙ prüfen, dass **Add-ons automatisch aktualisieren** aktiv ist.

Ab dann aktualisiert sich das Add-in selbst. Sofort nachsehen: ⚙ → *Nach Updates suchen*.

## Wie das Update die Dateien findet

- **Update:** `update_url` im Manifest zeigt auf `…/releases/latest/download/updates.json`. GitHub leitet von dort auf die Datei des neuesten Release weiter. `updates.json` nennt die Adresse und die Prüfsumme der `.xpi`. Diese Adresse steckt fest in jeder installierten Version; sie zu ändern, bräuchte eine Übergangsversion.
- **Change-Log:** Die Notizen der Releases sind über `api.github.com` lesbar. Jede Zeile der Notiz, die mit `- ` beginnt, ist eine Neuerung. `scripts/release-notes.ts` schreibt die Notiz aus `src/changelog.json`. Wer eine Notiz von Hand ändert, behält diese Form.
- Ein Release, das als Entwurf oder Vorabversion markiert ist, zählt weder für das Update noch für den Change-Log.

## Gut zu wissen

- Linus-Kalender greift über Experiment-Code auf den Kalender von Thunderbird zu. Thunderbird verlangt dafür bei der Installation den uneingeschränkten Zugriff.
- Verlangt eine Version **neue Rechte** (`permissions` im Manifest), fragt Thunderbird beim Update trotzdem nicht nach: Ein Add-in mit Experiment-Code hat schon vollen Zugriff, und Thunderbird überspringt dann die Frage. Neue Rechte gehören darum mit ihrem Grund in den Change-Log und ins README. Geprüft mit `TB_UPDATE=1 npx vitest run --project thunderbird update`.
- Zugang der CI: das `GITHUB_TOKEN` des Laufs mit `contents: write`, nur im Job, der das Release anlegt. Ein eigener Schlüssel ist nicht nötig.
