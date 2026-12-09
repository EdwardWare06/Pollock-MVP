/**
 * Reads the Pollock API. The data is a file, so an answer does not change
 * while the page is open: each path is fetched once and kept.
 */
import { useEffect, useState } from 'react'

const cache = new Map()

export function api(path) {
  if (!cache.has(path)) {
    const p = fetch(`/api/${path}`).then(async r => {
      const body = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(body.error || `The server answered ${r.status}.`)
      return body
    })
    p.catch(() => cache.delete(path))
    cache.set(path, p)
  }
  return cache.get(path)
}

/** { data, error, loading, retry } for one API path (null path = wait). */
export function useApi(path) {
  const [state, setState] = useState({ data: null, error: null, loading: Boolean(path) })
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!path) return undefined
    let live = true
    setState(s => ({ ...s, loading: true, error: null }))
    api(path).then(
      data => { if (live) setState({ data, error: null, loading: false }) },
      err => { if (live) setState({ data: null, error: err.message, loading: false }) },
    )
    return () => { live = false }
  }, [path, n])
  return { ...state, retry: () => setN(x => x + 1) }
}
