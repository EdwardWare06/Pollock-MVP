/**
 * Failures › Chain/Belt patterns. Chain or belt work on one machine that
 * comes back fast (a short time to failure) or in bursts. A click opens the
 * life curves of the named parts on that machine in the side panel.
 */
import { useCallback, useMemo, useState } from 'react'
import { useApi } from '../api'
import { useSide } from '../shell/SidePanel'
import useListKeys from '../shell/useListKeys'
import useFilters from '../useFilters'
import How from '../shell/How'
import { Wait, Th, sortRows, useMore } from '../shell/ui'
import { patternItem } from '../panels'
import { num, cap } from '../fmt'

export default function PatternsTab() {
  const q = useApi('patterns')
  return <Wait q={q}>{d => <Patterns d={d} />}</Wait>
}

const DEF = { kind: 'all', flag: 'all', q: '' }

function Patterns({ d }) {
  const side = useSide()
  const [f, setF] = useFilters('pat', DEF)
  const [sort, setSort] = useState({ key: 'orders12', dir: -1 })
  const [n, more] = useMore(80)
  const rows = useMemo(() => {
    const qq = f.q.trim().toLowerCase()
    const r = d.rows.filter(x => (f.kind === 'all' || x.kind === f.kind)
      && (f.flag === 'all' || x.flags.includes(f.flag))
      && (!qq || `${x.asset} ${x.an} ${x.ar}`.toLowerCase().includes(qq)))
    return sortRows(r, sort)
  }, [d, f, sort])
  const open = useCallback(i => { const r = rows[i]; if (r) side.open(patternItem(r.key)) }, [rows, side])
  const [cur, setCur] = useListKeys(Math.min(rows.length, n), open)
  const s = d.summary
  const t = d.thresholds

  return (
    <section className="lg-card">
      <div className="lg-card-h">
        <h2>Chain/Belt patterns</h2>
        <span className="lg-sub">{num(s.flagged)} of {num(s.groups)} machines flagged · {num(s.recurring)} short time to failure · {num(s.burst)} bursts</span>
        <span className="lg-r"><How text={`Work: ${t.work}, ${t.window}. Short time to failure: ${t.recurring_short_interval}. Burst: ${t.burst}. Time to failure here is the median days between dates with chain or belt work on the machine. It is read from text, so one date can hold more than one part.`} /></span>
      </div>
      <div className="pl-toolbar">
        <div className="lg-chips" role="group" aria-label="Part type">
          {[['all', 'Chain and belt'], ['chain', 'Chain'], ['belt', 'Belt']].map(([k, l]) => (
            <button key={k} className="lg-chip" aria-pressed={f.kind === k} onClick={() => setF({ kind: k })}>{l}</button>
          ))}
        </div>
        <div className="lg-chips" role="group" aria-label="Pattern">
          {[['all', 'Any pattern'], ['recurring_short_interval', 'Short time to failure'], ['burst', 'Burst']].map(([k, l]) => (
            <button key={k} className="lg-chip" aria-pressed={f.flag === k} onClick={() => setF({ flag: k })}>{l}</button>
          ))}
        </div>
        <input className="lg-search" type="search" value={f.q} onChange={e => setF({ q: e.target.value })}
          placeholder="Machine or area" aria-label="Search patterns" />
      </div>
      <div className="lg-scroll">
        <table className="lg-list">
          <thead>
            <tr>
              <Th k="an" sort={sort} onSort={setSort}>Machine</Th>
              <Th k="median_gap12" sort={sort} onSort={setSort} n title="Median days between dates with chain or belt work, last 12 months">Time to failure</Th>
              <Th k="dates12" sort={sort} onSort={setSort} n>Dates, 12 mo</Th>
              <Th k="max_in_30d" sort={sort} onSort={setSort} n title="Most dates inside any 30 days">Most in 30 d</Th>
              <Th k="orders12" sort={sort} onSort={setSort} n>Orders, 12 mo</Th>
              <Th k="last" sort={sort} onSort={setSort}>Last</Th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, n).map((r, i) => (
              <tr key={r.key} data-row={i} aria-selected={cur === i || side.top?.key === `pat:${r.key}`} onClick={() => { setCur(i); open(i) }}>
                <td className="wrap">
                  <div className="lg-t1">{r.an} {r.kind}s</div>
                  <div className="lg-t2">
                    <span className="mono">{r.asset}</span> · {r.ar}
                    {r.flags.includes('recurring_short_interval') && <span className="lg-flag">short time to failure</span>}
                    {r.flags.includes('burst') && <span className="lg-flag">burst</span>}
                  </div>
                </td>
                <td className="n"><b>{r.median_gap12 != null ? `${r.median_gap12} d` : '—'}</b></td>
                <td className="n">{num(r.dates12)}</td>
                <td className="n">{num(r.max_in_30d)}</td>
                <td className="n">{num(r.orders12)}</td>
                <td className="lg-t2">{r.last}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {more(rows.length)}
      <p className="pl-note">{cap(d.thresholds.window)}. Click a row to see the life curve of each named part on that machine.</p>
    </section>
  )
}
