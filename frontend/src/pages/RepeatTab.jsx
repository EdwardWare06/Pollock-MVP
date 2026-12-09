/**
 * Failures › Repeat problems (Cluster Watch). A group is the same job on the
 * same machine: the same first verb and part word in repair order text. The
 * row says when the next one is expected, with a range, or how long it is
 * overdue. A group quiet for more than 2x its usual gap shows as stopped.
 */
import { useCallback, useMemo, useState } from 'react'
import { useApi } from '../api'
import { useSide } from '../shell/SidePanel'
import useListKeys from '../shell/useListKeys'
import useFilters from '../useFilters'
import How from '../shell/How'
import { Wait, Th, sortRows, useMore } from '../shell/ui'
import { clusterItem, State, nextText, rangeText } from '../panels'
import { num, cap } from '../fmt'

export default function RepeatTab() {
  const q = useApi('clusters')
  return <Wait q={q}>{d => <Repeat d={d} />}</Wait>
}

const DEF = { state: 'due', routine: false, q: '' }
const RANK = { act: 0, watch: 1, plan: 2, ok: 3 }

function Repeat({ d }) {
  const side = useSide()
  const [f, setF] = useFilters('rep', DEF)
  const [sort, setSort] = useState({ key: 'next', dir: 1 })
  const [n, more] = useMore(80)
  const base = d.rows.filter(r => f.routine || !r.routine)
  const cnt = s => base.filter(r => r.state === s).length

  const rows = useMemo(() => {
    const qq = f.q.trim().toLowerCase()
    let r = base.filter(x => !qq || `${x.verb} ${x.comp} ${x.asset} ${x.an} ${x.ar} ${(x.named || []).join(' ')}`.toLowerCase().includes(qq))
    if (f.state === 'due') r = r.filter(x => x.state === 'act' || x.state === 'watch')
    else if (f.state !== 'all') r = r.filter(x => (f.state === 'none' ? x.state == null : x.state === f.state))
    return sortRows(r, sort, (x, k) => (k === 'next'
      ? (x.state == null ? 1e6 : RANK[x.state] * 1e4 + (x.next_in_days ?? 0))
      : x[k]))
  }, [d, f, sort]) // eslint-disable-line react-hooks/exhaustive-deps

  const open = useCallback(i => { const r = rows[i]; if (r) side.open(clusterItem(r.id)) }, [rows, side])
  const [cur, setCur] = useListKeys(Math.min(rows.length, n), open)
  const rules = d.rules

  return (
    <section className="lg-card">
      <div className="lg-card-h">
        <h2>Repeat problems</h2>
        <span className="lg-sub">{num(cnt('act'))} due again · {num(cnt('watch'))} due within their usual window · {num(base.length)} groups</span>
        <span className="lg-r"><How text={`Group: ${rules.group}. Listed: ${rules.listed}. Next expected: ${rules.forecast}. Range: ${rules.range}. Stopped: ${rules.quiet}. Act now = past the usual gap. Watch = inside the usual range now. Plan = later. The old risk score is not used: Pollock has no breakdown history to weight it.`} /></span>
      </div>
      <div className="pl-toolbar">
        <div className="lg-chips" role="group" aria-label="State">
          {[['due', `Act now and watch ${cnt('act') + cnt('watch')}`], ['plan', `Plan ${cnt('plan')}`], ['ok', `Stopped ${cnt('ok')}`],
            ['none', `Too few repeats to forecast ${base.filter(r => r.state == null).length}`], ['all', 'All']].map(([k, l]) => (
            <button key={k} className="lg-chip" aria-pressed={f.state === k} onClick={() => setF({ state: k })}>{l}</button>
          ))}
        </div>
        <div className="lg-chips">
          <button className="lg-chip" aria-pressed={f.routine} onClick={() => setF({ routine: !f.routine })}
            title="Routine jobs repeat on purpose, like lubrication or cleaning">Show routine jobs ({d.summary.routine})</button>
        </div>
        <input className="lg-search" type="search" value={f.q} onChange={e => setF({ q: e.target.value })}
          placeholder="Job, part, machine or area" aria-label="Search repeat problems" />
      </div>
      {rows.length === 0 ? <p className="lg-empty">No group matches.</p> : (
        <div className="lg-scroll">
          <table className="lg-list">
            <thead>
              <tr>
                <Th k="comp" sort={sort} onSort={setSort}>Job and machine</Th>
                <Th k="next" sort={sort} onSort={setSort}>Next expected</Th>
                <Th k="median_gap" sort={sort} onSort={setSort} n>Usual gap</Th>
                <Th k="n12" sort={sort} onSort={setSort} n>Orders, 12 mo</Th>
                <Th k="last" sort={sort} onSort={setSort}>Last one</Th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, n).map((r, i) => (
                <tr key={r.id} data-row={i} aria-selected={cur === i || side.top?.key === `rep:${r.id}`} onClick={() => { setCur(i); open(i) }}>
                  <td className="wrap">
                    <div className="lg-t1">{cap(r.verb || 'Work on')} {r.comp}{r.routine && <span className="lg-flag">routine</span>}</div>
                    <div className="lg-t2"><span className="mono">{r.asset}</span> · {r.an} · {r.ar}</div>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <State s={r.state} />
                      <span className={`pl-due${r.overdue_days ? ' over' : ''}`}>{r.state ? nextText(r) : ''}</span>
                    </div>
                    <div className="lg-t2">{r.state ? rangeText(r) : 'too few repeats to forecast'}</div>
                  </td>
                  <td className="n">{r.median_gap != null ? `${Math.round(r.median_gap)} d` : '—'}</td>
                  <td className="n">{num(r.n12)}</td>
                  <td className="lg-t2">{r.last} · {r.since} d ago</td>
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
