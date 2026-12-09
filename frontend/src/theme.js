/**
 * Light or dark. The default follows the computer; a user can pick light or
 * dark in the user block at the foot of the rail. Saved in this browser only.
 */
import { useCallback, useEffect, useState } from 'react'

const KEY = 'lg-theme'
const media = () => window.matchMedia?.('(prefers-color-scheme: dark)')

function read() {
  try { return localStorage.getItem(KEY) || 'auto' } catch { return 'auto' }
}

function apply(mode) {
  const dark = mode === 'dark' || (mode === 'auto' && media()?.matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}

// Paint the right mode before React renders, so the page does not flash.
apply(read())

export function useTheme() {
  const [mode, setModeState] = useState(read)
  useEffect(() => {
    apply(mode)
    if (mode !== 'auto') return undefined
    const m = media()
    const on = () => apply('auto')
    m?.addEventListener?.('change', on)
    return () => m?.removeEventListener?.('change', on)
  }, [mode])
  const setMode = useCallback(next => {
    try { localStorage.setItem(KEY, next) } catch { /* private window */ }
    setModeState(next)
  }, [])
  return [mode, setMode]
}
