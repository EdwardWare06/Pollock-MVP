/**
 * One machine: where it sits, the key counts, its parts with days left, its
 * repeat problems, its PMs, and one timeline of work orders.
 */
import { useApi } from '../api'
import { useNav } from '../navContext'
import { useSide } from '../shell/SidePanel'
import PageHead from '../shell/PageHead'
import { Wait, useMore } from '../shell/ui'
import { partItem, clusterItem, pmItem, woItem, State, dueText, nextText } from '../panels'
import { num, cap, pct } from '../fmt'
import Icon from '../shell/Icons'

export default function MachinePage({ asset, meta, onBack }) {
  const q = useApi(asset ? `machine/${encodeURIComponent(asset)}` : null)
  if (!asset) return <><PageHead title="Machine" meta={meta} /><p className="lg-empty">No machine picked. Press Ctrl K to find one.</p></>
  return <Wait q={q}>{d => <Machine d={d} meta={meta} onBack={onBack} />}</Wait>
}

function Machine({ d, meta, onBack }) {
  const side = useSide()
  const { openAsset } = useNav()
  const [n, more] = useMore(60)
  const c = d.counts
  return (
    <>
      <PageHead title={`${d.an}`} meta={meta} sub={`${d.asset} · ${d.ar}`}
        right={<button className="lg-btn ghost" onClick={onBack}><Icon name="back" size={14} /> Back</button>} />
      <div className="pl-path" aria-label="Where this machine is">
        {d.where.map((w, i) => (
          <span key={w.a}>{i > 0 && '› '}{w.a === d.asset ? <b>{w.an}</b> : <button onClick={() => openAsset(w.a)}>{w.an}</button>}</span>
        ))}
      </div>

      <div className="lg-tiles five">
        <div className="lg-tile"><b>{num(c.repair12)}</b><span>repair orders, 12 months</span><small>{num(c.repair_prev12)} the 12 before</small></div>
        <div className="lg-tile"><b>{num(c.open)}</b><span>open repair orders</span></div>
        <div className="lg-tile"><b>{num(c.pm12)}</b><span>PM orders, 12 months</span></div>
        <div className="lg-tile"><b>{num(c.hours12_est)} h</b><span>estimated hours, 12 months</span><small>estimates only</small></div>
        <div className="lg-tile"><b>{num(d.timeline_total)}</b><span>work orders on record</span></div>
      </div>

      {d.children?.length > 0 && (
        <section className="lg-card">
          <div className="lg-card-h"><h3>Parts of this machine</h3><span className="lg-sub">lower asset codes with orders</span></div>
          <div className="pl-pills">
            {d.children.map(ch => <button key={ch.a} className="pl-pill" onClick={() => openAsset(ch.a)}>{ch.an} <span>{ch.orders}</span></button>)}
          </div>
        </section>
      )}

      <div className="lg-grid2">
        <section className="lg-card">
          <div className="lg-card-h"><h3>Chains, belts and bearings</h3><span className="lg-sub">read from work order text</span></div>
          {d.parts.length ? (
            <table className="lg-list">
              <tbody>
                {d.parts.map(p => (
                  <tr key={p.id} aria-selected={side.top?.key === `part:${p.id}`} onClick={() => side.open(partItem(p.kind, p.id))}>
                    <td><div className="lg-t1">{p.name}</div><div className="lg-t2">{cap(p.kind)} · {num(p.events)} changes · last {p.last}</div></td>
                    <td><State s={p.state} /></td>
                    <td className="n">{p.days_left != null ? dueText(p) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="pl-muted">No chain, belt or bearing changes are named on this machine.</p>}
        </section>
        <section className="lg-card">
          <div className="lg-card-h"><h3>Repeat problems</h3></div>
          {d.repeats.length ? (
            <table className="lg-list">
              <tbody>
                {d.repeats.map(r => (
                  <tr key={r.id} aria-selected={side.top?.key === `rep:${r.id}`} onClick={() => side.open(clusterItem(r.id))}>
                    <td><div className="lg-t1">{cap(r.verb || 'Work on')} {r.comp}</div><div className="lg-t2">{num(r.n12)} in 12 months{r.median_gap ? ` · usual gap ${Math.round(r.median_gap)} d` : ''}</div></td>
                    <td><State s={r.state} /></td>
                    <td className="n">{r.state === 'ok' ? 'stopped' : r.state ? nextText(r) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="pl-muted">No repeat problems on this machine.</p>}
        </section>
      </div>

      <section className="lg-card">
        <div className="lg-card-h"><h3>PMs</h3></div>
        {d.pms.length ? (
          <table className="lg-list">
            <thead><tr><th>PM schedule</th><th className="n">Made, 12 mo</th><th className="n">Closed</th><th className="n">Open</th><th className="n">Days to close</th></tr></thead>
            <tbody>
              {d.pms.map(p => (
                <tr key={p.id} onClick={() => side.open(pmItem(p.id))}>
                  <td className="wrap"><div className="lg-t1">{p.name}</div><div className="lg-t2">{p.freq} · last closed {p.last_closed || '—'}</div></td>
                  <td className="n">{num(p.gen12)}</td>
                  <td className="n">{pct(p.close_share12)}</td>
                  <td className="n">{num(p.open)}</td>
                  <td className="n">{p.lag != null ? `${p.lag} d` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="pl-muted">No PM schedule is on this machine code.</p>}
      </section>

      <section className="lg-card">
        <div className="lg-card-h"><h3>Timeline</h3><span className="lg-sub">newest first · {num(d.timeline.length)} of {num(d.timeline_total)} work orders</span></div>
        <table className="lg-list">
          <tbody>
            {d.timeline.slice(0, n).map(o => (
              <tr key={o.wo} aria-selected={side.top?.key === `wo:${o.wo}`} onClick={() => side.open(woItem(o.wo))}>
                <td style={{ whiteSpace: 'nowrap' }}>{o.d}</td>
                <td className="wrap"><div>{o.t}</div><div className="lg-t2"><span className="mono">WO {o.wo}</span> · {o.ty}</div></td>
                <td>{o.open ? <span className="lg-state plan">Open</span> : o.canceled ? <span className="pl-muted">Canceled</span> : <span className="pl-muted">Closed</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {more(d.timeline.length)}
        {d.notes?.length > 0 && <p className="pl-note">{d.notes.join(' ')}</p>}
      </section>
    </>
  )
}
