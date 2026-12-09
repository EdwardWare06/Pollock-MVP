/**
 * Ctrl K search. One box for pages and tabs, and for machines, work orders,
 * PMs and parts from the data (/api/search).
 * Up / Down move, Enter opens, Esc closes.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { PAGES } from '../nav'

const MIN = 2
const KIND = { machine: 'Machine', wo: 'WO', pm: 'PM', part: 'Part' }
const HEAD = { machine: 'Machines', wo: 'Work orders', pm: 'PM schedules', part: 'Parts' }

const pageItems = PAGES.flatMap(p => [
  { kind: 'Page', text: p.label, go: { view: p.key, sect: '' } },
  ...(p.sects && p.sects.length > 1 ? p.sects.map(s => ({ kind: 'Page', text: `${p.label} › ${s.label}`, go: { view: p.key, sect: s.key } })) : []),
])
// Names from the old dashboard, so a known name still finds its place.
const OLD = [
  ['Overview', 'week', ''], ['PM Scorecard', 'pms', ''], ['Cluster Watch', 'failures', 'repeat'],
  ['Chain Belt', 'failures', 'life'], ['Bearing', 'failures', 'life'], ['Root Cause Map', 'failures', 'causes'],
  ['Stale Work Orders', 'backlog', ''], ['Execution Health', 'backlog', ''], ['Anomaly Detection', 'failures', 'repeat'],
].map(([t, v, s]) => ({ kind: 'Was', text: t, meta: 'old name', go: { view: v, sect: s } }))

const match = (q, t) => t.toLowerCase().includes(q.toLowerCase())

export default function Palette({ onClose, onGo, onAsset, onWo, onPm, onPart }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState(null)
  const [sel, setSel] = useState(0)
  const input = useRef(null)
  const list = useRef(null)
  const seq = useRef(0)
  const query = q.trim()

  useEffect(() => { input.current?.focus() }, [])

  useEffect(() => {
    if (query.length < MIN) { setHits(null); return undefined }
    const id = ++seq.current
    const t = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(query)}`).then(r => r.json())
        .then(r => { if (seq.current === id) setHits(r.results || []) })
        .catch(() => { if (seq.current === id) setHits('failed') })
    }, 200)
    return () => clearTimeout(t)
  }, [query])

  const items = useMemo(() => {
    const out = []
    const pg = query ? pageItems.filter(i => match(query, i.text)) : pageItems.filter(i => !i.text.includes('›'))
    const od = query ? OLD.filter(i => match(query, i.text)) : []
    if (pg.length) out.push({ head: 'Pages' }, ...pg.slice(0, 8))
    if (od.length) out.push({ head: 'Old page names' }, ...od)
    if (Array.isArray(hits)) {
      for (const type of ['machine', 'wo', 'pm', 'part']) {
        const xs = hits.filter(h => h.type === type)
        if (xs.length) out.push({ head: HEAD[type] }, ...xs.map(h => ({ kind: KIND[type], text: h.label, meta: (h.sub || '').replace(/^1 orders$/, '1 order'), hit: h })))
      }
    }
    return out
  }, [query, hits])

  const pickable = items.filter(i => !i.head)
  const cur = pickable[Math.min(sel, pickable.length - 1)]

  useEffect(() => { setSel(0) }, [query, hits])
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [sel])

  const pick = it => {
    if (!it) return
    onClose()
    if (it.go) onGo(it.go)
    else if (it.hit.type === 'machine') onAsset(it.hit.id)
    else if (it.hit.type === 'wo') onWo(it.hit.id)
    else if (it.hit.type === 'pm') onPm(it.hit)
    else if (it.hit.type === 'part') onPart(it.hit)
  }

  const onKey = e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(s + 1, pickable.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(s - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); pick(cur) }
  }

  return (
    <>
      <div className="lg-scrim" onClick={onClose} />
      <div className="lg-pal" role="dialog" aria-modal="true" aria-label="Search">
        <input ref={input} value={q} onChange={e => setQ(e.target.value)} onKeyDown={onKey}
          placeholder="Search machines, work orders, PMs, parts, pages…" aria-label="Search" autoComplete="off" />
        <ul ref={list} role="listbox">
          {items.map((it, i) => (it.head
            ? <li key={`h${i}`} className="lg-pal-h" role="presentation">{it.head}</li>
            : (
              <li key={`${it.kind}${it.text}${i}`} role="option" aria-selected={it === cur}
                onMouseEnter={() => setSel(pickable.indexOf(it))} onClick={() => pick(it)}>
                <span className="k">{it.kind}</span>
                <span className="t">{it.text}</span>
                {it.meta && <span className="m">{it.meta}</span>}
              </li>
            )))}
          {query.length >= MIN && Array.isArray(hits) && !pickable.length && (
            <li className="lg-pal-h" role="presentation">Nothing matches “{query}”.</li>
          )}
          {hits === 'failed' && <li className="lg-pal-h" role="presentation">The search did not answer. Try again.</li>}
        </ul>
        <div className="foot"><span>↑ ↓ move</span><span>Enter open</span><span>Esc close</span></div>
      </div>
    </>
  )
}
