import { useEffect, useState } from 'react'
import { Download, Loader2 } from 'lucide-react'
import Sheet from './Sheet'
import { useI18n } from '../hooks/ui'
import { App as CapApp } from '@capacitor/app'
import { checkForUpdate, installUpdate } from '../sdk/updater'

export default function UpdatePrompt() {
  const { t } = useI18n()
  const [upd, setUpd] = useState(null)
  const [busy, setBusy] = useState(false)
  const [pct, setPct] = useState(0)
  const [msg, setMsg] = useState('')

  useEffect(() => {
    let alive = true
    let last = 0
    const run = async () => {
      if (Date.now() - last < 60000) return
      last = Date.now()
      let u = await checkForUpdate()
      if (!u) { await new Promise((r) => setTimeout(r, 4000)); u = await checkForUpdate() }
      if (alive && u) setUpd((cur) => cur || u)
    }
    const id = setTimeout(run, 2000)
    let sub
    try { CapApp.addListener('resume', run).then((h) => { sub = h }).catch(() => {}) } catch { /* ignore */ }
    return () => { alive = false; clearTimeout(id); try { sub && sub.remove() } catch { /* ignore */ } }
  }, [])

  if (!upd) return null

  const go = async () => {
    setBusy(true)
    setMsg('')
    try {
      const r = await installUpdate(upd.url, setPct)
      if (r.needsPermission) setMsg(t('updPerm'))
    } catch (e) {
      console.warn('[wasl] update failed', e)
      setMsg(t('updFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open onClose={() => !busy && setUpd(null)} title={t('updTitle')}>
      <p className="txt text-sm mb-1">{t('updBody')} <span dir="ltr" className="font-bold">{upd.version}</span></p>
      {busy && (
        <div className="h-2 rounded-full surface-2 overflow-hidden my-3">
          <div className="h-full brand-bg" style={{ width: pct + '%' }} />
        </div>
      )}
      {msg && <p className="text-sm dim my-2">{msg}</p>}
      <div className="flex gap-2 mt-3">
        <button onClick={go} disabled={busy} className="flex-1 brand-bg text-white font-bold rounded-2xl py-3 tap flex items-center justify-center gap-2">
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />} {t('updNow')}
        </button>
        {!busy && <button onClick={() => setUpd(null)} className="px-4 rounded-2xl border border-line txt tap">{t('updLater')}</button>}
      </div>
    </Sheet>
  )
}
