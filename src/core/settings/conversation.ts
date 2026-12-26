// Das Einstellungs-Gespräch zwischen den Linus-Add-ins liegt im gemeinsamen Baustein
// (`src/linus-common`). Hier steht nur, wer aus der Sicht von Linus-Kalender die anderen sind.
import { LINUS_CALENDAR_ID, type LinusAddon, siblingsOf } from '../../linus-common/addons'
import {
  parseSiblingSettings as parseSettings,
  type SiblingSettings,
} from '../../linus-common/settings'

export { LINUS_CALENDAR_ID, LINUS_MAIL_ID } from '../../linus-common/addons'
export {
  HEX_COLOR,
  type SettingField,
  type SettingOption,
  type SettingSection,
  type SettingsAnswer,
  type SettingsRequest,
  type SiblingSettings,
} from '../../linus-common/settings'

export type Sibling = LinusAddon

/** Die anderen Linus-Add-ins: Nur sie werden gefragt, und nur ihnen wird geantwortet */
export const SIBLINGS: readonly Sibling[] = siblingsOf(LINUS_CALENDAR_ID)

export const isSibling = (addonId: unknown): boolean => SIBLINGS.some(({ id }) => id === addonId)

/** Wie im Baustein, aber nur für die anderen: Die eigene Kennung ist kein Geschwister */
export const parseSiblingSettings = (addonId: string, answer: unknown): SiblingSettings | null =>
  isSibling(addonId) ? parseSettings(addonId, answer) : null
