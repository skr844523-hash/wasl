import { useId } from 'react'

/**
 * The WASL mark: a speech bubble carrying a pulse (a "connection" wave).
 * Pure SVG so it stays crisp at any size and costs no network request.
 */
export function LogoMark({ size = 64, className = '', flat = false }) {
  const raw = useId()
  const uid = 'lg' + raw.replace(/[^a-zA-Z0-9]/g, '')
  const bg = `url(#${uid}bg)`
  const bub = `url(#${uid}bub)`

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={className}
      role="img"
      aria-label="WASL"
      style={{ display: 'block' }}
    >
      <defs>
        <linearGradient id={`${uid}bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={flat ? 'var(--brand)' : '#2ee6a8'} />
          <stop offset="55%" stopColor={flat ? 'var(--brand)' : '#0fb47f'} />
          <stop offset="100%" stopColor={flat ? 'var(--brand)' : '#0b6f63'} />
        </linearGradient>
        <linearGradient id={`${uid}bub`} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#dcfff2" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="98" height="98" rx="29" fill={bg} />
      <rect x="1" y="1" width="98" height="98" rx="29" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="1.4" />
      <path
        d="M29 29h42a12 12 0 0 1 12 12v16a12 12 0 0 1-12 12H53L37 82V69h-8a12 12 0 0 1-12-12V41a12 12 0 0 1 12-12z"
        fill={bub}
        opacity="0.97"
      />
      <path
        d="M30 51.5c4.6-8.4 9.2-8.4 13.8 0s9.2 8.4 13.8 0 8.4-7.6 11.4-3.2"
        stroke="#0a6a56"
        strokeWidth="5.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
        opacity="0.9"
      />
      <circle cx="73.5" cy="44" r="3.1" fill="#0a6a56" opacity="0.55" />
    </svg>
  )
}

export function Wordmark({ className = '', size = 38, gradient = true }) {
  return (
    <span
      className={'font-display font-extrabold leading-none ' + className}
      style={{
        fontSize: size,
        letterSpacing: '-0.02em',
        background: gradient ? 'linear-gradient(104deg, #6ee7b7 0%, #10b981 48%, #0d9488 100%)' : undefined,
        WebkitBackgroundClip: gradient ? 'text' : undefined,
        backgroundClip: gradient ? 'text' : undefined,
        color: gradient ? 'transparent' : 'var(--text)',
      }}
    >
      وصل
    </span>
  )
}

export function BrandLock({ size = 34, sub, className = '' }) {
  return (
    <div className={'flex items-center gap-2.5 ' + className}>
      <LogoMark size={size} />
      <div className="min-w-0">
        <Wordmark size={Math.round(size * 0.66)} />
        {sub ? <p className="dim text-[10.5px] leading-tight mt-0.5 truncate">{sub}</p> : null}
      </div>
    </div>
  )
}
