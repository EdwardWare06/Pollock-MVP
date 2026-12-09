/**
 * Failures › Intervals by location. For each named chain or belt on a
 * machine with 2 or more change dates: the time between changes.
 */
import { useCallback, useMemo, useState } from 'react'
import { useApi } from '../api'
import { useSide } from '../shell/SidePanel'
import useListKeys from '../shell/useListKeys'
import useFilters from '../useFilters'
import How from '../shell/How'
import { Wait, Th, sortRows, useMore } from '../shell/ui'
import { intervalItem } from '../panels'
import { num, cap } from '../fmt'

export default function IntervalsTab() {
  const q = useApi('intervals')
  return <Wait q={q}>{d => <Intervals d={d} />}</Wait>
}

const DEF = { kind: 'all', q: '' }

function Intervals({ d }) {
  const side = useSide()
  const [f, setF] = useFilters('int', DEF)
  const [sort, setSort] = useState({ key: 'changes', dir: -1 })
  const [n, more] = useMore(80)
  const rows = useMemo(() => {
    const qq = f.q.trim().toLowerCase()
    return sortRows(d.rows.filter(x => (f.kind === 'all' || x.kind === f.kind)
      && (!qq || `${x.name} ${x.asset} ${x.an} ${x.ar}`.toLowerCase().includes(qq))), sort)
  }, [d, f, sort])
  const open = useCallback(i => { const r = rows[i]; if (r) side.open(intervalItem(r.id)) }, [rows, side])
  const [cur, setCur] = useListKeys(Math.min(rows.length, n), open)

  return (
    <section className="lg-card">
      <div className="lg-card-h">
        <h2>Intervals by location</h2>
        <span className="lg-sub">{num(rows.length)} parts on machines</span>
        <span className="lg-r"><How text={`Change: ${d.rules.change}. Listed: ${d.rules.listed}. Dates are office dates, so a gap can be off by a few days.`} /></span>
      </div>
      <div className="pl-toolbar">
        <div className="lg-chips" role="group" aria-label="Part type">
          {[['all', 'Chain and belt'], ['chain', 'Chain'], ['belt', 'Belt']].map(([k, l]) => (
            <button key={k} className="lg-chip" aria-pressed={f.kind === k} onClick={() => setF({ kind: k })}>{l}</button>
          ))}
        </div>
        <input className="lg-search" type="search" value={f.q} onChange={e => setF({ q: e.target.value })}
          placeholder="Part name, machine or area" aria-label="Search intervals" />
      </div>
      <div className="lg-scroll">
        <table className="lg-list">
          <thead>
            <tr>
              <Th k="name" sort={sort} onSort={setSort}>Part and machine</Th>
              <Th k="changes" sort={sort} onSort={setSort} n>Changes</Th>
              <Th k="median_interval" sort={sort} onSort={setSort} n>Median interval</Th>
              <Th k="shortest" sort={sort} onSort={setSort} n>Shortest – longest</Th>
              <Th k="since" sort={sort} onSort={setSort} n>Since last</Th>
              <Th k="last" sort={sort} onSort={setSort}>Last change</Th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, n).map((r, i) => (
              <tr key={r.id} data-row={i} aria-selected={cur === i || side.top?.key === `int:${r.id}`} onClick={() => { setCur(i); open(i) }}>
                <td className="wrap">
                  <div className="lg-t1">{r.name}{!r.named && <span className="lg-flag">no name in text</span>}</div>
                  <div className="lg-t2"><span className="mono">{r.asset}</span> · {r.an} · {r.ar} · {cap(r.kind)}</div>
                </td>
                <td className="n">{num(r.changes)}</td>
                <td className="n"><b>{r.median_interval} d</b></td>
                <td className="n">{r.shortest}–{r.longest} d</td>
                <td className="n">{r.since} d</td>
                <td className="lg-t2">{r.last}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {more(rows.length)}
    </section>
  )
}
