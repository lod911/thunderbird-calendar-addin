// Die Einstellungen des Add-ins Linus-Mail, gelesen und geändert über die Brücke zwischen den
// Add-ins (K8.8). Gespeichert werden sie bei Linus-Mail; hier liegt nichts davon.
import { type MailSettingSection, parseMailSections } from '../core/settings/mail-settings'
import { askLinusMail } from './mail-action'

/** `null`: Linus-Mail ist nicht installiert, oder seine Version beschreibt keine Einstellungen */
export async function loadMailSettings(): Promise<MailSettingSection[] | null> {
  return parseMailSections(await askLinusMail({ type: 'settings' }))
}

/** @returns Der Stand danach: Ein Feld kann andere erscheinen oder verschwinden lassen */
export async function changeMailSetting(
  key: string,
  value: string | boolean,
): Promise<MailSettingSection[] | null> {
  const message = { type: 'setSetting', key, value }
  return parseMailSections(await askLinusMail(message))
}
