# Linus-Kalender

Ein Add-in für Thunderbird, das den Kalender- und Aufgaben-Tab durch eine eigene, schnelle Oberfläche ersetzt. Thunderbird bleibt das Zentrum: Es hält die Daten und gleicht sie mit dem Server ab, Linus-Kalender zeigt und bearbeitet sie.

Linus-Kalender ist das Schwester-Add-in von [Linus-Mail](https://github.com/lod911/thunderbird-mail-addin) und verwendet denselben Editor.

## Stand

Linus-Kalender ersetzt Thunderbirds Kalender und Aufgaben. Braucht Thunderbird 153 oder neuer; geprüft ist es mit Thunderbird 162 unter Linux.

## Installieren

Auf der Seite [Releases](https://github.com/lod911/thunderbird-calendar-addin/releases) beim neuesten Release die `.xpi` herunterladen und in Thunderbird unter ☰ → *Add-ons und Themes* → ⚙ → *Add-on aus Datei installieren …* wählen. Danach aktualisiert sich Linus-Kalender selbst.

## Was Linus-Kalender an Thunderbird ändert

Nach der Installation führt alles, was Thunderbirds Kalender öffnen will, in Linus-Kalender: die Menüs, `Ctrl+I` und `Ctrl+D`, «Umwandeln in» an einer Mail. Thunderbirds Knöpfe «Kalender» und «Aufgaben», der Tagesplan, der Erinnerungsdialog und die Einladungsleiste in der Mail sind ausgeblendet; an ihrer Stelle stehen der Kalender-Tab, das Erinnerungsfenster und die Einladungskarte von Linus-Kalender.

- **Zurück geht es jederzeit:** In den Einstellungen von Linus-Kalender unter «Allgemein» steht «Alles Alte wieder einblenden». Es wirkt sofort, ohne Neustart.
- **Nichts bleibt zurück:** Linus-Kalender schreibt dafür nichts ins Profil. Wird das Add-in abgeschaltet oder entfernt, ist Thunderbirds Kalender wieder da wie vorher.
- **Die Daten bleiben bei Thunderbird:** Kalender, Abgleich und Thunderbirds eigene Einstellungen rührt Linus-Kalender nicht an. Kalender anlegen, ändern und entfernen geht weiter in Thunderbirds eigenen Fenstern; die Zeile «Kalender einrichten …» in der Seitenleiste öffnet sie. «Mit Server synchronisieren» im selben Menü stösst Thunderbirds Abgleich mit den Servern an.
- **Passt eine Version von Thunderbird nicht:** Linus-Kalender prüft beim Start jede Stelle, an der es eingreift. Fehlt eine, bleibt alles Alte sichtbar, und der Kalender-Tab sagt, welche.

## Linus-Aufgaben

Ein zweiter Tab zeigt alle Aufgaben aus Thunderbirds Kalendern als Tabelle. Sein Knopf steht in der Bereichsleiste direkt unter «Linus-Kalender», beide direkt unter «Mail».

- **Seitenleiste:** Ansichten mit Zählern (Alle, Offen, Heute fällig, Nächste 7 Tage, Überfällig, Ohne Datum, Wartet auf …, Erledigt), Kalender, «Fällig im Zeitraum» und Merkmale.
- **Fällig im Zeitraum:** Ein Klick auf «von» oder «bis» öffnet drei Monate nebeneinander; der erste Klick setzt den Anfang, der zweite das Ende.
- **Tabelle:** sortieren über den Spaltenkopf (mit Umschalt nach mehreren Spalten), filtern je Spalte, gruppieren und ausblenden über das Menü ⋮ der Spalte, Breiten am Rand des Spaltenkopfs ziehen. Das Zahnrad ordnet die Spalten und setzt die Ansicht zurück.
- **Aufgaben:** Ein Klick öffnet die Aufgabe im seitlichen Feld, der runde Haken erledigt sie, Strg+Klick wählt mehrere. Eine Serie steht als eine Zeile mit ihrer nächsten Fälligkeit.
- **Gemerkt** werden Spalten, Breiten, Sortierung, Gruppierung, Suche, Filter und die Wahl in der Seitenleiste.

## Verknüpfte Termine

Vorgeschlagene Zeiten aus «Zeit finden» lassen sich als provisorische Termine buchen. Sie bleiben miteinander verknüpft: Beim Speichern und Löschen fragt Linus-Kalender, ob es nur diesen oder alle betrifft, und die Lasche «Verknüpft» im seitlichen Feld bucht definitiv, löst oder löscht einzelne oder alle.

- **Gespeichert** wird die Verknüpfung am Termin selbst, im Feld `X-LINUS-LINK`, «provisorisch» als `STATUS:TENTATIVE`. Beides geht mit dem Abgleich auf den Server; andere Programme lassen das Feld unbeachtet und zeigen den Termin als vorläufig.

## Einstellungen aller Linus-Add-ins an einem Ort

Der Dialog «Einstellungen» zeigt links in der Seitenleiste unter den eigenen Abschnitten je eine Gruppe für jedes andere Linus-Add-in, das installiert ist (Linus-Mail mit Linus-Editor und Quick Actions, Linus-Mail-Viewer, Linus-Suche). Ein Klick auf den Namen eines Add-ins klappt seine Abschnitte ein und aus. Die Suche im Dialog findet auch deren Einstellungen. Jede Gruppe endet mit dem Eintrag «Über»: Darin stehen als Laschen «Über», «Change-Log» und «3rd-Party Libraries» des jeweiligen Add-ins. Linus-Mail-Viewer hat keine Einstellungen; seine Gruppe zeigt nur «Über». Derselbe Dialog steht in Linus-Mail und Linus-Suche. Der Schraubenschlüssel in Thunderbirds Add-on-Verwaltung öffnet denselben Dialog in einem eigenen Tab, bei jedem der vier Add-ins mit dessen Gruppe zuoberst. Umgekehrt beschreibt Linus-Kalender seine Einstellungen diesen Add-ins, damit sie in deren Dialog erscheinen.

- **Gespeichert** wird immer beim Add-in, dem die Einstellung gehört. Eine Änderung aus einem anderen Add-in gilt in offenen Tabs von Linus-Kalender sofort.
- **Nur die Linus-Add-ins** reden miteinander: Linus-Kalender fragt und antwortet nur den Kennungen `mail-addin@lod911`, `mail-viewer-addin@lod911` und `search-addin@lod911`. Ein Add-in, das fehlt, abgeschaltet ist oder die Frage noch nicht kennt, fehlt einfach im Dialog.

## Befehle aller Linus-Add-ins in einem Menü

Das Befehlsmenü (Ctrl+Shift+P) zeigt die eigenen Befehle und die der anderen Linus-Add-ins, mit dem Namen des Add-ins rechts in der Zeile. Ohne Suchwort steht es in Gruppen: zuerst «Zuletzt verwendet» (höchstens fünf, auch Befehle der anderen Linus-Add-ins), dann die Befehle zur Mail oder zum gewählten Eintrag, dann die von Linus-Kalender, dann die anderen Add-ins nach ihrem Namen; in jeder Gruppe nach dem Alphabet. Beim Tippen steht der beste Treffer zuoberst und ist gewählt: Enter führt ihn aus. Bei leerem Suchfeld wählen die Pfeiltasten; ohne Wahl tut Enter nichts. Ein Klick führt direkt aus. Die Suche im Menü findet sie über Titel, Suchwörter und den Namen des Add-ins. Ausgeführt wird ein Befehl immer von dem Add-in, dem er gehört. Die Quick Actions von Linus-Mail stehen als «Quick Action: Name» bei dessen Befehlen und wirken auf die Mails, die im Hauptfenster markiert sind, auch auf mehrere; geht eine gerade nicht, ist sie grau und nennt den Grund.

- **Linus-Kalender bietet an:** Linus-Kalender öffnen, Linus-Aufgaben öffnen, Neuer Termin, Neue Aufgabe, Gehe zu Planen, Zeit finden und Heute, Mit Server synchronisieren, Einstellungen von Linus-Kalender.
- **Frage und Antwort:** `{ type: 'commands' }` ergibt `{ name, commands: [{ id, title, hint?, keys?, keywords? }] }`, `{ type: 'runCommand', id }` ergibt `{ ok }`. Es gelten dieselben Kennungen wie bei den Einstellungen; wer fehlt, fehlt still.
- **Eintrag zeigen:** `{ type: 'showItem', calendarId, id, recurrenceId?, target?: 'calendar' | 'tasks' }` ergibt `{ handled }`. Ohne `target` zeigt Linus-Kalender Termine im Kalender-Tab (Woche, gewählt, Feld offen) und Aufgaben in «Linus-Aufgaben» (Zeile im Bild, Feld offen). Einen Eintrag, den es nicht gibt, beantwortet er mit `handled: false` und öffnet nichts.

## Einstellungen und Befehle anmelden

Dialog, Befehlsmenü und die Gespräche zwischen den Add-ins kommen aus dem gemeinsamen Baustein [src/linus-common](src/linus-common/README.md). Sein Original liegt in diesem Repository; Linus-Mail, Linus-Mail-Viewer und Linus-Suche holen ein Abbild mit `npm run sync-common`.

- **Was unter «Über» steht** (Change-Log, Pakete, Vermerk, Lizenz), trägt `src/platform/about.ts` zusammen: für den eigenen Dialog und, auf die Frage `{ type: 'about' }`, für die Dialoge der anderen Linus-Add-ins.

- **Eine Einstellung** wird in `src/core/settings/describe.ts` angemeldet: Feld in den passenden Abschnitt, dazu wie ein neuer Wert übernommen wird. Sie erscheint im eigenen Dialog und in den Dialogen der anderen Linus-Add-ins; der Dialog selbst wird nicht angefasst.
- **Ein Befehl für alle Linus-Add-ins** wird in `src/core/commands/conversation.ts` (`sharedCommands`) angemeldet, ein Befehl nur für dieses Fenster in `src/core/commands/commands.ts`. Die Reihenfolge im Menü ergibt sich aus dem Titel.

## Entwickeln

Node 24, danach `npm install`.

| Befehl | Zweck |
|---|---|
| `npm run lint` | Biome und TypeScript |
| `npm test` | Tests in Node |
| `npm run test:browser` | Tests der Oberfläche in Firefox (einmalig `npx playwright install firefox`) |
| `npm run test:tb` | Prüfungen im lokal installierten Thunderbird mit Wegwerf-Profil; anderes Thunderbird über `THUNDERBIRD_BIN` |
| `TB_TEMPO=1 npx vitest run --project thunderbird tempo` | Misst das Tempo mit 20'000 erfundenen Einträgen (rund zehn Minuten, läuft sonst nicht mit) |
| `TB_UPDATE=1 npx vitest run --project thunderbird update` | Spielt das Update von 0.1.0 auf die gepackte `.xpi` durch (braucht die alte `.xpi` in `artifacts/`) |
| `npm run pack-xpi` | Baut und packt `artifacts/thunderbird-calendar-addin-<version>.xpi` |
| `npm run copy-to-share` | Kopiert den Build in den Ordner aus `SHARE_DIR` (Datei `.env.local`) |

Zum Ausprobieren: `npm run build`, dann in Thunderbird unter *Add-ons und Themes* → ⚙ → *Add-ons debuggen* → *Temporäres Add-on laden* die Datei `dist/manifest.json` wählen. Wie eine Version erscheint, steht in [docs/release.md](docs/release.md).

## Grundsätze

- Linus-Kalender arbeitet lokal. Was trotzdem ins Netz geht, steht vollständig unter [Verbindungen ins Internet](#verbindungen-ins-internet).
- Schnell nach dem Laden, nichts doppelt oder uneinheitlich in der Oberfläche.
- Keine Mischlösung: Linus-Kalender ersetzt den alten Tab ganz oder gar nicht.

## Rechte

Thunderbird zeigt bei der Installation, was das Add-in darf. Jedes Recht hat einen Grund:

| Recht | Wozu |
|---|---|
| Voller Zugriff (Experimente) | `calendarData`: Thunderbirds Kalender lesen und schreiben. `oldCalendar`: Thunderbirds eigenen Kalender ersetzen und zurückgeben (siehe oben). `mailTools`: die gewählte Mail aus dem Befehlsmenü löschen oder als Spam einstufen, die markierten Mails zählen und die Menüs der Linus-Add-ins im Rechtsklick-Menü einer Mail nach oben setzen. `spaceButtons`: die Knöpfe «Linus-Kalender» und «Linus-Aufgaben» in der Bereichsleiste direkt unter «Mail» setzen und in ihren Laschen sofort die gespeicherte Belegung der obersten Symbolleiste zeigen; beim Abschalten des Add-ins bleibt nichts zurück. Dafür gibt es keine andere Schnittstelle. |
| `storage` | Einstellungen und den Stand vom letzten Mal im Profil ablegen. |
| `messagesRead` | Aus einer Mail eine Aufgabe oder einen Termin machen: Betreff, Absender, Datum und Text lesen, die Mail später wieder öffnen. |
| `scripting` | Die Einladungskarte in der gezeigten Mail: Thunderbird lädt dafür ein Skript des Add-ins in die Anzeige der Mail. Die Karte liest den Mailtext nicht und schickt nichts von selbst. |
| `addressBooks` | Vorschläge im Feld «Ort»: Anschriften aus deinen Adressbüchern lesen. Geändert wird dort nichts, und nichts davon verlässt den Rechner. |
| `menus` | Das Menü am Knopf «Termin / Aufgabe» bei der Mail und die Schnellaktionen im Rechtsklick-Menü einer Mail. |
| `compose` | «Antworten» und «Weiterleiten» bei der Original-Mail eines Eintrags und «Aufgabe zuweisen»: Thunderbirds Fenster zum Verfassen öffnen. Gesendet wird nur, was du dort selbst abschickst. Ist eine Mail abgeschickt, die eine Aufgabe zuweist, merkt sich die Aufgabe «wartet auf …». |

## Verbindungen ins Internet

Keine Statistik, keine Werbung, kein eigener Server. Das sind alle Verbindungen, die Linus-Kalender auslöst:

| Ziel | Wann | Was hinausgeht |
|---|---|---|
| Deine Kalenderserver | Wenn du einen Termin oder eine Aufgabe in einem Netzkalender änderst oder «Mit Server synchronisieren» wählst. Den Abgleich erledigt Thunderbird. | Die geänderten Einträge |
| Dein Mailserver | Wenn du eine Einladung beantwortest, Gäste einlädst oder eine Mail abschickst, die Linus-Kalender vorbereitet hat. Den Versand erledigt Thunderbird mit deinem Konto. | Die Mail, bei Einladungen mit dem Termin |
| `api3.geo.admin.ch` (swisstopo) und `photon.komoot.io` (OpenStreetMap) | Nur wenn du in den Einstellungen die Ortssuche im Netz einschaltest; ab Werk ist sie aus. Dann beim Tippen im Feld «Ort», ab drei Zeichen. | Der Text im Feld «Ort», ohne Cookies |
| `github.com` (Updates) | Thunderbird sucht regelmässig nach einer neuen Version und lädt sie herunter. Abschalten: *Add-ons und Themes* → Linus-Kalender → *Automatische Updates* → *Aus*. | Nur der Abruf von `updates.json` und der `.xpi` |
| `api.github.com` (Change-Log) | Wenn du oder ein anderes Linus-Add-in in den Einstellungen «Über» von Linus-Kalender öffnet. | Nur der Abruf der Liste der Versionen, ohne Cookies |
| Eine Webadresse, die du anklickst | Bei jedem Klick auf einen Link, etwa in einer Notiz, öffnet sie sich in deinem Browser. | Was dein Browser sendet |

GitHub, swisstopo und Photon sehen bei jedem Abruf wie jede Website deine IP-Adresse und die Kennung von Thunderbird. Titel, Gäste und Notizen deiner Einträge gehen nicht dorthin.

## Tastenkürzel

`Ctrl+Shift+P` öffnet das Befehlsmenü: im Kalender-Tab für den gewählten Eintrag, im Mail-Tab für die gezeigte Mail, im Tab «Linus-Aufgaben» mit den Befehlen der Tabelle. Ändern lässt es sich in Thunderbird unter *Add-ons und Themes* → ⚙ → *Tastenkombinationen für Erweiterungen verwalten*. Im Fenster zum Verfassen bleibt `Ctrl+Shift+P` Thunderbirds Rechtschreibprüfung.

## Lizenz

GNU General Public License, Version 3 oder später. Siehe [LICENSE](LICENSE) und [NOTICE](NOTICE). Jede Kopie muss den Urhebervermerk aus `NOTICE` behalten, auch in der Oberfläche.

Copyright (C) 2026 Li.O.
