// Der gemeinsame Baustein der Linus-Add-ins: wer dazugehört, wie sie einander nach Einstellungen
// und Befehlen fragen, der Dialog «Einstellungen» und die Reihenfolge des Befehlsmenüs.
// Das Original liegt in Linus-Kalender (`src/linus-common`); die anderen Add-ins führen ein Abbild
// unter `vendor/linus-common`. Geändert wird nur das Original.

/** Steigt mit jeder Änderung am Baustein; die Abbilder nennen sie in `SOURCE.json` */
export const LINUS_COMMON_VERSION = '1.0.0'

export * from './addons'
export * from './commands'
export * from './SettingsDialog'
export * from './settings'
