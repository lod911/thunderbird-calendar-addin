# Linus-Kalender

Ein Add-in für Thunderbird, das den Kalender- und Aufgaben-Tab durch eine eigene, schnelle Oberfläche ersetzt. Thunderbird bleibt das Zentrum: Es hält die Daten und gleicht sie mit dem Server ab, Linus-Kalender zeigt und bearbeitet sie.

Linus-Kalender ist das Schwester-Add-in von [Linus-Mail](https://github.com/lod911/thunderbird-mail-addin) und verwendet denselben Editor.

## Stand

Testfassung im Aufbau (Versionen 0.x). Linus-Kalender läuft neben dem bisherigen Kalender von Thunderbird und leitet noch nichts um. Braucht Thunderbird 153 oder neuer.

## Entwickeln

Node 24, danach `npm install`.

| Befehl | Zweck |
|---|---|
| `npm run lint` | Biome und TypeScript |
| `npm test` | Tests in Node |
| `npm run test:browser` | Tests der Oberfläche in Firefox (einmalig `npx playwright install firefox`) |
| `npm run test:tb` | Prüfungen im lokal installierten Thunderbird mit Wegwerf-Profil; anderes Thunderbird über `THUNDERBIRD_BIN` |
| `TB_TEMPO=1 npx vitest run --project thunderbird tempo` | Misst das Lesen mit 20'000 erfundenen Einträgen (rund vier Minuten, läuft sonst nicht mit) |
| `npm run pack-xpi` | Baut und packt `artifacts/thunderbird-calendar-addin-<version>.xpi` |
| `npm run copy-to-share` | Kopiert den Build in den Ordner aus `SHARE_DIR` (Datei `.env.local`) |

Zum Ausprobieren: `npm run build`, dann in Thunderbird unter *Add-ons und Themes* → ⚙ → *Add-ons debuggen* → *Temporäres Add-on laden* die Datei `dist/manifest.json` wählen. Wie eine Version erscheint, steht in [docs/release.md](docs/release.md).

## Grundsätze

- Alles läuft lokal. Keine Daten verlassen den Rechner, ausser über den Abgleich, den Thunderbird ohnehin macht.
- Schnell nach dem Laden, nichts doppelt oder uneinheitlich in der Oberfläche.
- Keine Mischlösung: Linus-Kalender ersetzt den alten Tab ganz oder gar nicht.

## Rechte

Thunderbird zeigt bei der Installation, was das Add-in darf. Jedes Recht hat einen Grund:

| Recht | Wozu |
|---|---|
| Voller Zugriff (Experiment) | Thunderbirds Kalender lesen und schreiben. Dafür gibt es keine andere Schnittstelle. |
| `storage` | Einstellungen und den Stand vom letzten Mal im Profil ablegen. |
| `messagesRead` | Aus einer Mail eine Aufgabe oder einen Termin machen: Betreff, Absender, Datum und Text lesen, die Mail später wieder öffnen. |
| `scripting` | Die Einladungskarte in der gezeigten Mail: Thunderbird lädt dafür ein Skript des Add-ins in die Anzeige der Mail. Die Karte liest den Mailtext nicht und schickt nichts von selbst. |
| `menus` | Das Menü am Knopf «Aufgabe / Termin» bei der Mail und die Schnellaktionen im Rechtsklick-Menü einer Mail. |
| `compose` | «Antworten» und «Weiterleiten» bei der Original-Mail eines Eintrags und «Aufgabe zuweisen»: Thunderbirds Fenster zum Verfassen öffnen. Gesendet wird nur, was du dort selbst abschickst. Ist eine Mail abgeschickt, die eine Aufgabe zuweist, merkt sich die Aufgabe «wartet auf …». |

## Tastenkürzel

`Ctrl+Shift+P` öffnet das Befehlsmenü: im Kalender-Tab für den gewählten Eintrag, im Mail-Tab für die gezeigte Mail. Ändern lässt es sich in Thunderbird unter *Add-ons und Themes* → ⚙ → *Tastenkombinationen für Erweiterungen verwalten*. Im Fenster zum Verfassen bleibt `Ctrl+Shift+P` Thunderbirds Rechtschreibprüfung.

## Lizenz

GNU General Public License, Version 3 oder später. Siehe [LICENSE](LICENSE) und [NOTICE](NOTICE). Jede Kopie muss den Urhebervermerk aus `NOTICE` behalten, auch in der Oberfläche.

Copyright (C) 2026 Li.O.
