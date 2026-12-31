import albatrossMark from '../assets/albatross.png'

const ICONS = {
  plus: (
    <>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  trash: (
    <>
      <path d="M4.5 7h15" />
      <path d="M9.5 7V4.8c0-.45.36-.8.8-.8h3.4c.44 0 .8.35.8.8V7" />
      <path d="M6.5 7l.8 11.2c.06.9.8 1.6 1.7 1.6h6c.9 0 1.64-.7 1.7-1.6L17.5 7" />
      <path d="M10 11v5.5M14 11v5.5" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 7h7M15 7h5M4 17h3M11 17h9" />
      <circle cx="13" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </>
  ),
  chevronDown: <path d="M6.5 9.2L12 14.5l5.5-5.3" />,
  chevronLeft: <path d="M14.8 6.5L9.5 12l5.3 5.5" />,
  chevronRight: <path d="M9.2 6.5L14.5 12l-5.3 5.5" />,
  swap: (
    <>
      <path d="M7.5 4.5L3.5 8.5l4 4" />
      <path d="M3.5 8.5h12" />
      <path d="M16.5 19.5l4-4-4-4" />
      <path d="M20.5 15.5h-12" />
    </>
  ),
  sparkles: (
    <>
      <path d="M11 3.5l1.6 4.8c.15.44.49.78.93.93l4.77 1.6-4.77 1.6c-.44.15-.78.49-.93.93L11 18.2l-1.6-4.84a1.4 1.4 0 00-.93-.93L3.7 10.83l4.77-1.6c.44-.15.78-.49.93-.93L11 3.5z" />
      <path d="M18.8 15.4l.65 1.95c.07.2.23.36.43.43l1.95.65-1.95.65c-.2.07-.36.23-.43.43l-.65 1.95-.65-1.95a.79.79 0 00-.43-.43l-1.95-.65 1.95-.65c.2-.07.36-.23.43-.43l.65-1.95z" />
    </>
  ),
  arrowUp: (
    <>
      <path d="M12 19V5" />
      <path d="M6 11l6-6 6 6" />
    </>
  ),
  arrowRight: (
    <>
      <path d="M5 12h14" />
      <path d="M13 6l6 6-6 6" />
    </>
  ),
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M15.5 8.5V6.8c0-1-.8-1.8-1.8-1.8H6.8c-1 0-1.8.8-1.8 1.8v6.9c0 1 .8 1.8 1.8 1.8h1.7" />
    </>
  ),
  check: <path d="M5 12.5l4.4 4.4L19 7.5" />,
  close: (
    <>
      <path d="M6 6l12 12" />
      <path d="M18 6L6 18" />
    </>
  ),
  minimize: <path d="M5 12h14" />,
  maximize: <rect x="5" y="5" width="14" height="14" rx="1.2" />,
  restore: (
    <>
      <rect x="8" y="4" width="12" height="12" rx="1.2" />
      <path d="M4 8v10.2c0 .99.81 1.8 1.8 1.8H16" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.8v2.1M12 19.1v2.1M2.8 12h2.1M19.1 12h2.1M5.5 5.5l1.5 1.5M17 17l1.5 1.5M18.5 5.5L17 7M7 17l-1.5 1.5" />
    </>
  ),
  moon: <path d="M20.2 14.6A8.6 8.6 0 019.4 3.8a8.6 8.6 0 1010.8 10.8z" />,
  eye: (
    <>
      <path d="M2.8 12s3.3-6.2 9.2-6.2S21.2 12 21.2 12s-3.3 6.2-9.2 6.2S2.8 12 2.8 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  eyeOff: (
    <>
      <path d="M4 4l16 16" />
      <path d="M9.9 5.9c.68-.08 1.38-.12 2.1-.12 5.9 0 9.2 6.2 9.2 6.2a16 16 0 01-2.5 3.3M14.1 18.1c-.68.08-1.38.12-2.1.12-5.9 0-9.2-6.2-9.2-6.2a16 16 0 012.5-3.3" />
      <path d="M9.9 9.9a3 3 0 004.2 4.2" />
    </>
  ),
  key: (
    <>
      <circle cx="7.6" cy="16.4" r="3.6" />
      <path d="M10.2 13.8L19 5" />
      <path d="M16.7 7.3l2.5 2.5M14.5 9.5l2.2 2.2" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="8.8" />
      <path d="M3.4 12h17.2M12 3.2c2.3 2.4 3.5 5.4 3.5 8.8s-1.2 6.4-3.5 8.8c-2.3-2.4-3.5-5.4-3.5-8.8s1.2-6.4 3.5-8.8z" />
    </>
  ),
  language: (
    <>
      <path d="M4 5.5h8.2M8.1 3.8v1.7" />
      <path d="M5.2 5.5c.4 2.9 2 5.7 4.8 7.6M10.6 5.5c-.7 3-2.5 5.8-6.1 7.6" />
      <path d="M12.6 20l3.9-9.2 3.9 9.2M14.1 16.8h4.8" />
    </>
  ),
  cube: (
    <>
      <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" />
      <path d="M12 12l8-4.5M12 12L4 7.5M12 12v9" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.8" />
      <path d="M12 11v5.2" />
      <circle cx="12" cy="7.7" r=".8" fill="currentColor" stroke="none" />
    </>
  ),
  alert: (
    <>
      <path d="M12 3.8l8.7 15.1H3.3L12 3.8z" />
      <path d="M12 9.3v4.3" />
      <circle cx="12" cy="16.4" r=".8" fill="currentColor" stroke="none" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 7.4v4.8h-4.8" />
      <path d="M4 16.6v-4.8h4.8" />
      <path d="M6.2 8.1A7.1 7.1 0 0118 7.4l2 4.8M18 15.9A7.1 7.1 0 016 16.6L4 11.8" />
    </>
  ),
  lock: (
    <>
      <rect x="4.8" y="10" width="14.4" height="10" rx="2.2" />
      <path d="M8.2 10V7.6a3.8 3.8 0 017.6 0V10" />
    </>
  ),
  message: (
    <>
      <path d="M4.2 5.3h15.6v11.1H9.1l-4.9 3.8V5.3z" />
      <path d="M8 9.5h8M8 12.7h5" />
    </>
  ),
  mail: (
    <>
      <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
      <path d="M4.3 7l7.7 6 7.7-6" />
    </>
  ),
  edit: (
    <>
      <path d="M4.5 19.5l1-4.5L16.2 4.3a1.6 1.6 0 012.3 0l1.2 1.2a1.6 1.6 0 010 2.3L9 18.5l-4.5 1z" />
      <path d="M14.8 5.8l3.4 3.4" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3l7 2.8v5.6c0 4.3-2.8 7.8-7 9.6-4.2-1.8-7-5.3-7-9.6V5.8L12 3z" />
      <path d="M8.7 12l2.2 2.2 4.4-4.5" />
    </>
  ),
  search: (
    <>
      <circle cx="10.8" cy="10.8" r="6.7" />
      <path d="M16 16l4.6 4.6" />
    </>
  ),
  external: (
    <>
      <path d="M13.5 5H19v5.5" />
      <path d="M19 5l-8.5 8.5" />
      <path d="M10.5 6H6.5A1.5 1.5 0 005 7.5v10A1.5 1.5 0 006.5 19h10a1.5 1.5 0 001.5-1.5v-4" />
    </>
  ),
  power: (
    <>
      <path d="M12 3.5v8" />
      <path d="M7.1 6.7a7.5 7.5 0 1010.1 0" />
    </>
  ),
}

export function Icon({ name, size = 18, strokeWidth = 1.6, className = '', title }) {
  const content = ICONS[name]
  if (!content) return null
  return (
    <svg
      className={`icon ${className}`.trim()}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={title ? undefined : 'true'}
      role={title ? 'img' : undefined}
      focusable="false"
    >
      {title ? <title>{title}</title> : null}
      {content}
    </svg>
  )
}

export function BrandMark({ size = 22 }) {
  return (
    <span className="brand-mark" style={{ width: size, height: size }} aria-hidden="true">
      <img src={albatrossMark} alt="" width={size} height={size} draggable={false} />
    </span>
  )
}
