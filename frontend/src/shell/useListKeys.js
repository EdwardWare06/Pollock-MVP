/**
 * Keyboard use in a list: Up / Down (or k / j) move the row cursor, Enter
 * opens the row. Keys are ignored while typing in a field or while a dialog
 * is open. Returns [cursor, setCursor].
 */
import { useEffect, useState } from 'react'

export default function useListKeys(count, onOpen, { enabled = true } = {}) {
  const [cur, setCur] = useState(-1)
  useEffect(() => { if (cur >= count) setCur(count - 1) }, [count, cur])
  useEffect(() => {
    if (!enabled) return undefined
    const onKey = e => {
      const t = e.target
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      if (document.querySelector('.lg-pal, [role="dialog"][aria-modal="true"]')) return
      if (e.key === 'ArrowDown' || e.key === 'j') { e.preventDefault(); setCur(c => Math.min(count - 1, c + 1)) }
      else if (e.key === 'ArrowUp' || e.key === 'k') { e.preventDefault(); setCur(c => Math.max(0, c - 1)) }
      else if (e.key === 'Enter' && cur >= 0) { e.preventDefault(); onOpen(cur) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [count, cur, onOpen, enabled])
  useEffect(() => {
    if (cur < 0) return
    document.querySelector(`[data-row="${cur}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [cur])
  return [cur, setCur]
}
