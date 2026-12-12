/** 16px line icons drawn on one grid with one stroke weight. They take the text colour. */
const PATHS = {
  expand: <path d="M2 6V2h4m4 0h4v4m0 4v4h-4m-4 0H2v-4" />,
  shrink: <path d="M6 2v4H2m12 0h-4V2m0 12v-4h4M2 10h4v4" />,
  play: <path d="M5 3.2v9.6L12.8 8 5 3.2z" fill="currentColor" stroke="none" />,
  pause: <path d="M4.5 3.5h2.4v9H4.5zM9.1 3.5h2.4v9H9.1z" fill="currentColor" stroke="none" />,
  stop: <rect x="4" y="4" width="8" height="8" rx="1.2" fill="currentColor" stroke="none" />,
  volume: <path d="M2.5 6.2h2.2L8 3.5v9L4.7 9.8H2.5V6.2zM10.4 5.8a3 3 0 010 4.4M12.2 4a5.6 5.6 0 010 8" />,
  muted: <path d="M2.5 6.2h2.2L8 3.5v9L4.7 9.8H2.5V6.2zM10.6 6l3.4 4M14 6l-3.4 4" />,
  loop: <path d="M3 7V6.2A2.2 2.2 0 015.2 4H13M11 2l2 2-2 2M13 9v.8a2.2 2.2 0 01-2.2 2.2H3M5 14l-2-2 2-2" />,
  plus: <path d="M8 3.5v9M3.5 8h9" />,
  close: <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />,
  undo: <path d="M6 3.5L3 6.5l3 3M3.4 6.5h6a3.3 3.3 0 010 6.6H7" />,
  trash: <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5M6.8 7v3.6M9.2 7v3.6" />,
  help: <path d="M8 14A6 6 0 108 2a6 6 0 000 12zM6.4 6.4a1.7 1.7 0 113 1c-.6.6-1.4.9-1.4 1.8M8 11.4v.2" />,
  chevronDown: <path d="M4 6l4 4 4-4" />,
  chevronUp: <path d="M4 10l4-4 4 4" />,
  pencil: <path d="M3 13l.6-2.8L10.9 2.9a1.2 1.2 0 011.7 0l.5.5a1.2 1.2 0 010 1.7L5.8 12.4 3 13zM9.8 4l2.2 2.2" />,
  copy: <path d="M6 6h6.5a.5.5 0 01.5.5V13a.5.5 0 01-.5.5H6a.5.5 0 01-.5-.5V6.500A.5.5 0 016 6zM10.500 6V3.500a.5.5 0 00-.5-.5H3.500a.5.5 0 00-.5.5V10a.5.5 0 00.5.5h2" />,
  download: <path d="M8 2.500v8M4.800 7.500L8 10.700l3.200-3.200M3 13.500h10" />,
  upload: <path d="M8 10.500v-8M4.800 5.700L8 2.500l3.200 3.200M3 13.500h10" />,
  speaker: <path d="M2.5 6.2h2.2L8 3.5v9L4.7 9.8H2.5V6.2zM10.6 6.2a2.6 2.6 0 010 3.6" />,
  settings: (
    <>
      <circle cx="8" cy="8" r="2.2" />
      <path d="M8 2.2v1.6M8 12.2v1.6M2.2 8h1.6M12.2 8h1.6M3.9 3.9l1.1 1.1M11 11l1.1 1.1M12.1 3.9L11 5M5 11l-1.1 1.1" />
    </>
  ),
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name, size = 16 }: { name: IconName; size?: number }): JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      style={{ flexShrink: 0 }}
    >
      {PATHS[name]}
    </svg>
  )
}
