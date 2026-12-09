/**
 * The side panel. Detail opens here, to the right of the list, so the list
 * stays in view.
 *
 *   const side = useSide()
 *   side.open(item)   from a page: start a new stack with this item
 *   side.push(item)   from inside the panel: put this item on top (back returns)
 *   side.back(), side.close()
 *
 * item = { key, title, crumb?, wide?, render: () => <jsx> }
 * `wide` items (charts) open at about 45% of the window, others at about 30%.
 * The user can drag the left edge; the width is kept for this browser.
 * Esc steps back one item, then closes.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import Icon from './Icons'

const SideContext = createContext(null)
export const useSide = () => useContext(SideContext)

const W_KEY = 'lg-side-w'

export function SideProvider({ children }) {
  const [stack, setStack] = useState([])
  const open = useCallback(item => setStack([item]), [])
  const push = useCallback(item => setStack(s => (s.length && s[s.length - 1].key === item.key ? s : [...s, item])), [])
  const back = useCallback(() => setStack(s => s.slice(0, -1)), [])
  const close = useCallback(() => setStack([]), [])
  const to = useCallback(i => setStack(s => s.slice(0, i + 1)), [])
  const value = useMemo(() => ({ stack, open, push, back, close, to, top: stack[stack.length - 1] || null }),
    [stack, open, push, back, close, to])
  return <SideContext.Provider value={value}>{children}{stack.length > 0 && <Panel />}</SideContext.Provider>
}

function readWidth(wide) {
  try {
    const v = Number(localStorage.getItem(`${W_KEY}-${wide ? 'w' : 'n'}`))
    if (v > 300) return `${v}px`
  } catch { /* private window */ }
  return wide ? '45vw' : '30vw'
}

function Panel() {
  const { stack, back, close, to, top } = useSide()
  const wide = Boolean(top.wide)
  const [width, setWidth] = useState(() => readWidth(wide))
  useEffect(() => setWidth(readWidth(wide)), [wide])
  const bodyRef = useRef(null)

  useEffect(() => { bodyRef.current?.scrollTo?.(0, 0) }, [top.key])

  // The page makes room for the panel (ledger.css .has-side), so the list
  // the user clicked in stays in view next to the detail.
  useEffect(() => {
    const app = document.querySelector('.lg-app')
    if (!app) return undefined
    app.classList.add('has-side')
    app.style.setProperty('--side-open-w', `max(380px, min(94vw, ${width}))`)
    return () => { app.classList.remove('has-side'); app.style.removeProperty('--side-open-w') }
  }, [width])

  useEffect(() => {
    const onKey = e => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      // A dialog open on top of the panel handles its own Escape.
      if (document.querySelector('.lg-pal, [role="dialog"][aria-modal="true"]')) return
      e.preventDefault()
      if (stack.length > 1) back()
      else close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [stack.length, back, close])

  const startDrag = e => {
    e.preventDefault()
    const move = ev => {
      const w = Math.min(window.innerWidth * 0.94, Math.max(380, window.innerWidth - ev.clientX))
      setWidth(`${Math.round(w)}px`)
    }
    const up = ev => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      const w = Math.round(window.innerWidth - ev.clientX)
      try { localStorage.setItem(`${W_KEY}-${wide ? 'w' : 'n'}`, String(Math.max(380, w))) } catch { /* */ }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  return (
    <aside className="lg-side" style={{ '--side-w': width }} aria-label={top.title}>
      <div className="lg-side-grip" onPointerDown={startDrag} title="Drag to resize" />
      <div className="lg-side-top">
        {stack.length > 1 && (
          <button className="lg-icon-btn" onClick={back} aria-label="Back" title="Back (Esc)"><Icon name="back" /></button>
        )}
        <nav className="lg-trail" aria-label="Panel path">
          {stack.map((it, i) => (i < stack.length - 1
            ? <span key={it.key} style={{ display: 'contents' }}><button onClick={() => to(i)}>{it.crumb || it.title}</button><span>›</span></span>
            : <span key={it.key} className="cur">{it.crumb || it.title}</span>))}
        </nav>
        <button className="lg-icon-btn" onClick={close} aria-label="Close" title="Close"><Icon name="close" /></button>
      </div>
      <div className="lg-side-body" ref={bodyRef}>
        {top.render()}
      </div>
    </aside>
  )
}
