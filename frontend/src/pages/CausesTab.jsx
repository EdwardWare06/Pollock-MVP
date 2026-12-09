/**
 * Failures › Causes (Root Cause Map). For each flagged chain or belt group:
 * the causes named in its own orders, and on other repair orders on the same
 * machine within 14 days. The map shows the 8 groups with the most evidence.
 */
import { useCallback, useMemo } from 'react'
import { useApi } from '../api'
import { useSide } from '../shell/SidePanel'
import useListKeys from '../shell/useListKeys'
import useFilters from '../useFilters'
import How from '../shell/How'
import { Wait, useMore } from '../shell/ui'
import { Sankey } from '../charts/charts'
import { causeItem } from '../panels'
import { num, cap } from '../fmt'

export default function CausesTab() {
  const q = useApi('rootcause')
  return <Wait q={q}>{d => <Causes d={d} />}</Wait>
}

function Causes({ d }) {
  const side = useSide()
  const [f, setF] = useFilters('cause', { cause: '' })
  const [n, more] = useMore(60)
  const causes = useMemo(() => {
    const m = new Map()
    for (const r of d.rows) for (const c of r.causes) m.set(c.cause, (m.get(c.cause) || 0) + c.total)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [d])
  const rows = useMemo(() => d.rows.filter(r => !f.cause || r.causes.some(c => c.cause === f.cause)), [d, f.cause])
  const open = useCallback(i => { const r = rows[i]; if (r) side.open(causeItem(r.key)) }, [rows, side])
  const [cur, setCur] = useListKeys(Math.min(rows.length, n), open)
  const rules = d.rules

  return (
    <>
      <section className="lg-card">
        <div className="lg-card-h">
          <h2>Root cause map</h2>
          <span className="lg-sub">the 8 flagged groups with the most evidence · band width = work orders</span>
          <span className="lg-r"><How text={`Groups: ${rules.groups}. In its own text: ${rules.text}. Nearby: ${rules.near}. Counts are ${rules.count}. A cause word in the text is only a hint. Read the orders before you act.`} /></span>
        </div>
        <Sankey nodes={d.sankey.nodes} links={d.sankey.links} onGroup={id => side.open(causeItem(id))} />
      </section>
      <section className="lg-card">
        <div className="lg-card-h"><h2>Every flagged group</h2><span className="lg-sub">{num(rows.length)} groups</span></div>
        <div className="pl-toolbar">
          <div className="lg-chips" role="group" aria-label="Cause">
            <button className="lg-chip" aria-pressed={!f.cause} onClick={() => setF({ cause: '' })}>Any cause</button>
            {causes.map(([c, t]) => (
              <button key={c} className="lg-chip" aria-pressed={f.cause === c} onClick={() => setF({ cause: c })}>{cap(c)} <span className="n">{t}</span></button>
            ))}
          </div>
        </div>
        <table className="lg-list">
          <thead><tr><th>Group</th><th>Causes named (work orders)</th><th className="n">Orders, 12 mo</th></tr></thead>
          <tbody>
            {rows.slice(0, n).map((r, i) => (
              <tr key={r.key} data-row={i} aria-selected={cur === i || side.top?.key === `cause:${r.key}`} onClick={() => { setCur(i); open(i) }}>
                <td><div className="lg-t1">{r.an} {r.kind}s</div><div className="lg-t2"><span className="mono">{r.asset}</span> · {r.ar}</div></td>
                <td className="wrap lg-t2">{r.causes.slice(0, 5).map(c => `${c.cause} ${c.total}`).join(' · ')}{r.causes.length > 5 ? ' · …' : ''}</td>
                <td className="n">{num(r.orders12)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {more(rows.length)}
      </section>
    </>
  )
}
