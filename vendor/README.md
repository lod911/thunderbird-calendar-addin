# vendor

## linus-editor

Der Editor-Baustein von Linus-Mail: der Kern des Linus-Editors ohne Oberfläche
(Bearbeitungsbereich, Verlauf, Zeichenformat, Listen, Tabellen, Zwischenablage).
Linus-Kalender nutzt ihn für die Beschreibung von Terminen und Aufgaben.

- **Quelle:** <https://github.com/lod911/thunderbird-mail-addin>, Ordner `src/editor-module`
- **Stand:** siehe `linus-editor/SOURCE.json` (Version, Anzahl Dateien, Prüfsumme)
- **Lizenz:** GPL-3.0-or-later, Copyright (C) 2026 Li.O., wie das übrige Repository
  (`LICENSE`, `NOTICE`)

Der Ordner ist ein Abbild. **Hier wird nichts geändert.** Änderungen geschehen in Linus-Mail;
danach holt `npm run sync-editor` den neuen Stand. Ein Test (`scripts/sync-editor.test.ts`)
prüft das Abbild gegen seine Prüfsumme.
