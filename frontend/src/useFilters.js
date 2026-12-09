import { useCallback, useState } from 'react'
import { readFilters, writeFilters } from './nav'

/** [values, set(patch)] for one page's filters, kept in the URL. */
export default function useFilters(prefix, defaults) {
  const [v, setV] = useState(() => readFilters(prefix, defaults))
  const set = useCallback(patch => setV(prev => {
    const next = { ...prev, ...patch }
    writeFilters(prefix, defaults, next)
    return next
  }), [prefix]) // eslint-disable-line react-hooks/exhaustive-deps
  return [v, set]
}
