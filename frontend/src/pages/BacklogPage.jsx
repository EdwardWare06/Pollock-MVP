/**
 * Backlog (Stale Work Orders). Open repair orders: how old they are, which
 * are still being worked (a change in the last 90 days) and which went quiet,
 * and how the open count moved over two years.
 */
import { useCallback, useMemo, useState } from 'react'
import { useApi } from '../api'
import { useSide } from '../shell/SidePanel'
import useListKeys from '../shell/useListKeys'
import useFilters from '../useFilters'
import How from '../shell/How'
import { Wait, Th, sortRows, useMore } from '../shell/ui'
import { StackBars, LineChart } from '../charts/charts'
import { woItem } from '../panels'
import { num, money, days, fmtDate } from '../fmt'

export default function BacklogPage() {
  const q = useApi('backlog')
  return <Wait q={q}>{d => <Backlog d={d} />}</Wait>
}

const DEF = { live: 'all', band: '', q: '', parts: false }
const SERIES = [
  { key: 'live', label: 'Being worked (changed in 90 days)', color: 'var(--s1)' },
  { key: 'quiet', label: 'Quiet (no change in 90 days)', color: 'var(--s4)' },
]

function Backlog({ d }) {
  const side = useSide()
  const [f, setF] = useFilters('bl', DEF)
  const [sort, setSort] = useState({ key: 'age', dir: -1 })
  const [n, more] = useMore(80)
  const s = d.summary

  const rows = useMemo(() => {
    const qq = f.q.trim().toLowerCase()
    const r = d.rows.filter(x => (f.live === 'all' || (f.live === 'live') === x.live)
      && (f.band === '' || String(x.band) === f.band)
      && (!f.parts || x.st === 'Awaiting Parts')
      && (!qq || `${x.t} ${x.wo} ${x.a} ${x.an} ${x.ar} ${x.st}`.toLowerCase().includes(qq)))
    return sortRows(r, sort)
  }, [d, f, sort])
  const open = useCallback(i => { const r = rows[i]; if (r) side.open(woItem(r.wo)) }, [rows, side])
  const [cur, setCur] = useListKeys(Math.min(rows.length, n), open)

  return (
    <>
      <div className="lg-tiles five">
        <div className="lg-tile"><b>{num(s.open)}</b><span>open repair orders</span></div>
        <div className="lg-tile"><b>{num(s.live)}</b><span>being worked</span><small>a change in the last {d.live_days} days</small></div>
        <div className="lg-tile"><b>{num(s.quiet)}</b><span>quiet</span><small>no change in {d.live_days} days</small></div>
        <div className="lg-tile"><b>{num(s.over_year)}</b><span>older than a year</span><small>oldest {days(s.oldest)}</small></div>
        <div className="lg-tile"><b>{num(s.awaiting_parts)}</b><span>awaiting parts</span><small>{money(s.parts)} in part requests (estimates)</small></div>
      </div>

      <div className="lg-grid2">
        <section className="lg-card">
          <div className="lg-card-h"><h3>Open orders by age</h3><span className="lg-sub">click a band to filter the list</span></div>
          <div onClick={e => {
            const t = e.target.closest('g[transform]')
            if (!t) return
            const i = [...t.parentNode.children].filter(x => x.tagName === 'g').indexOf(t)
            if (i >= 0) setF({ band: f.band === String(i) ? '' : String(i) })
          }} style={{ cursor: 'pointer' }}>
            <StackBars label="Open repair orders by age" series={SERIES}
              rows={d.bands.map(b => ({ label: b.label, values: { live: b.live, quiet: b.quiet } }))} />
          </div>
        </section>
        <section className="lg-card">
          <div className="lg-card-h">
            <h3>Open repair orders, each week</h3>
            <span className="lg-sub">last 2 years</span>
            <span className="lg-r"><How text={`${d.trend_rule}.`} /></span>
          </div>
          <LineChart x={d.trend.map(t => t.week_end)} label="Open repair orders each week"
            series={[{ key: 'open', label: 'Open', color: 'var(--s1)', values: d.trend.map(t => t.open) }]}
            fmtX={(v, long) => (long ? `Week ending ${fmtDate(v)}` : fmtDate(v).replace(/ \d+,/, ''))} fmtY={num} height={210} />
        </section>
      </div>

      <section className="lg-card">
        <div className="lg-card-h">
          <h2>Open repair orders</h2>
          <span className="lg-sub">{num(rows.length)} shown</span>
          <span className="lg-r"><How text={`Open = not closed and not canceled. Being worked = the order changed in the last ${d.live_days} days. Quiet orders may be done and not closed: check before you close one. PM orders are not in this list: ${num(d.open_pms.total)} PM orders are open (${num(d.open_pms.rolling)} rolling stock, median age ${d.open_pms.median_age} d).`} /></span>
        </div>
        <div className="pl-toolbar">
          <div className="lg-chips" role="group" aria-label="Being worked">
            {[['all', 'All'], ['live', `Being worked ${s.live}`], ['quiet', `Quiet ${s.quiet}`]].map(([k, l]) => (
              <button key={k} className="lg-chip" aria-pressed={f.live === k} onClick={() => setF({ live: k })}>{l}</button>
            ))}
          </div>
          <div className="lg-chips">
            <button className="lg-chip" aria-pressed={f.parts} onClick={() => setF({ parts: !f.parts })}>Awaiting parts</button>
            {f.band !== '' && <button className="lg-chip" aria-pressed onClick={() => setF({ band: '' })}>{d.bands[+f.band]?.label} ×</button>}
          </div>
          <input className="lg-search" type="search" value={f.q} onChange={e => setF({ q: e.target.value })}
            placeholder="Text, WO number, machine or status" aria-label="Search open orders" />
        </div>
        <div className="lg-scroll">
          <table className="lg-list">
            <thead>
              <tr>
                <Th k="t" sort={sort} onSort={setSort}>Work order</Th>
                <Th k="age" sort={sort} onSort={setSort} n>Age</Th>
                <Th k="quiet" sort={sort} onSort={setSort} n title="Days since the order last changed">Last change</Th>
                <Th k="st" sort={sort} onSort={setSort}>Status</Th>
                <Th k="parts" sort={sort} onSort={setSort} n>Parts requested</Th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, n).map((r, i) => (
                <tr key={r.wo} data-row={i} aria-selected={cur === i || side.top?.key === `wo:${r.wo}`} onClick={() => { setCur(i); open(i) }}>
                  <td className="wrap">
                    <div className="lg-t1">{r.t}{r.safety && <span className="lg-flag">safety</span>}</div>
                    <div className="lg-t2"><span className="mono">WO {r.wo}</span> · <span className="mono">{r.a}</span> {r.an} · {r.ar}</div>
                  </td>
                  <td className="n">{days(r.age)}</td>
                  <td className="n">{r.quiet} d ago<div className="lg-t2">{r.live ? 'being worked' : 'quiet'}</div></td>
                  <td className="lg-t2">{r.st}</td>
                  <td className="n">{r.parts ? money(r.parts) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {more(rows.length)}
      </section>
    </>
  )
}
