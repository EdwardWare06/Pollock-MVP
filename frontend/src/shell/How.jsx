/** "How it is counted": a small link that shows the method text under it. */
import { useEffect, useRef, useState } from 'react'

export default function How({ text, label = 'How it is counted' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  // Closes on a click outside or on Esc.
  useEffect(() => {
    if (!open) return undefined
    const onDown = e => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false) } }
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey, true)
    return () => { document.removeEventListener('pointerdown', onDown); window.removeEventListener('keydown', onKey, true) }
  }, [open])
  return (
    <span className="lg-how-wrap" ref={ref}>
      <button type="button" className="lg-how" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        {open ? 'Hide' : label}
      </button>
      {open && <div className="lg-how-text lg-how-float" role="note">{text}</div>}
    </span>
  )
}
