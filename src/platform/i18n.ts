export function getMessage(key: string, substitutions?: string[]): string {
  return messenger.i18n.getMessage(key, substitutions)
}
