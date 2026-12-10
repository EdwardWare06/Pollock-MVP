/**
 * The left rail: name, search, the pages (keys 1-5), and at the foot the
 * light / dark / computer switch and where the data comes from.
 *
 * The rail folds to a strip of icons (the button at its top, or the [ key).
 * The choice is kept in this browser.
 */
import { useEffect, useState } from 'react'
import { PAGES } from '../nav'
import { fmtDate } from '../fmt'
import Icon from './Icons'

const MIN_KEY = 'lg-rail-min'

function applyMin(min) {
  document.documentElement.dataset.rail = min ? 'min' : 'full'
}

/** Folded or not, kept in localStorage; the [ key toggles it. */
export function useRailMin() {
  const [min, setMin] = useState(() => {
    try { return localStorage.getItem(MIN_KEY) === '1' } catch { return false }
  })
  useEffect(() => {
    applyMin(min)
    try { localStorage.setItem(MIN_KEY, min ? '1' : '0') } catch { /* private mode */ }
  }, [min])
  useEffect(() => {
    const onKey = e => {
      const t = e.target
      if (e.key !== '[' || e.ctrlKey || e.metaKey || e.altKey) return
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      e.preventDefault()
      setMin(m => !m)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return [min, setMin]
}

export default function Rail({ view, onPage, onSearch, themeMode, onTheme, meta }) {
  const main = PAGES.filter(p => p.key !== 'more')
  const more = PAGES.find(p => p.key === 'more')
  const [min, setMin] = useRailMin()
  return (
    <nav className="lg-rail" aria-label="Pages">
      <div className="lg-brand pl-brand">
        <span className="pl-mark" aria-hidden="true">P</span>
        <span className="lg-brand-t">Pollock<small>Plywood plant</small></span>
        <button className="lg-icon-btn lg-fold" onClick={() => setMin(m => !m)}
          title={min ? 'Show the side bar ( [ )' : 'Hide the side bar ( [ )'} aria-label={min ? 'Show the side bar' : 'Hide the side bar'}>
          <Icon name="rail" />
        </button>
      </div>
      <div className="lg-rail-label" style={{ paddingTop: 0 }}>Maintenance</div>

      <button className="lg-nav" onClick={onSearch} title="Search machines, work orders, PMs and pages">
        <Icon name="search" /> <span className="lg-nav-t">Search</span> <span className="lg-kbd">Ctrl K</span>
      </button>
      <hr />
      {main.map(p => (
        <button key={p.key} className="lg-nav" aria-current={view === p.key ? 'page' : undefined}
          onClick={() => onPage(p.key)} title={`${p.label} (key ${p.n})`}>
          <Icon name={p.icon} /> <span className="lg-nav-t">{p.label}</span> <span className="lg-kbd">{p.n}</span>
        </button>
      ))}
      <hr />
      <button className="lg-nav" aria-current={view === 'more' ? 'page' : undefined}
        onClick={() => onPage('more')} title={`More (key ${more.n})`}>
        <Icon name={more.icon} /> <span className="lg-nav-t">More</span> <span className="lg-kbd">{more.n}</span>
      </button>

      <div className="lg-grow" />
      <div className="pl-foot">
        <div className="lg-rail-label">Look</div>
        <div className="lg-seg" role="group" aria-label="Light or dark">
          {[['auto', 'Computer'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => (
            <button key={k} aria-pressed={themeMode === k} onClick={() => onTheme(k)}>{l}</button>
          ))}
        </div>
        {meta && (
          <p className="pl-src" title={meta.notes?.join(' ')}>
            Local copy. Data from the Pollock export of {fmtDate(meta.as_of)}.
          </p>
        )}
      </div>
    </nav>
  )
}
