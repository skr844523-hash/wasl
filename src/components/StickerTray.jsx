import { useRef, useState } from 'react'
import { Plus, Link2, Image as ImageIcon, Music, Loader2, Trash2, Volume2, X } from 'lucide-react'
import { useI18n } from '../hooks/ui'
import { BUILTIN, loadLib, removeFromLib, addFromFiles, importFromUrl, telegramPackName, importTelegramPack, useStickerSrc, useVideoPoster } from '../hooks/stickers'

function StickerMedia({ s }) {
  const src = useStickerSrc(s.url)
  const poster = useVideoPoster(s.video && src && src !== 'ERR' ? src : '')
  if (src === 'ERR') return <div className="w-full h-full surface-2 rounded-xl flex items-center justify-center dim text-lg">🚫</div>
  if (!src) return <div className="w-full h-full surface-2 rounded-xl animate-pulse" />
  if (!s.video) return <img src={src} alt="" draggable={false} className="w-full h-full object-contain pointer-events-none" />
  if (poster && poster !== 'ERR') return <img src={poster} alt="" draggable={false} className="w-full h-full object-contain pointer-events-none" />
  if (poster === 'ERR') return <video src={src} muted playsInline preload="auto" disablePictureInPicture className="w-full h-full object-contain pointer-events-none" />
  return <div className="w-full h-full surface-2 rounded-xl animate-pulse" />
}

export default function StickerTray({ onSend }) {
  const { lang } = useI18n()
  const ar = lang === 'ar'
  const [lib, setLib] = useState(loadLib)
  const [add, setAdd] = useState(false)
  const [edit, setEdit] = useState(false)
  const [img, setImg] = useState(null)
  const [snd, setSnd] = useState(null)
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const imgRef = useRef(null)
  const sndRef = useRef(null)

  const saveFiles = async () => {
    if (!img) return
    setBusy(true); setNote('')
    try { setLib(await addFromFiles(img, snd)); setImg(null); setSnd(null); setAdd(false) } catch { setNote(ar ? 'تعذر الحفظ. جرّب ملف تاني.' : 'Could not save. Try another file.') } finally { setBusy(false) }
  }
  const saveLink = async () => {
    const u = link.trim()
    const tgName = telegramPackName(u)
    if (tgName) {
      setBusy(true); setNote('')
      try {
        const r = await importTelegramPack(tgName, (a, b) => setNote((ar ? 'تم ' : 'Added ') + a + ' / ' + b))
        setLib(loadLib())
        if (r.added) setLink('')
        const parts = [ar ? `تم استيراد ${r.added} من ${r.total}` : `Imported ${r.added} of ${r.total}`]
        if (r.animated) parts.push(ar ? `اتخطى ${r.animated} متحرك (مش مدعوم)` : `${r.animated} animated skipped (unsupported)`)
        if (r.failed) parts.push(ar ? `فشل ${r.failed}` : `${r.failed} failed`)
        setNote(parts.join(' · '))
      } catch (e) {
        console.error('tgimport', String(e && e.message))
        const m = String(e && e.message)
        setNote(
          m === 'NOT_CONFIGURED' ? (ar ? 'استيراد تيليجرام لسه مش متفعّل.' : 'Telegram import is not set up yet.')
            : m === 'TIMEOUT' || m === 'NETWORK' ? (ar ? 'الشبكة بطيئة أو مش مستقرة. جرّب تاني.' : 'Slow or unstable connection. Try again.')
            : m === 'BUSY' ? (ar ? 'طلبات كتير دلوقتي. استنى دقيقة وجرّب تاني.' : 'Too many requests. Wait a minute and try again.')
            : (ar ? 'تعذر قراءة الحزمة. اتأكد من اللينك.' : 'Could not read that pack. Check the link.'),
        )
      } finally { setBusy(false) }
      return
    }
    if (!/^https:\/\//i.test(u)) { setNote(ar ? 'اللينك لازم يبدأ بـ https://' : 'The link must start with https://'); return }
    setBusy(true); setNote('')
    try {
      const n = await importFromUrl(u, (a, b) => setNote((ar ? 'تم ' : 'Added ') + a + ' / ' + b))
      setLib(loadLib())
      if (n) { setLink(''); setAdd(false); setNote('') } else setNote(ar ? 'ملقيتش صور أو أصوات سليمة في اللينك ده.' : 'No valid pictures or sounds found at that link.')
    } catch { setNote(ar ? 'اللينك ده مش مقبول (لازم صورة أو صوت أو قائمة لينكات).' : 'That link is not accepted (it must be a picture, a sound or a list of links).') } finally { setBusy(false) }
  }

  return (
    <div className="surface-2 border border-line rounded-2xl p-2 mb-2 mx-1 max-w-3xl">
      {!add ? (
        <div className="max-h-52 overflow-y-auto">
          <div className="grid grid-cols-6 gap-1 mb-2">
            {BUILTIN.map((e) => (
              <button key={e} onClick={() => onSend({ text: e })} className="text-3xl py-1 rounded-xl tap" aria-label={e}>{e}</button>
            ))}
          </div>
          <div className="flex items-center justify-between px-1 mb-1">
            <span className="dim text-xs">{ar ? 'ملصقاتي' : 'My stickers'} ({lib.length})</span>
            <span className="flex gap-3">
              {lib.length > 0 && <button onClick={() => setEdit((v) => !v)} className="text-xs brand-txt tap">{edit ? (ar ? 'تم' : 'Done') : (ar ? 'تعديل' : 'Edit')}</button>}
              <button onClick={() => { setAdd(true); setNote('') }} className="text-xs brand-txt tap flex items-center gap-1"><Plus size={13} /> {ar ? 'إضافة' : 'Add'}</button>
            </span>
          </div>
          {!lib.length && <p className="dim text-xs text-center py-3">{ar ? 'ضيف ملصقات من صورك أو من لينك.' : 'Add stickers from your photos or a link.'}</p>}
          <div className="grid grid-cols-4 gap-2">
            {lib.map((s) => (
              <div key={s.id} className="relative">
                <button onClick={() => (edit ? null : onSend({ mediaUrl: s.url, mediaName: s.sound || '', video: !!s.video }))} className="w-full aspect-square rounded-xl overflow-hidden tap">
                  <StickerMedia s={s} />
                </button>
                {s.sound && <Volume2 size={13} className="absolute bottom-1 end-1 text-white drop-shadow" />}
                {edit && <button onClick={() => setLib(removeFromLib(s.id))} className="absolute -top-1 -end-1 bg-red-500 rounded-full p-1" aria-label="delete"><Trash2 size={11} className="text-white" /></button>}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="txt text-sm font-bold">{ar ? 'إضافة ملصق' : 'Add a sticker'}</span>
            <button onClick={() => setAdd(false)} aria-label="close"><X size={16} className="dim" /></button>
          </div>
          <input ref={imgRef} type="file" accept="image/*" className="hidden" onChange={(e) => { setImg(e.target.files[0] || null); e.target.value = '' }} />
          <input ref={sndRef} type="file" accept="audio/*" className="hidden" onChange={(e) => { setSnd(e.target.files[0] || null); e.target.value = '' }} />
          <div className="flex gap-2">
            <button onClick={() => imgRef.current.click()} className="flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-line txt text-xs py-2.5 tap"><ImageIcon size={14} /> {img ? img.name.slice(0, 14) : (ar ? 'صورة' : 'Picture')}</button>
            <button onClick={() => sndRef.current.click()} className="flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-line txt text-xs py-2.5 tap"><Music size={14} /> {snd ? snd.name.slice(0, 14) : (ar ? 'صوت (اختياري)' : 'Sound (optional)')}</button>
          </div>
          <button onClick={saveFiles} disabled={!img || busy} className="w-full brand-bg text-white text-sm font-bold rounded-xl py-2.5 tap disabled:opacity-40">{busy ? <Loader2 size={15} className="animate-spin inline" /> : (ar ? 'حفظ الملصق' : 'Save sticker')}</button>
          <div className="flex items-center gap-2 pt-1">
            <Link2 size={15} className="dim shrink-0" />
            <input value={link} onChange={(e) => setLink(e.target.value)} dir="ltr" placeholder={ar ? 'لينك صورة أو صوت أو قائمة ملصقات' : 'Link to a picture, sound or sticker list'} className="flex-1 min-w-0 bg-transparent border border-line rounded-xl px-3 py-2 txt text-xs outline-none" />
            <button onClick={saveLink} disabled={busy || !link.trim()} className="brand-bg text-white text-xs font-bold rounded-xl px-3 py-2 tap disabled:opacity-40">{ar ? 'استيراد' : 'Import'}</button>
          </div>
          {note && <p className="dim text-[11px] text-center">{note}</p>}
          <p className="dim text-[10.5px] leading-relaxed">{ar ? 'الاستيراد آمن: بيتحمّل صور وأصوات حقيقية بس، الصور بتتعاد رسمها، ومبيتفتحش أي كود من اللينك.' : 'Import is safe: only real pictures and sounds are taken, pictures are redrawn, and nothing from the link is ever run.'}</p>
        </div>
      )}
    </div>
  )
}
