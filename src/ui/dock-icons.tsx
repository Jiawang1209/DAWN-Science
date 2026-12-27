import type { 坞房客 } from "./state/right-dock.js"

type DockIconName = Exclude<坞房客, "code"> | "all"

/** 坞的工具条和全部面板共用同一组轮廓。代码编辑器有独立的标题栏。 */
const shapes = {
  files: <>
    <path d="M3.5 19.5A2 2 0 0 1 2 17.6V6a2 2 0 0 1 2-2h4.8l2.5 2.6H18a2 2 0 0 1 2 2v.7" />
    <path d="m3.5 19.5 2.3-7A1.5 1.5 0 0 1 7.2 11h13.7a1 1 0 0 1 .95 1.3l-2 6a2 2 0 0 1-1.9 1.3H3.5Z" />
  </>,
  notebook: <>
    <path d="M18.5 6V4.5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h10.5a2 2 0 0 0 2-2V17M2 7h4M2 12h4M2 17h4" />
    <path d="m10 16.5.8-3.6 8.1-8.1a2 2 0 0 1 2.8 2.8l-8.1 8.1-3.6.8Z" />
  </>,
  route: <>
    <circle cx="5" cy="18.5" r="2.5" />
    <circle cx="19" cy="5.5" r="2.5" />
    <path d="M7.5 18.5H18a3.25 3.25 0 0 0 0-6.5H6a3.25 3.25 0 0 1 0-6.5h10.5" />
  </>,
  artifacts: <path d="M3 3v16a2 2 0 0 0 2 2h16M8 16v-5m5 5V4m5 12V8" />,
  literature: <path d="M12 6C9 4 5.5 3.8 2 4.5V19c3.5-.7 7-.5 10 1.5 3-2 6.5-2.2 10-1.5V4.5c-3.5-.7-7-.5-10 1.5Zm0 0v14" />,
  chat: <path d="M5.5 3.5h13A2.5 2.5 0 0 1 21 6v9a2.5 2.5 0 0 1-2.5 2.5H8L3 21V6a2.5 2.5 0 0 1 2.5-2.5Z" />,
  team: <>
    <circle cx="9" cy="7.5" r="3.75" />
    <path d="M2 20.5v-1.4A4.6 4.6 0 0 1 6.6 14.5h4.8a4.6 4.6 0 0 1 4.6 4.6v1.4M16 4a3.75 3.75 0 0 1 0 7.1M18.5 14.8a4.6 4.6 0 0 1 3.5 4.5v1.2" />
  </>,
  subagent: <>
    <circle cx="5.5" cy="5" r="2.5" />
    <circle cx="18.5" cy="5" r="2.5" />
    <circle cx="12" cy="19" r="2.5" />
    <path d="M5.5 7.5v2a2.5 2.5 0 0 0 2.5 2.5h8a2.5 2.5 0 0 0 2.5-2.5v-2M12 12v4.5" />
  </>,
  bot: <>
    <rect x="4" y="7" width="16" height="13" rx="3" />
    <path d="M9 3h3v4M2 13.5h2m16 0h2M9 12.5v2m6-2v2" />
  </>,
  overview: <>
    <rect x="2.5" y="3.5" width="19" height="17" rx="2.5" />
    <path d="M2.5 9h19M9 9v11.5" />
  </>,
  review: <>
    <path d="M13.5 2.5H6a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6.5-6.5Zm0 0V7a2 2 0 0 0 2 2H20" />
    <path d="M7.5 11.5h5m-2.5-2.5v5m0 3h6" />
  </>,
  web: <>
    <circle cx="12" cy="12" r="9.5" />
    <ellipse cx="12" cy="12" rx="4.2" ry="9.5" />
    <path d="M2.5 12h19" />
  </>,
  all: <>
    <rect x="3" y="3" width="7" height="7" rx="1.5" />
    <rect x="14" y="3" width="7" height="7" rx="1.5" />
    <rect x="3" y="14" width="7" height="7" rx="1.5" />
    <rect x="14" y="14" width="7" height="7" rx="1.5" />
  </>,
} satisfies Record<DockIconName, React.ReactElement>

export function DockIcon({ who }: { who: DockIconName }) {
  return (
    <svg className="icon" aria-hidden="true" focusable="false" width="17" height="17"
      viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
      strokeLinecap="round" strokeLinejoin="round">
      {shapes[who]}
    </svg>
  )
}
