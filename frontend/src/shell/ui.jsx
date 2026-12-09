/** Shared page parts: load state, sortable header, show-more. */
import { useState } from 'react'

export function Wait({ q, children }) {
  if (q.error) {
    return (
      <div className="lg-empty" role="alert">
        Could not load this page. {q.error} <button className="lg-link" onClick={q.retry}>Try again</button>
      </div>
    )
  }
  if (!q.data) return <p className="pl-muted" role="status">Loading…</p>
  return children(q.data)
}

/** Header cell that sorts its column. sort = { key, dir }. */
export function Th({ k, sort, onSort, children, n, title }) {
  const on = sort.key === k
  return (
    <th className={`sort${n ? ' n' : ''}`} aria-sort={on ? (sort.dir > 0 ? 'ascending' : 'descending') : undefined}
      onClick={() => onSort(on ? { key: k, dir: -sort.dir } : { key: k, dir: n ? -1 : 1 })} title={title}>
      {children}{on ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''}
    </th>
  )
}

export function sortRows(rows, { key, dir }, get = (r, k) => r[k]) {
  return [...rows].sort((a, b) => {
    const x = get(a, key); const y = get(b, key)
    if (x == null && y == null) return 0
    if (x == null) return 1
    if (y == null) return -1
    return (x < y ? -1 : x > y ? 1 : 0) * dir
  })
}

/** Long lists show the first `step` rows; a button shows more. */
export function useMore(step = 60) {
  const [n, setN] = useState(step)
  const more = (total) => total > n && (
    <p className="lg-more"><button className="lg-btn" onClick={() => setN(x => x + step * 3)}>Show more ({total - n} left)</button></p>
  )
  return [n, more, () => setN(step)]
}
