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
| `commands.ts` | Das Befehls-Gespräch, die Prüfung der Antworten und `byTitle`: die alphabetische Reihenfolge des Befehlsmenüs. |
| `SettingsDialog.tsx`, `settings-dialog.css` | Der Dialog «Einstellungen»: Seitenleiste links mit Suchfeld, je Add-in eine einklappbare Gruppe, rechts der Abschnitt. |
| `fuzzy.ts`, `highlight.ts` | Die unscharfe Suche des Dialogs und ihre Fundstellen. |

## Die Gespräche

Alle über `runtime.sendMessage(<Kennung>, …)`. Gefragt und geantwortet wird nur unter den Kennungen
aus `addons.ts`.

| Frage | Antwort |
|---|---|
| `{ type: 'settings' }` | `{ name, sections: [{ id, title, fields }] }` |
| `{ type: 'setSetting', key, value }` | dieselbe Form mit `changed`; der Stand nach der Änderung |
| `{ type: 'commands' }` | `{ name, commands: [{ id, title, hint?, keys?, keywords? }] }` |
| `{ type: 'runCommand', id }` | `{ ok }` |

Ein Feld hat `key`, `label`, wahlweise `hint` und `disabled`, dazu `kind`:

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

Abschnitte ohne Felder (Change-Log, Über) gibt das Add-in dem Dialog als `extras` mit; die anderen
Add-ins sehen sie nicht.

| Add-in | Einstellungen | Befehle für die anderen |
|---|---|---|
| Linus-Mail | `src/core/settings/describe.ts` | `src/core/commands/shared.ts` (`SHARED_COMMANDS`) |
| Linus-Kalender | `src/core/settings/describe.ts` | `src/core/commands/conversation.ts` (`sharedCommands`) |
| Linus-Suche | `src/core/settings/describe.ts` | `src/core/commands/conversation.ts` (`OWN_COMMANDS`) |

## Einen Befehl anmelden

Jedes Add-in führt die Befehle, die ohne das fragende Fenster gehen, an einer Stelle (Tabelle
oben). Was dort steht, erscheint in jedem
Befehlsmenü. Das Menü ordnet mit `byTitle`: eine Liste, alphabetisch nach dem Titel, die Befehle
aller Add-ins gemischt; beim Tippen steht der beste Treffer zuoberst.

## Den Dialog einbauen

```tsx
import { SettingsDialog } from '…/linus-common/SettingsDialog'
import '…/linus-common/settings-dialog.css'

<SettingsDialog
  own={{ id, name, sections, change, hints, extras }}
  siblings={{ settings, setSetting }}
  onClose={close}
/>
```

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
3. Im neuen Add-in das Abbild holen, Einstellungen und Befehle beschreiben, die vier Fragen in
   `runtime.onMessageExternal` beantworten und den Dialog einbauen.
