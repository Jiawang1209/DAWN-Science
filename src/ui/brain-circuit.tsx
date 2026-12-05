/** Local vector asset shared by conversation and desktop terminal; no image/emoji fallback. */
export function BrainCircuitIcon({ active = false }: { active?: boolean }) {
  return <svg className="brain-circuit-icon" data-active={String(active)} viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <g className="brain-circuit-brain">
      <path d="M11.5 5.5C11.5 4 10.3 2.8 8.8 2.8S6 4.1 6 5.7C3.6 6 2.4 8.5 3.6 10.5C1.8 12.4 2.3 15.5 4.5 16.6C4 19.1 5.7 21 8 21C10 21 11.5 19.5 11.5 17.5Z" />
      <path d="M6 5.7L6.5 7M3.6 10.5L5 10M4.5 16.6L6.2 17M11.5 9C11 11.2 9.7 12.7 8 13M11.5 16C10.2 15.8 9.4 16.3 9 17.5" />
    </g>
    <g className="brain-circuit-wires">
      <path d="M11.5 8H20M16 8V5C16 3.9 16.9 3 18 3M11.5 13H16M11.5 18H18C19.1 18 20 18.9 20 20V21" />
      <circle cx="20" cy="8" r=".65"/><circle cx="18" cy="3" r=".65"/><circle cx="16" cy="13" r=".65"/><circle cx="20" cy="21" r=".65"/>
    </g>
  </svg>
}
