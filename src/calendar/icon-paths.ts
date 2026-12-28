// Die Symbole als Linienzeichnungen: nur die Pfade, damit auch die
// Einladungskarte in der Mail sie ohne Preact zeichnen kann.
export const ICON_PATHS = {
  gear: 'M4 7h8M19 7h1M4 17h2M13 17h7M15.5 4.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5M9.5 14.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5',
  cal: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M8 3v4M16 3v4',
  mail: 'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 7l9 6 9-6',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  check: 'M5 12l5 5 9-10',
  plus: 'M12 5v14M5 12h14',
  left: 'M15 6l-6 6 6 6',
  right: 'M9 6l6 6-6 6',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7v5l3 2',
  bell: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
  x: 'M6 6l12 12M18 6L6 18',
  search: 'M11 5a6 6 0 1 0 0 12a6 6 0 1 0 0-12M20 20l-4-4',
  task: 'M8 4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4zM8 12l3 3 5-6',
  reply: 'M10 8l-5 4 5 4M5 12h9a5 5 0 0 1 5 5v1',
  fwd: 'M14 8l5 4-5 4M19 12h-9a5 5 0 0 0-5 5v1',
  clip: 'M8 12l5-5a3 3 0 0 1 4 4l-7 7a4.5 4.5 0 0 1-6-6l7-7',
  cmd: 'M5 8l4 4-4 4M12 16h7',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  table:
    'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M3 15h18M10 5v14',
  cols: 'M4.5 4h2A1.5 1.5 0 0 1 8 5.5v13A1.5 1.5 0 0 1 6.5 20h-2A1.5 1.5 0 0 1 3 18.5v-13A1.5 1.5 0 0 1 4.5 4zM11 4h2a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 13 20h-2a1.5 1.5 0 0 1-1.5-1.5v-13A1.5 1.5 0 0 1 11 4zM17.5 4h2A1.5 1.5 0 0 1 21 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-2a1.5 1.5 0 0 1-1.5-1.5v-13A1.5 1.5 0 0 1 17.5 4z',
  week: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 4v16M15 4v16',
  month:
    'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM3 9.5h18M3 15h18M9 4v16M15 4v16',
  side: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 4v16',
  user: 'M12 4.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7M5 20a7 7 0 0 1 14 0',
  pin: 'M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11zM12 7.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5',
  lock: 'M7 11h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2zM8 11V8a4 4 0 0 1 8 0v3',
  warn: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  repeat: 'M4 12a8 8 0 0 1 14-5l2 2M20 5v4h-4M20 12a8 8 0 0 1-14 5l-2-2M4 19v-4h4',
  olist: 'M10 6h10M10 12h10M10 18h10M4 5l1.5-1v4M4 8h3M4 14.5a1.5 1.5 0 1 1 2.6 1L4 18h3',
  unlink: 'M10 7l1.5-1.5a4 4 0 0 1 6 6L16 13M14 17l-1.5 1.5a4 4 0 0 1-6-6L8 11M4 4l16 16',
  copy: 'M9 8h10a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h3',
  trash:
    'M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2',
  clear: 'M6 5h12M12 5l-2 14M8 19h4M15 15l5 5M20 15l-5 5',
  undo: 'M9 7l-5 4 5 4M4 11h10a5 5 0 0 1 0 10h-3',
  redo: 'M15 7l5 4-5 4M20 11H10a5 5 0 0 0 0 10h3',
  // Sanduhr: «wartet auf …» (V172)
  wait: 'M7 4h10M7 20h10M8 4v3a4 4 0 0 0 8 0V4M8 20v-3a4 4 0 0 1 8 0v3',
  // Wie `side`, mit der Leiste rechts: die Aufgabenliste
  sideRight: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM15 4v16',
  // Kalenderblatt mit Punkt: zum heutigen Tag springen, wenn «Heute» keinen Platz hat
  today:
    'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M8 3v4M16 3v4M11 15.5a1 1 0 1 0 2 0a1 1 0 1 0-2 0',
} as const

export type IconName = keyof typeof ICON_PATHS
