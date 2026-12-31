# linus-common

Der gemeinsame Baustein aller Linus-Add-ins (Linus-Mail, Linus-Kalender, Linus-Mail-Viewer,
Linus-Suche). Er sorgt dafür, dass der Dialog «Einstellungen» und das Befehlsmenü
(Strg+Umschalt+P) in jedem Add-in gleich aussehen und dieselben Einträge zeigen.

**Das Original liegt hier**, in Linus-Kalender unter `src/linus-common`. Die anderen Add-ins
führen ein Abbild am selben Ort (`src/linus-common`) und holen es mit `npm run sync-common`;
`SOURCE.json` im Abbild nennt Version und Prüfsumme, und eine Prüfung wird rot, sobald das Abbild
von Hand geändert wurde. Geändert wird nur das Original; ändert sich dabei ein Gespräch oder was
der Dialog von seinem Add-in verlangt, wird `LINUS_COMMON_VERSION` in `index.ts` erhöht.

## Was drin ist

| Datei | Inhalt |
|---|---|
| `addons.ts` | Die Liste der Linus-Add-ins: Kennung, Name, Reihenfolge. Nur sie fragen einander, nur ihnen wird geantwortet. |
| `settings.ts` | Das Einstellungs-Gespräch: Abschnitte mit Feldern (`select`, `check`, `color`) und die Prüfung dessen, was ein anderes Add-in sagt. |
| `commands.ts` | Das Befehls-Gespräch, die Prüfung der Antworten und `menuGroups`: die Reihenfolge des Befehlsmenüs ohne Suchwort, samt «Zuletzt verwendet» (`withRecentCommand`, `parseRecentCommands`). |
| `SettingsDialog.tsx`, `settings-dialog.css` | Der Dialog «Einstellungen»: Seitenleiste links mit Suchfeld, je Add-in eine einklappbare Gruppe, rechts der Abschnitt. |
| `about.ts` | Das Über-Gespräch: was ein Add-in von sich sagt (Change-Log, Pakete, Vermerk, Lizenz), `buildAbout` zum Zusammentragen und die Prüfung dessen, was ein anderes Add-in sagt. |
| `AboutSection.tsx` | Der Eintrag «Über» im Dialog, mit den Laschen «Über», «Change-Log» und «3rd-Party Libraries». |
| `quick-actions.ts` | Was der Eintrag «Quick Actions» von Linus-Mail braucht (`QuickActionsAccess`), die Regeln für den Namen und der Ordnerbaum. |
| `quick-actions-conversation.ts` | Das Quick-Actions-Gespräch: die fragende Seite (`quickActionsOver`), die antwortende (`answerQuickActions`) und die Prüfung auf beiden Seiten. |
| `quick-action-commands.ts` | Die Quick Actions im Befehlsmenü: die fragende Seite (`quickActionCommandsOver`), die antwortende (`answerQuickActionCommands`) und die Prüfung auf beiden Seiten. |
| `reading.ts` | Prüfungen und Zeitgrenze, die beide Gespräche über Quick Actions brauchen. |
| `menu-choice.ts` | Welche Zeile des Befehlsmenüs gewählt ist (`useMenuChoice`). Beim Tippen ist es die oberste, die sich ausführen lässt (`choiceIndex`), mit jedem Buchstaben von neuem. Bei leerem Suchfeld gibt es keine Vorauswahl: Enter tut nichts, bis der User mit den Pfeiltasten eine Zeile gewählt hat. Die Wahl bleibt beim Befehl, auch wenn Zeilen nachkommen. Wohin die Pfeiltasten führen, rechnet `stepChoice`; solange ein Zeichen entsteht (Tottaste, Eingabehilfe), gehören Enter und Pfeiltasten der Eingabe (`isKeyForText`). Die Maus wählt nie: Die Zeile unter ihr hebt das Stylesheet des Add-ins mit `:hover` hervor (schwächer als die gewählte), ein Klick führt sie direkt aus (`rowClicks`; kurz nachdem Zeilen nachgekommen sind, gilt er nicht). |
| `QuickActionsSection.tsx`, `QuickActionDialog.tsx`, `FolderTree.tsx`, `quick-action-texts.ts` | Der Eintrag «Quick Actions»: je Konto eine Liste, der kleine Dialog mit Name, Farbe und Zielordner (beim Kopieren auch mit dem Konto), die Texte. |
| `FolderIcon.tsx` | Das Ordnersymbol in der Farbe der Quick Action, auch für die Zeilen des Befehlsmenüs. |
| `fuzzy.ts`, `highlight.ts`, `Marked.tsx` | Die unscharfe Suche des Dialogs und ihre Fundstellen. |
| `tab-trap.ts` | Tab bleibt in den Dialogen des Bausteins. |
| `drag-dialog.ts` | Der kleine Dialog einer Quick Action lässt sich am Titel verschieben. Für den Dialog «Einstellungen» selbst gibt das Add-in sein Verschieben mit `useFrame` mit. |

## Die Gespräche

Alle über `runtime.sendMessage(<Kennung>, …)`. Gefragt und geantwortet wird nur unter den Kennungen
aus `addons.ts`.

| Frage | Antwort |
|---|---|
| `{ type: 'settings' }` | `{ name, sections: [{ id, title, fields }], subgroup?, quickActions? }` |
| `{ type: 'setSetting', key, value }` | dieselbe Form mit `changed`; der Stand nach der Änderung |
| `{ type: 'commands' }` | `{ name, commands: [{ id, title, hint?, keys?, keywords? }] }` |
| `{ type: 'runCommand', id }` | `{ ok }` |
| `{ type: 'about' }` | `{ name, version, copyright, repository, licenseNote, notice, license, changelog, newer?, libraries }` |
| `{ type: 'quickActions' }`, nur an Linus-Mail | `{ accounts, actions }` |
| `{ type: 'changeQuickActions', change }`, nur an Linus-Mail | `{ state, problem?, id? }`; `{ refused: true }`, wenn die Änderung nicht zu lesen war |
| `{ type: 'quickActionCommands', windowId }`, nur an Linus-Mail | `{ windowId, selection, actions: [{ id, name, color, detail, hint?, blocked?, keywords? }] }`; `null`, wenn das Fenster kein Hauptfenster ist |
| `{ type: 'runQuickAction', id, windowId, selection }`, nur an Linus-Mail | `{ ok, message? }` |

`selection` steht für die markierten Mails: SHA-256 in Base64 über je eine Zeile
`<URI des Ordners>#<messageKey> <Message-ID>`, sortiert, mit `\n` verbunden, in UTF-8. Ein Menü, das
die Mails selbst nennt, rechnet den Fingerabdruck beim Öffnen gleich und sperrt mit
`lockForOtherMails`, wenn die Antwort für andere Mails gilt.

`subgroup` nennt die einklappbare Untergruppe, in der alle Abschnitte des Add-ins stehen. Mit
`quickActions: true` sagt Linus-Mail, dass es `quickActions` und `changeQuickActions` beantwortet;
fehlt die Angabe (ältere Version), fehlt der Eintrag «Quick Actions».

Ein Add-in ohne Einstellungen antwortet auf `settings` mit `sections: []`. Es bekommt trotzdem
eine Gruppe im Dialog, mit dem Eintrag «Über».

Ein Feld hat `key`, `label`, wahlweise `hint`, `tip` und `disabled`, dazu `kind`. `hint` steht als
Zeile unter dem Feld; `tip` erscheint erst, wenn die Maus über der Zeile steht, und eignet sich für
Einzelheiten zu jeder Wahl (Zeilenumbrüche bleiben erhalten). Die Suche findet beide.

- `select` mit `value` und `options: [{ value, label }]`; jeder Wert reist als Text
- `check` mit `value` wahr oder falsch
- `color` mit `value` als `#rrggbb` oder leer (Vorgabe); wahlweise `fallback`: die Farbe, die
  ohne eigene Wahl gilt

Was ein Add-in nicht versteht (eine Feldart von morgen, ein unstimmiger Wert, eine Auswahl,
deren Wert nicht zur Wahl steht), lässt es einzeln weg. Gespeichert und geprüft wird immer beim Add-in, dem die Einstellung gehört.

## Eine Einstellung anmelden

Jedes Add-in beschreibt seine Einstellungen an einer Stelle: `src/core/settings/describe.ts`.
Was dort steht, erscheint im eigenen Dialog und in den Dialogen aller anderen Linus-Add-ins.

1. Den Wert in den Einstellungen des Add-ins ablegen (Vorgabe, Prüfung beim Laden).
2. In `describe.ts` ein Feld in den passenden Abschnitt setzen und sagen, wie ein neuer Wert
   übernommen wird.
3. Fertig. Der Dialog wird nicht angefasst.

Abschnitte ohne Felder, die nur dieses Add-in hat (etwa «Übertragen» oder «Abgleich»), gibt es dem
Dialog als `extras` mit; die anderen Add-ins sehen sie nicht.

| Add-in | Einstellungen | Befehle für die anderen | «Über» |
|---|---|---|---|
| Linus-Mail | `src/core/settings/describe.ts` | `src/core/commands/shared.ts` (`SHARED_COMMANDS`) | `src/platform/about.ts` |
| Linus-Kalender | `src/core/settings/describe.ts` | `src/core/commands/conversation.ts` (`sharedCommands`) | `src/platform/about.ts` |
| Linus-Mail-Viewer | keine | keine | `src/background/about.ts` |
| Linus-Suche | `src/core/settings/describe.ts` | `src/core/commands/conversation.ts` (`OWN_COMMANDS`) | `src/background/about.ts` |

## «Über»

Jede Gruppe im Dialog endet mit einem einzigen Eintrag «Über». Darin stehen als Laschen
«Über» (zuerst offen), «Change-Log» und «3rd-Party Libraries». Der Dialog zeichnet sie selbst; das Add-in liefert
nur die Angaben.

Jedes Add-in trägt sie an einer Stelle zusammen (Tabelle oben), mit `buildAbout`: Name, Version,
Repository, ein Satz zur Lizenz, die Dateien `NOTICE` und `LICENSE`, der mitgelieferte
Change-Log (`src/changelog.json`) und die Pakete (beim Build aus `package.json` gelesen). Dieselbe
Beschreibung geht an den eigenen Dialog (`own.about`) und, über `answerAbout`, an die anderen
Add-ins.

`newer` nennt veröffentlichte neuere Versionen. `null` heisst: Das liess sich nicht prüfen. Fehlt
die Angabe, sieht das Add-in nicht selbst nach; dann steht im Dialog nichts dazu.

Ein Add-in, das die Frage `about` noch nicht kennt (ältere Version), bekommt unter «Über» einen
Hinweis statt der Angaben.

## «Quick Actions»

Knöpfe in Thunderbirds oberster Leiste, die Mails in einen festen Ordner legen. Sie gehören
Linus-Mail; der Dialog zeigt sie in dessen Gruppe. Den Zugang gibt Linus-Mail als
`own.quickActions` mit, die anderen Add-ins als `siblings.quickActions`: `quickActionsOver(frage)`
macht ihn aus einer Funktion, die Linus-Mail eine Nachricht schickt. Der Zugang:

- `load()` liefert Konten samt Ordnerbaum und alle Quick Actions, auch solche ohne Konto oder
  Zielordner.
- `change(änderung)` legt an, ändert, löscht oder holt zurück (`kind`: `add`, `edit`, `remove`,
  `restore`) und liefert den Stand danach; `problem` sagt, warum nichts geändert wurde.
- `onChanged(zuhörer)`, wahlweise: meldet, was anderswo geändert wurde. Ohne diese Meldung lädt der
  Abschnitt neu, wenn der User in ihn, ins Fenster oder in den Tab zurückkehrt.

«Kopieren» öffnet denselben Dialog mit Kontowahl und legt mit `add` eine neue an; das Original
bleibt. Vorgewählt sind das nächste andere Konto (`nextAccountId`) und dort der Ordner mit gleichem
Pfad oder gleichen Namen (`sameFolderIn`). Fehlt er, sagt es der Dialog, und der User wählt einen.

`null` heisst: Linus-Mail antwortet nicht, oder nicht innert 15 Sekunden; der Dialog sagt es, und die
Eingaben bleiben. Alles, was hin und her geht, ist reiner Text und taugt als Nachricht. Geprüft wird
im Dialog für den User und nochmals beim Speichern, denn dazwischen kann ein anderes Fenster etwas
geändert haben. Der User sieht immer Ordnernamen, nie Pfade.

Mit `own.subgroup` stehen die Abschnitte und `extras` in einer eigenen, einklappbaren Untergruppe
neben «Quick Actions» und «Über».

## Einen Befehl anmelden

Jedes Add-in führt die Befehle, die ohne das fragende Fenster gehen, an einer Stelle (Tabelle
oben). Was dort steht, erscheint in jedem
Befehlsmenü.

Ohne Suchwort ordnet das Menü mit `menuGroups`, in jedem Add-in gleich:

1. «Zuletzt verwendet»: höchstens fünf Befehle aller Add-ins, der jüngste zuerst.
2. Die Befehle zum gewählten Eintrag (zur Mail, zum Termin, zur Tabelle), falls es einen gibt.
3. Das Add-in, das das Menü zeigt.
4. Die anderen Add-ins nach ihrem Namen.

In jeder Gruppe steht alphabetisch nach dem Titel; jeder Befehl steht einmal, leere Gruppen
fehlen. Jede Gruppe hat eine Überschrift, die sich nicht wählen lässt. Was zuletzt verwendet wurde,
merkt sich jedes Add-in selbst (`withRecentCommand`, gelesen mit `parseRecentCommands`), unter
einer Kennung, die den Befehl und sein Add-in nennt. Beim Tippen gibt es keine Gruppen: Der beste
Treffer steht zuoberst, Gesperrtes unter allen anderen (`blockedLast`).

### Quick Actions im Befehlsmenü

Sie stehen als «Quick Action: Name» bei den Befehlen von Linus-Mail. Das Menü fragt beim Öffnen
mit `quickActionCommandsOver(frage).load(windowId)` und nennt das Fenster, aus dem es geöffnet
wurde; `null` heisst, es ist keines der Hauptfenster. Es wartet nicht darauf: Die Zeilen kommen
nach, oder sie fehlen. Rechts in der Zeile steht `detail`: das Konto, bei einer gesperrten kurz der
Grund; `hint` ist der ganze Grund als Tooltip. Eine gesperrte lässt sich nicht ausführen.

`run` gibt `windowId` und `selection` unverändert zurück. `selection` steht für die Mails, die beim
Öffnen markiert waren: Sind im selben Fenster inzwischen andere markiert, verschiebt Linus-Mail
nichts, und `message` sagt, warum. Diese Meldung zeigt das Add-in, in dem der User steht.

## Den Dialog einbauen

```tsx
import { SettingsDialog } from '…/linus-common/SettingsDialog'
import '…/linus-common/settings-dialog.css'

<SettingsDialog
  own={{ id, name, sections, change, hints, extras, subgroup, quickActions, about }}
  siblings={{ settings, setSetting, about, quickActions }}
  openLink={openInBrowser}
  onClose={close}
/>
```

Mit `asPage` ist der Dialog der einzige Inhalt eines Tabs: So öffnet ihn der Schraubenschlüssel
in Thunderbirds Add-on-Verwaltung (`options_ui` mit `open_in_tab`). Der Hintergrund ist dann nicht
abgedunkelt, ein Klick daneben schliesst nichts, und `onClose` schliesst den Tab. Die eigene
Gruppe steht wie immer zuoberst.

Die Farben gibt das Add-in über Variablen vor, am besten auf `.lsd`: `--linus-text`,
`--linus-muted`, `--linus-surface`, `--linus-hover`, `--linus-line`, `--linus-line-soft`,
`--linus-accent`, `--linus-accent-soft`, `--linus-warn`, `--linus-shadow`. Ohne Vorgabe gelten die
Farben des Systems.

Der Dialog sieht in jedem Add-in gleich aus: Seine Regeln setzen innerhalb von `.setd` alles
zurück, was das Add-in sonst für `button`, `input`, `.row` und Ähnliches vorgibt. Nur was das
Add-in als `extras` mitgibt, steht in einem Rahmen `.lsx` und folgt den Regeln des Add-ins.

Links klappt ein Klick auf den Namen eines Add-ins dessen Abschnitte ein und aus; der Dialog merkt
es sich (`localStorage`, `linus-settings-closed-groups`). Antwortet ein Add-in auf eine Änderung
nicht mehr, verschwindet seine Gruppe.

## Ein neues Linus-Add-in

1. Kennung, Name und Platz in `addons.ts` eintragen, Version erhöhen.
2. In allen Add-ins `npm run sync-common` und eine neue Version: Erst dann antworten sie dem
   neuen Add-in.
3. Im neuen Add-in das Abbild holen, Einstellungen, Befehle und «Über» beschreiben, die fünf
   Fragen in `runtime.onMessageExternal` beantworten und den Dialog einbauen. Ein Add-in ohne
   eigene Oberfläche beantwortet nur `settings` (mit `sections: []`) und `about`.
