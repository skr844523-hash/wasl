import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'

// keep the browser theme-color in step with the app background
;(() => {
  const sync = () => {
    try {
      const style = getComputedStyle(document.documentElement)
      const raw = (style.getPropertyValue('--color-bg') || style.getPropertyValue('--color-primary')).trim()
      const rgb = raw.split(/\s+/).map(Number)
      if (rgb.length === 3 && rgb.every((n) => !isNaN(n))) {
        const hex = '#' + rgb.map((n) => n.toString(16).padStart(2, '0')).join('')
        const meta = document.querySelector('meta[name="theme-color"]')
        if (meta) meta.setAttribute('content', hex)
      }
    } catch { /* cosmetic */ }
  }
  requestAnimationFrame(sync)
})()

// keep #root inside the visible area when the on-screen keyboard opens
;(() => {
  const vv = window.visualViewport
  const root = document.getElementById('root')
  if (!vv || !root) return
  const doc = document.documentElement
  const sync = () => {
    const kbH = Math.max(0, Math.round(window.innerHeight - vv.height))
    doc.style.setProperty('--keyboard-height', kbH + 'px')
    doc.style.setProperty('--visual-height', vv.height + 'px')
    root.style.height = vv.offsetTop === 0 && vv.height >= window.innerHeight - 1 ? '' : vv.height + 'px'
  }
  vv.addEventListener('resize', sync)
  vv.addEventListener('scroll', sync)
  sync()
})()

class ErrorBoundary extends React.Component {
  state = { error: null }
  static getDerivedStateFromError(error) { return { error } }
  render() {
    if (!this.state.error) return this.props.children
    const ar = (document.documentElement.lang || '').startsWith('ar')
    return (
      <div style={{ padding: 24, fontFamily: 'system-ui', textAlign: 'center', color: '#e5e7eb', background: '#0b1220', height: '100%' }} dir={ar ? 'rtl' : 'ltr'}>
        <h3>{ar ? 'حدث خطأ ما' : 'Something went wrong'}</h3>
        <button onClick={() => location.reload()} style={{ padding: '10px 18px', borderRadius: 12, border: 0 }}>{ar ? 'إعادة التحميل' : 'Reload'}</button>
      </div>
    )
  }
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
)
