// Zweiter Lauf des Builds: das Skript der Einladungskarte. Thunderbird lädt es als klassisches
// Skript in die gezeigte Mail; es muss darum eine einzige Datei ohne Importe sein.
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig({
  root: 'src',
  build: {
    outDir: '../dist',
    // Der erste Lauf hat den Ordner geleert und gefüllt
    emptyOutDir: false,
    copyPublicDir: false,
    sourcemap: true,
    rolldownOptions: {
      input: fileURLToPath(new URL('./src/card/main.ts', import.meta.url)),
      output: { format: 'iife', entryFileNames: 'card.js' },
    },
  },
})
