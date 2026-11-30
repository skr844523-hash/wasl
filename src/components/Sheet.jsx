import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

/**
 * Portaled sheet. Bottom-anchored on phones, centered from md up.
 * Uses --visual-height so the iOS keyboard never swallows the content.
 */
export default function Sheet({ open, onClose, title, children, footer, maxW = 'max-w-lg' }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  const host = document.getElementById('app-shell') || document.body

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center"
      style={{ height: 'var(--visual-height, 100dvh)' }}
    >
      <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px] fade" onClick={onClose} />
      <div
        className={
          'relative w-full ' + maxW + ' surface border border-line rounded-t-3xl md:rounded-3xl shadow-2xl pop ' +
          'flex flex-col overflow-hidden'
        }
        style={{ maxHeight: 'calc(var(--visual-height, 100dvh) - 1.5rem)' }}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-line shrink-0">
          <h2 className="font-display text-lg font-bold txt">{title}</h2>
          <button onClick={onClose} className="p-2 -me-2 rounded-full tap hover:bg-[var(--surface2)]" aria-label="close">
            <X size={20} className="dim" />
          </button>
        </div>
        <div className="overflow-y-auto flex-1 min-h-0 px-4 py-4">{children}</div>
        {footer && <div className="shrink-0 border-t border-line px-4 pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] pt-3">{footer}</div>}
      </div>
    </div>,
    host,
  )
}
