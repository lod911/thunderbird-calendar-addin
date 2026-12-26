// Einstellungs-Gespräch, fragende Seite: die Einstellungen eines anderen Linus-Add-ins, gelesen
// und geändert über die Brücke zwischen den Add-ins. Gespeichert werden sie dort; hier liegt
// nichts davon.
import {
  isSibling,
  parseSiblingSettings,
  type SettingsRequest,
  type SiblingSettings,
} from '../core/settings/conversation'
import { askAddon } from './mail-action'

/**
 * `null`: Das Add-in ist nicht installiert, abgeschaltet, oder seine Version beschreibt keine
 * Einstellungen.
 */
export async function loadSiblingSettings(addonId: string): Promise<SiblingSettings | null> {
  if (!isSibling(addonId)) return null
  return parseSiblingSettings(addonId, await askAddon(addonId, { type: 'settings' }))
}

/** @returns Der Stand danach: Ein Feld kann andere erscheinen oder verschwinden lassen */
export async function changeSiblingSetting(
  addonId: string,
  key: string,
  value: string | boolean,
): Promise<SiblingSettings | null> {
  if (!isSibling(addonId)) return null
  const request: SettingsRequest = { type: 'setSetting', key, value }
  return parseSiblingSettings(addonId, await askAddon(addonId, request))
}
