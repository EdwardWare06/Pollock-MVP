/**
 * The left rail: name, search, the pages (keys 1-5), and at the foot the
 * light / dark / computer switch and where the data comes from.
 */
import { PAGES } from '../nav'
import { fmtDate } from '../fmt'
import Icon from './Icons'

export default function Rail({ view, onPage, onSearch, themeMode, onTheme, meta }) {
  const main = PAGES.filter(p => p.key !== 'more')
  const more = PAGES.find(p => p.key === 'more')
  return (
    <nav className="lg-rail" aria-label="Pages">
      <div className="lg-brand pl-brand">
        <span className="pl-mark" aria-hidden="true">P</span>
        <span className="lg-brand-t">Pollock<small>Plywood plant</small></span>
      </div>
      <div className="lg-rail-label" style={{ paddingTop: 0 }}>Maintenance</div>

      <button className="lg-nav" onClick={onSearch} title="Search machines, work orders, PMs and pages">
        <Icon name="search" /> Search <span className="lg-kbd">Ctrl K</span>
      </button>
      <hr />
      {main.map(p => (
        <button key={p.key} className="lg-nav" aria-current={view === p.key ? 'page' : undefined}
          onClick={() => onPage(p.key)} title={`${p.label} (key ${p.n})`}>
          <Icon name={p.icon} /> {p.label} <span className="lg-kbd">{p.n}</span>
        </button>
      ))}
      <hr />
      <button className="lg-nav" aria-current={view === 'more' ? 'page' : undefined}
        onClick={() => onPage('more')} title={`More (key ${more.n})`}>
        <Icon name={more.icon} /> More <span className="lg-kbd">{more.n}</span>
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
