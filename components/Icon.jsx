// Pictogrammes au trait, décoratifs : le libellé est toujours écrit à côté.
const PATHS = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  book: 'M4 5a2 2 0 0 1 2-2h14v15H6a2 2 0 0 0-2 2zM4 20a2 2 0 0 0 2 1h14v-3',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  calendar: 'M4 6h16v15H4zM4 10h16M8 3v5M16 3v5',
  award: 'M18 9a6 6 0 1 1-12 0 6 6 0 0 1 12 0zM8.500 14L7 21l5-3 5 3-1.500-7',
  users: 'M13 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM2 21c0-4 3-6 7-6s7 2 7 6M16 4a4 4 0 0 1 0 8M18 15c3 .500 4 3 4 6',
  palette: 'M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 0-4h-1a1 1 0 0 1 0-2h3a5 5 0 0 0 0-10zM7.5 10h.01M10 6.5h.01M15 7h.01M17 11h.01',
  building: 'M3 21h18M5 21V5l7-2 7 2v16M9 21v-4h6v4M9 8h.01M15 8h.01M9 12h.01M15 12h.01',
  'user-check': 'M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M16 11l2 2 4-4',
  settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42',
  chart: 'M4 20V4M4 20h17M8 16v-5M13 16V8M18 16v-3',
  play: 'M8 5l11 7-11 7z',
  check: 'M4 12l5 5L20 6',
  logout: 'M14 4H5v16h9M10 12h11M17 8l4 4-4 4'
}

export default function Icon({ name, size = 22 }) {
  return (
    <svg className="icon" aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  )
}
