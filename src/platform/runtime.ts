export function getAddonVersion(): string {
  return messenger.runtime.getManifest().version
}
