/**
 * Ordnersymbol; mit einer Farbe wie der Knopf der Quick Action, ohne in der Textfarbe. Im dunklen
 * Design hellt `settings-dialog.css` die Farbe auf; gespeichert bleibt sie, wie sie ist.
 */
export function FolderIcon({ color }: { color?: string }) {
  return (
    <svg
      class={color ? 'qicon tint' : 'qicon'}
      style={color && { '--qicon-color': color }}
      viewBox="0 0 20 20"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M2.5 15.5v-11h5l1.8 2h8.2v9z"
        fill={color ? 'currentColor' : 'none'}
        fill-opacity=".3"
        stroke="currentColor"
        stroke-width={color ? 1.7 : 1.3}
        stroke-linejoin="round"
      />
    </svg>
  )
}
