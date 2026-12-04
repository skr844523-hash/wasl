import { useEffect, useMemo, useRef, useState } from 'react'
import { X, Pencil, Type, Smile, Crop, RotateCw, Undo2, Wand2, Check, Loader2, Plus } from 'lucide-react'
import { useI18n } from '../hooks/ui'
import StickerTray from './StickerTray'

/* sticker images are loaded once and shared between the preview canvas and the final export */
const stickerImgs = new Map()
function loadStickerImg(url) {
  if (stickerImgs.has(url)) return stickerImgs.get(url)
  const p = new Promise((resolve) => {
    const im = new Image()
    im.crossOrigin = 'anonymous'
    im.onload = () => resolve(im)
    im.onerror = () => resolve(null)
    im.src = url
  })
  stickerImgs.set(url, p)
  return p
}

/* A phone-friendly photo editor for statuses: crop, rotate, draw, text, stickers, filters, caption.
   Everything happens on a canvas inside the app; only the finished picture is uploaded. */

const COLORS = ['#ffffff', '#111111', '#ef4444', '#f59e0b', '#facc15', '#22c55e', '#06b6d4', '#3b82f6', '#a855f7', '#ec4899']
const FILTERS = [
  { id: 'none', css: 'none', ar: 'أصلي', en: 'Original' },
  { id: 'vivid', css: 'saturate(1.5) contrast(1.08)', ar: 'زاهي', en: 'Vivid' },
  { id: 'warm', css: 'sepia(0.35) saturate(1.25) hue-rotate(-8deg)', ar: 'دافئ', en: 'Warm' },
  { id: 'cool', css: 'saturate(1.1) hue-rotate(12deg) brightness(1.04)', ar: 'بارد', en: 'Cool' },
  { id: 'bw', css: 'grayscale(1) contrast(1.1)', ar: 'أبيض وأسود', en: 'B&W' },
  { id: 'fade', css: 'contrast(0.85) brightness(1.1) saturate(0.8)', ar: 'باهت', en: 'Fade' },
]
const RATIOS = [
  { id: 'free', v: 0, label: '⛶' },
  { id: '1', v: 1, label: '1:1' },
  { id: '45', v: 4 / 5, label: '4:5' },
  { id: '916', v: 9 / 16, label: '9:16' },
]
const STICKERS = ['😀', '😂', '😍', '🥰', '😎', '🤔', '😢', '😡', '👍', '🙏', '❤️', '🔥', '🎉', '✨', '💯', '🌙', '☀️', '🕌']
const MAX_W = 1080

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => resolve({ img, url })
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('IMAGE')) }
    img.src = url
  })
}

/* the base picture after rotation and crop, before filter and overlays */
function baseCanvas(st) {
  const { img, rot, ratio } = st
  const sw = img.naturalWidth, sh = img.naturalHeight
  const turned = rot % 2 === 1
  let w = turned ? sh : sw, h = turned ? sw : sh
  const scale = Math.min(1, MAX_W / Math.max(w, h))
  const rw = Math.round(w * scale), rh = Math.round(h * scale)
  const rc = document.createElement('canvas')
  rc.width = rw; rc.height = rh
  const rctx = rc.getContext('2d')
  rctx.translate(rw / 2, rh / 2)
  rctx.rotate((rot * Math.PI) / 2)
  const dw = turned ? rh : rw, dh = turned ? rw : rh
  rctx.drawImage(img, -dw / 2, -dh / 2, dw, dh)
  if (!ratio) return rc
  let cw = rw, ch = Math.round(rw / ratio)
  if (ch > rh) { ch = rh; cw = Math.round(rh * ratio) }
  const cc = document.createElement('canvas')
  cc.width = cw; cc.height = ch
  cc.getContext('2d').drawImage(rc, Math.round((rw - cw) / 2), Math.round((rh - ch) / 2), cw, ch, 0, 0, cw, ch)
  return cc
}

function paint(canvas, st) {
  const base = baseCanvas(st)
  canvas.width = base.width; canvas.height = base.height
  const ctx = canvas.getContext('2d')
  const f = FILTERS.find((x) => x.id === st.filter)
  ctx.filter = f ? f.css : 'none'
  ctx.drawImage(base, 0, 0)
  ctx.filter = 'none'
  const W = canvas.width
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'
  for (const s of st.strokes) {
    if (!s.pts.length) continue
    ctx.strokeStyle = s.color; ctx.lineWidth = s.size * W
    ctx.beginPath()
    ctx.moveTo(s.pts[0][0] * W, s.pts[0][1] * canvas.height)
    for (const p of s.pts) ctx.lineTo(p[0] * W, p[1] * canvas.height)
    if (s.pts.length === 1) ctx.lineTo(s.pts[0][0] * W + 0.1, s.pts[0][1] * canvas.height)
    ctx.stroke()
  }
  for (const it of st.items) {
    if (it.kind === 'img') {
      const im = stickerImgs.get(it.url)
      if (im && im instanceof HTMLImageElement) {
        const w = it.size * W
        const h = (w * im.naturalHeight) / (im.naturalWidth || 1)
        ctx.drawImage(im, it.x * W - w / 2, it.y * canvas.height - h / 2, w, h)
      }
      continue
    }
    ctx.fillStyle = it.color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    const px = it.size * W
    ctx.font = (it.kind === 'text' ? 'bold ' : '') + px + 'px system-ui, "Noto Naskh Arabic", sans-serif'
    if (it.kind === 'text') {
      ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = px * 0.18
    }
    ctx.fillText(it.text, it.x * W, it.y * canvas.height)
    ctx.shadowBlur = 0
  }
}

export default function StoryEditor({ files, onCancel, onPost }) {
  const { t, lang } = useI18n()
  const [list, setList] = useState([])
  const [idx, setIdx] = useState(0)
  const [tool, setTool] = useState('filter')
  const [color, setColor] = useState('#ffffff')
  const [size, setSize] = useState(0.012)
  const [word, setWord] = useState('')
  const [pendingImg, setPendingImg] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const canvasRef = useRef(null)
  const drawing = useRef(null)

  useEffect(() => {
    let alive = true
    ;(async () => {
      const out = []
      for (const f of files) {
        try {
          const { img } = await loadImage(f)
          out.push({ file: f, img, rot: 0, ratio: 0, filter: 'none', strokes: [], items: [], caption: '' })
        } catch { /* skip an unreadable picture */ }
      }
      if (alive) { setList(out); if (!out.length) setErr(t('error')) }
    })()
    return () => { alive = false }
  }, [files])

  const cur = list[idx]
  const patch = (p) => setList((l) => l.map((s, i) => (i === idx ? { ...s, ...p } : s)))

  useEffect(() => { if (cur && canvasRef.current) paint(canvasRef.current, cur) }, [cur])

  const pos = (e) => {
    const r = canvasRef.current.getBoundingClientRect()
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]
  }
  const down = (e) => {
    if (!cur) return
    const p = pos(e)
    if (tool === 'draw') {
      drawing.current = { color, size, pts: [p] }
      patch({ strokes: [...cur.strokes, drawing.current] })
      try { canvasRef.current.setPointerCapture(e.pointerId) } catch { /* ignore */ }
    } else if (tool === 'text' && word.trim()) {
      patch({ items: [...cur.items, { kind: 'text', text: word.trim(), color, size: 0.07, x: p[0], y: p[1] }] })
    } else if (tool === 'sticker' && pendingImg) {
      patch({ items: [...cur.items, { kind: 'img', url: pendingImg, size: 0.3, x: p[0], y: p[1] }] })
    } else if (tool === 'sticker' && word) {
      patch({ items: [...cur.items, { kind: 'sticker', text: word, color: '#fff', size: 0.14, x: p[0], y: p[1] }] })
    }
  }
  const move = (e) => {
    if (!drawing.current) return
    drawing.current.pts.push(pos(e))
    if (canvasRef.current && cur) paint(canvasRef.current, cur)
  }
  const up = () => { drawing.current = null }
  const undo = () => {
    if (!cur) return
    if (cur.items.length && (tool !== 'draw' || !cur.strokes.length)) patch({ items: cur.items.slice(0, -1) })
    else if (cur.strokes.length) patch({ strokes: cur.strokes.slice(0, -1) })
  }

  const post = async () => {
    setBusy(true)
    try {
      const outs = []
      for (const s of list) {
        await Promise.all(s.items.filter((it) => it.kind === 'img').map((it) => loadStickerImg(it.url)))
        const c = document.createElement('canvas')
        paint(c, s)
        const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.86))
        outs.push({ blob, caption: s.caption.trim() })
      }
      await onPost(outs)
    } catch (e) { setErr(t('error')); setBusy(false) }
  }

  const tools = useMemo(() => [
    { id: 'crop', Icon: Crop, label: lang === 'ar' ? 'قص' : 'Crop' },
    { id: 'filter', Icon: Wand2, label: lang === 'ar' ? 'فلتر' : 'Filter' },
    { id: 'draw', Icon: Pencil, label: lang === 'ar' ? 'رسم' : 'Draw' },
    { id: 'text', Icon: Type, label: lang === 'ar' ? 'نص' : 'Text' },
    { id: 'sticker', Icon: Smile, label: lang === 'ar' ? 'ملصق' : 'Sticker' },
  ], [lang])

  return (
    <div className="fixed inset-0 z-[70] bg-black flex flex-col" style={{ height: 'var(--visual-height, 100dvh)' }}>
      <div className="flex items-center gap-2 px-3 shrink-0" style={{ paddingTop: 'calc(var(--sat) + 0.5rem)' }}>
        <button onClick={onCancel} disabled={busy} className="p-2" aria-label={t('close')}><X size={22} className="text-white" /></button>
        <span className="flex-1" />
        <button onClick={undo} className="p-2" aria-label="undo"><Undo2 size={20} className="text-white/90" /></button>
      </div>

      <div className="flex-1 min-h-0 flex items-center justify-center px-2">
        {!cur ? (err ? <p className="text-white/70 text-sm">{err}</p> : <Loader2 className="animate-spin text-white" />) : (
          <canvas
            ref={canvasRef}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            className="max-w-full max-h-full rounded-xl"
            style={{ touchAction: 'none' }}
          />
        )}
      </div>

      {cur && (
        <div className="shrink-0 px-3 pt-2">
          {list.length > 1 && (
            <div className="flex gap-2 overflow-x-auto no-bar pb-2">
              {list.map((s, i) => (
                <button key={i} onClick={() => setIdx(i)} className={'w-11 h-11 rounded-lg overflow-hidden shrink-0 ' + (i === idx ? 'ring-2 ring-white' : 'opacity-60')}>
                  <img src={s.img.src} alt="" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}

          {tool === 'crop' && (
            <div className="flex gap-2 items-center pb-2">
              {RATIOS.map((r) => (
                <button key={r.id} onClick={() => patch({ ratio: r.v, strokes: [], items: [] })} className={'px-3 py-1.5 rounded-full text-sm tap ' + (cur.ratio === r.v ? 'bg-white text-black' : 'bg-white/15 text-white')}>{r.label}</button>
              ))}
              <button onClick={() => patch({ rot: (cur.rot + 1) % 4, strokes: [], items: [] })} className="p-2 rounded-full bg-white/15 tap" aria-label="rotate"><RotateCw size={18} className="text-white" /></button>
            </div>
          )}
          {tool === 'filter' && (
            <div className="flex gap-2 overflow-x-auto no-bar pb-2">
              {FILTERS.map((f) => (
                <button key={f.id} onClick={() => patch({ filter: f.id })} className={'px-3 py-1.5 rounded-full text-sm shrink-0 tap ' + (cur.filter === f.id ? 'bg-white text-black' : 'bg-white/15 text-white')}>{lang === 'ar' ? f.ar : f.en}</button>
              ))}
            </div>
          )}
          {(tool === 'draw' || tool === 'text') && (
            <div className="pb-2">
              {tool === 'text' && (
                <input value={word} onChange={(e) => setWord(e.target.value)} placeholder={lang === 'ar' ? 'اكتب ثم المس الصورة' : 'Type, then tap the photo'} className="w-full bg-white/10 text-white placeholder-white/50 rounded-full px-4 py-2 text-sm outline-none border border-white/20 mb-2" />
              )}
              <div className="flex gap-2 overflow-x-auto no-bar items-center">
                {COLORS.map((c) => (
                  <button key={c} onClick={() => setColor(c)} aria-label={c} className={'w-7 h-7 rounded-full shrink-0 ' + (color === c ? 'ring-2 ring-white ring-offset-2 ring-offset-black' : '')} style={{ background: c }} />
                ))}
                {tool === 'draw' && [0.006, 0.012, 0.024].map((s) => (
                  <button key={s} onClick={() => setSize(s)} className={'w-8 h-8 rounded-full shrink-0 flex items-center justify-center ' + (size === s ? 'bg-white/30' : 'bg-white/10')}><span className="rounded-full bg-white" style={{ width: s * 520 + 3, height: s * 520 + 3 }} /></button>
                ))}
              </div>
            </div>
          )}
          {tool === 'sticker' && (
            <div className="pb-2">
              <StickerTray
                onSend={(s) => {
                  if (s && s.text) { setWord(s.text); setPendingImg('') }
                  else if (s && s.mediaUrl) { setPendingImg(s.mediaUrl); setWord(''); loadStickerImg(s.mediaUrl).then(() => { if (canvasRef.current && cur) paint(canvasRef.current, cur) }) }
                }}
              />
              <p className="text-white/50 text-[10.5px] px-1 pt-1">{lang === 'ar' ? 'اختر ملصقًا ثم المس الصورة لوضعه' : 'Pick a sticker, then tap the photo to place it'}</p>
            </div>
          )}

          <div className="flex items-center gap-1 pb-2">
            {tools.map(({ id, Icon, label }) => (
              <button key={id} onClick={() => { setTool(id); if (id === 'sticker') { setWord(''); setPendingImg('') } if (id === 'text') setWord('') }} className={'flex-1 flex flex-col items-center gap-0.5 py-1.5 rounded-xl tap ' + (tool === id ? 'bg-white/20' : '')}>
                <Icon size={18} className="text-white" />
                <span className="text-white/80 text-[10px]">{label}</span>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2" style={{ paddingBottom: 'calc(var(--sab) + 0.75rem)' }}>
            <input
              value={cur.caption}
              onChange={(e) => patch({ caption: e.target.value.slice(0, 140) })}
              placeholder={t('addCaption')}
              className="flex-1 bg-white/10 text-white placeholder-white/50 rounded-full px-4 py-2.5 text-sm outline-none border border-white/20"
            />
            <button onClick={post} disabled={busy} className="w-11 h-11 rounded-full brand-bg flex items-center justify-center tap disabled:opacity-60 shrink-0" aria-label="post">
              {busy ? <Loader2 size={18} className="animate-spin text-white" /> : <Check size={20} className="text-white" />}
            </button>
          </div>
          {err && <p className="text-red-300 text-xs text-center pb-2">{err}</p>}
        </div>
      )}
    </div>
  )
}
