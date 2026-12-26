// Das Befehlsmenü zeigt seine Zeilen alphabetisch nach dem Titel: die eigenen Befehle und die der
// anderen Linus-Add-ins in einer Liste. Die Tests nennen, was im Menü steht; diese Hilfe ordnet es.
const ORDER = new Intl.Collator('de', {
  sensitivity: 'base',
  numeric: true,
  ignorePunctuation: true,
})

export const alphabetical = <T extends string | null | undefined>(labels: readonly T[]): T[] =>
  [...labels].sort((a, b) => ORDER.compare(a ?? '', b ?? ''))
