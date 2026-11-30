import { useEffect, useRef, useState } from 'react'
import jsQR from 'jsqr'
import { useNavigate } from 'react-router-dom'
import Sheet from './Sheet'
import { useI18n } from '../hooks/ui'

// pulls the user id out of a WASL profile link (…/#/u/<id>) or a bare id
export function parseProfileLink(text) {
  const m = /#\/u\/([A-Za-z0-9_-]{10,})/.exec(String(text || ''))
  return m ? m[1] : ''
}

export default function QrScan({ open, onClose }) {
  const { t } = useI18n()
  const nav = useNavigate()
  const video = useRef(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!open) return
    let stop = false
    let stream = null
    let raf = 0
    setErr('')
    ;(async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
        if (stop) { stream.getTracks().forEach((x) => x.stop()); return }
        const v = video.current
        v.srcObject = stream
        await v.play()
        const cv = document.createElement('canvas')
        const ctx = cv.getContext('2d', { willReadFrequently: true })
        const tick = () => {
          if (stop) return
          if (v.videoWidth) {
            cv.width = v.videoWidth; cv.height = v.videoHeight
            ctx.drawImage(v, 0, 0)
            const img = ctx.getImageData(0, 0, cv.width, cv.height)
            const hit = jsQR(img.data, img.width, img.height)
            const id = hit && parseProfileLink(hit.data)
            if (id) { stop = true; onClose(); nav('/u/' + id); return }
          }
          raf = requestAnimationFrame(tick)
        }
        tick()
      } catch (e) { setErr(t('scanDenied')) }
    })()
    return () => { stop = true; cancelAnimationFrame(raf); if (stream) stream.getTracks().forEach((x) => x.stop()) }
  }, [open])

  return (
    <Sheet open={open} onClose={onClose} title={t('scanQR')}>
      <div className="rounded-3xl overflow-hidden bg-black aspect-square">
        <video ref={video} playsInline muted className="w-full h-full object-cover" />
      </div>
      <p className="dim text-xs text-center mt-3">{err || t('scanHint2')}</p>
    </Sheet>
  )
}
