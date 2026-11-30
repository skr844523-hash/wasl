import { useState } from 'react'

const GRADIENTS = [
  'from-emerald-500 to-teal-700',
  'from-teal-400 to-emerald-700',
  'from-lime-500 to-emerald-800',
  'from-cyan-500 to-emerald-700',
  'from-emerald-600 to-slate-800',
]

function initials(name) {
  const s = String(name || '?').trim()
  if (!s) return '?'
  const parts = s.split(/\s+/).slice(0, 2)
  return parts.map((p) => p[0]).join('').toUpperCase()
}

function hashOf(str) {
  let h = 0
  for (let i = 0; i < String(str || '').length; i++) h = (h * 31 + String(str).charCodeAt(i)) % 9973
  return h
}

export default function Avatar({ name, url, size = 46, online, ring, className = '' }) {
  const [broken, setBroken] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const box = { width: size, height: size, minWidth: size }
  const grad = GRADIENTS[hashOf(name) % GRADIENTS.length]
  const dot = Math.max(9, Math.round(size * 0.24))

  return (
    <div className={'relative shrink-0 ' + className} style={box}>
      <div
        className={
          'w-full h-full rounded-full overflow-hidden flex items-center justify-center bg-gradient-to-br ' +
          grad +
          (ring === 'seen' ? ' ring-2 ring-neutral-500/60 ring-offset-2 ring-offset-[var(--bg)]' : ring ? ' ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--bg)]' : '')
        }
        style={box}
      >
        {url && !broken ? (
          <>
            <img
              src={url}
              alt={name || ''}
              className={'w-full h-full object-cover ' + (loaded ? '' : 'opacity-0')}
              onLoad={() => setLoaded(true)}
              onError={() => setBroken(true)}
            />
            {!loaded && <span className="absolute text-white font-semibold" style={{ fontSize: size * 0.34 }}>{initials(name)}</span>}
          </>
        ) : (
          <span className="text-white font-semibold select-none" style={{ fontSize: Math.round(size * 0.36) }}>
            {initials(name)}
          </span>
        )}
      </div>
      {online && (
        <span
          className="absolute bottom-0 end-0 rounded-full bg-emerald-400 border-2"
          style={{ width: dot, height: dot, borderColor: 'var(--surface)' }}
        />
      )}
    </div>
  )
}
