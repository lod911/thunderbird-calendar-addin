// Der gemeinsame Baustein der Linus-Add-ins: wer dazugehört, wie sie einander nach Einstellungen
// und Befehlen fragen und sich für «Über» beschreiben, der Dialog «Einstellungen» und die
// Reihenfolge des Befehlsmenüs. Das Original liegt in Linus-Kalender (`src/linus-common`); die
// anderen Add-ins führen dort ein Abbild. Geändert wird nur das Original.

/** Steigt mit jeder Änderung am Baustein; die Abbilder nennen sie in `SOURCE.json` */
export const LINUS_COMMON_VERSION = '1.4.0'

export * from './AboutSection'
export * from './about'
export * from './addons'
export * from './commands'
export * from './menu-choice'
export * from './quick-action-commands'
export * from './quick-action-texts'
export * from './quick-actions'
export * from './quick-actions-conversation'
export * from './SettingsDialog'
export * from './settings'
