/** Beim Build aus package.json und node_modules erzeugt (vite.config.ts) */
declare module 'virtual:libraries' {
  const libraries: import('../scripts/libraries').Libraries
  export default libraries
}

/** Textdateien als Zeichenkette (Vite) */
declare module '*?raw' {
  const text: string
  export default text
}
