/**
 * Failures › Component life. Chains and belts, and bearings, named in repair
 * order text. Each row is one part name on one machine. The row says the
 * days left against the part's usual life; a click opens the life curve and
 * the history in the side panel.
 */
import { useCallback, useMemo, useState } from 'react'
import { useApi } from '../api'
import { useSide } from '../shell/SidePanel'
import useListKeys from '../shell/useListKeys'
import useFilters from '../useFilters'
import How from '../shell/How'
import { Th, sortRows, useMore } from '../shell/ui'
import { partItem, State, dueText } from '../panels'
import { num, cap } from '../fmt'

const DEF = { kind: 'chainbelt', state: 'curve', q: '' }
const RANK = { act: 0, watch: 1, plan: 2 }

export default function LifeTab() {
  const side = useSide()
  const [f, setF] = useFilters('life', DEF)
  const chain = useApi('components?kind=chain')
  const belt = useApi('components?kind=belt')
  const bearing = useApi('components?kind=bearing')
  const [sort, setSort] = useState({ key: 'state', dir: 1 })
  const [n, more] = useMore(80)

  const parts = f.kind === 'bearing' ? [bearing] : [chain, belt]
  const ready = parts.every(p => p.data)
  const err = parts.find(p => p.error)?.error
  const all = useMemo(() => (ready ? parts.flatMap(p => p.data.rows) : []), [ready, f.kind, chain.data, belt.data, bearing.data]) // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => {
    const qq = f.q.trim().toLowerCase()
    let r = all.filter(x => !qq || `${x.name} ${x.asset} ${x.an} ${x.ar}`.toLowerCase().includes(qq))
    if (f.state === 'curve') r = r.filter(x => x.curve)
    else if (f.state === 'act') r = r.filter(x => x.state === 'act')
    return sortRows(r, sort, (x, k) => (k === 'state'
      ? (x.state == null ? 1e6 : RANK[x.state] * 1e4 + (x.days_left ?? 0))
      : x[k]))
  }, [all, f, sort])

  const open = useCallback(i => { const r = rows[i]; if (r) side.open(partItem(r.kind, r.id)) }, [rows, side])
  const [cur, setCur] = useListKeys(Math.min(rows.length, n), open)
  const sums = parts.filter(p => p.data).map(p => p.data.summary)
  const withCurve = sums.reduce((a, s) => a + s.with_curve, 0)
  const groups = sums.reduce((a, s) => a + s.groups, 0)
  const act = all.filter(x => x.state === 'act').length

  return (
    <section className="lg-card">
      <div className="lg-card-h">
        <h2>Component life</h2>
        <span className="lg-sub">{num(groups)} parts on machines · {num(withCurve)} with a life curve · {num(act)} past their usual life</span>
        <span className="lg-r"><How text="Read from repair order text. A change is a repair order whose text names the part and says replace, change or install. A part gets a life curve when it has a name (like “drive chain”) and 6 or more change dates on one machine. Days left = the median run between changes minus the days since the last change. A part far past every run on record says “check the records”: the change may be missing from the orders. Bearings seldom carry a name in the text, so few get a curve." /></span>
      </div>
      <div className="pl-toolbar">
        <div className="lg-chips" role="group" aria-label="Part type">
          {[['chainbelt', 'Chain/Belt'], ['bearing', 'Bearings']].map(([k, l]) => (
            <button key={k} className="lg-chip" aria-pressed={f.kind === k} onClick={() => { side.close(); setF({ kind: k }) }}>{l}</button>
          ))}
        </div>
        <div className="lg-chips" role="group" aria-label="Which parts">
          {[['curve', 'With a life curve'], ['act', 'Past usual life'], ['all', 'All, with history only']].map(([k, l]) => (
            <button key={k} className="lg-chip" aria-pressed={f.state === k} onClick={() => setF({ state: k })}>{l}</button>
          ))}
        </div>
        <input className="lg-search" type="search" value={f.q} onChange={e => setF({ q: e.target.value })}
          placeholder="Part name, machine or area" aria-label="Search parts" />
      </div>
      {err ? <p className="lg-empty">Could not load the parts. {err}</p> : !ready ? <p className="pl-muted">Loading…</p> : rows.length === 0 ? (
        <p className="lg-empty">No part matches.{f.kind === 'bearing' && f.state === 'curve' ? ' Only 2 bearings have a name and 6 or more change dates.' : ''}</p>
      ) : (
        <div className="lg-scroll">
          <table className="lg-list">
            <thead>
              <tr>
                <Th k="name" sort={sort} onSort={setSort}>Part and machine</Th>
                <Th k="state" sort={sort} onSort={setSort}>Days left</Th>
                <Th k="in_service" sort={sort} onSort={setSort} n>Since last change</Th>
                <Th k="median_life" sort={sort} onSort={setSort} n>Usual life</Th>
                <Th k="events" sort={sort} onSort={setSort} n>Changes</Th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, n).map((r, i) => (
                <tr key={r.id} data-row={i} aria-selected={cur === i || side.top?.key === `part:${r.id}`} onClick={() => { setCur(i); open(i) }}>
                  <td className="wrap">
                    <div className="lg-t1">{r.name}{!r.named && <span className="lg-flag">no name in text</span>}</div>
                    <div className="lg-t2"><span className="mono">{r.asset}</span> · {r.an} · {r.ar}{f.kind !== 'bearing' && ` · ${cap(r.kind)}`}</div>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <State s={r.state} />
                      {r.days_left != null && <span className={`pl-due${r.days_left < 0 && r.state === 'act' ? ' over' : ''}`}>{dueText(r)}</span>}
                    </div>
                    {r.reason && /check/i.test(r.reason) && <div className="lg-t2">check the records</div>}
                  </td>
                  <td className="n">{r.in_service != null ? `${r.in_service} d` : `${r.since} d`}</td>
                  <td className="n">{r.median_life != null ? `${r.median_life} d` : '—'}</td>
                  <td className="n">{num(r.events)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {more(rows.length)}
    </section>
  )
}
