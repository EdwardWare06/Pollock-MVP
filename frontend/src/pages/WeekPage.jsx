/**
 * Week (the Overview). One "Act now" list first, then the key counts, the
 * repair orders a month, and open orders that wait on parts and went quiet.
 */
import { useCallback } from 'react'
import { useApi } from '../api'
import { useNav } from '../navContext'
import { useSide } from '../shell/SidePanel'
import useListKeys from '../shell/useListKeys'
import How from '../shell/How'
import { Wait } from '../shell/ui'
import { BarChart } from '../charts/charts'
import { clusterItem, partItem, woItem, State } from '../panels'
import { num, pct, money, fmtMonth, plural, cap } from '../fmt'

const KIND = { repeat: 'Repeat job', chain: 'Chain', belt: 'Belt', bearing: 'Bearing', safety: 'Safety work' }

export default function WeekPage() {
  const q = useApi('overview')
  return <Wait q={q}>{d => <Week d={d} />}</Wait>
}

function Week({ d }) {
  const side = useSide()
  const { go, openWo } = useNav()
  const rows = d.act_now
  const open = useCallback(i => {
    const r = rows[i]
    if (!r) return
    if (r.kind === 'repeat') side.open(clusterItem(r.id))
    else if (r.kind === 'safety' && r.wo) side.open(woItem(r.wo))
    else side.open(partItem(r.kind, r.id))
  }, [rows, side])
  const [cur, setCur] = useListKeys(rows.length, open)
  const t = d.tiles
  const counts = Object.entries(d.act_now_counts || {}).map(([k, n]) => `${num(n)} ${(KIND[k] || k).toLowerCase()}${n === 1 ? '' : 's'}`).join(', ')

  return (
    <>
      <section className="lg-card">
        <div className="lg-card-h">
          <h2>Act now</h2>
          <span className="lg-sub">{plural(d.act_now_total, 'item')} in all ({counts}). The list shows the first 5 of each kind.</span>
          <span className="lg-r"><How text={`The list holds ${d.act_now_rule}. A repeat job is "due again" when the days since the last one are past its usual gap. A part is past its usual life when its days since the last change are past the median run on record. A long silence shows as "check the records" or "stopped", never as Act now.`} /></span>
        </div>
        {rows.length === 0 ? <p className="lg-empty">Nothing needs action now.</p> : (
          <table className="lg-list">
            <thead><tr><th>What</th><th>Machine</th><th>State</th><th>Why</th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={`${r.kind}${r.id}`} data-row={i} aria-selected={cur === i || side.top?.key === `rep:${r.id}` || side.top?.key === `part:${r.id}`}
                  onClick={() => { setCur(i); open(i) }}>
                  <td><div className="lg-t1">{r.title}</div><div className="lg-t2">{KIND[r.kind] || r.kind}</div></td>
                  <td><div>{r.an}</div><div className="lg-t2"><span className="mono">{r.asset}</span> · {r.ar}</div></td>
                  <td><State s={r.state} /></td>
                  <td className="lg-t2 wrap">{cap(r.reason)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="pl-note">
          See every item: <button className="lg-link" onClick={() => go({ view: 'failures', sect: 'repeat' })}>Repeat problems</button>
          {' · '}<button className="lg-link" onClick={() => go({ view: 'failures', sect: 'life' })}>Component life</button>
        </p>
      </section>

      <div className="lg-tiles five">
        <div className="lg-tile"><b>{num(t.repair12)}</b><span>repair orders in the last 12 months</span><small>{num(t.repair_prev12)} in the 12 months before</small></div>
        <div className="lg-tile"><b>{num(t.open)}</b><span>open repair orders</span><small>{num(t.live)} being worked · {num(t.quiet)} quiet 90+ days</small></div>
        <div className="lg-tile"><b>{pct(t.pm_share)}</b><span>of plant PMs made in 12 months are closed</span><small>{num(t.pm_gen)} made · rolling stock not counted</small></div>
        <div className="lg-tile"><b>{num(t.repeat_groups)}</b><span>repeat problems</span><small>same job on the same machine</small></div>
        <div className="lg-tile"><b>{num(t.breakdowns)}</b><span>orders marked as a breakdown</span><small>the mark started in July 2026</small></div>
      </div>

      <div className="lg-grid2">
        <section className="lg-card">
          <div className="lg-card-h"><h3>Repair orders a month</h3><span className="lg-sub">last 24 months</span></div>
          <BarChart x={d.spark_months} values={d.spark} label="Repair orders a month" name="Repair orders"
            fmtX={(m, long) => fmtMonth(m, !long)} fmtY={num} />
          {d.rising?.length > 0 && (
            <p className="pl-note">
              Rising most: {d.rising.map(a => `${a.label} (${num(a.last12)} orders in 12 months, ${num(a.prev12)} before)`).join('; ')}.
            </p>
          )}
        </section>
        <section className="lg-card">
          <div className="lg-card-h"><h3>Quiet, with parts requested</h3><span className="lg-sub">open, no change for 90+ days</span></div>
          <table className="lg-list">
            <tbody>
              {d.quiet_parts.map(o => (
                <tr key={o.wo} onClick={() => openWo(o.wo)}>
                  <td className="wrap"><div>{o.t}</div><div className="lg-t2"><span className="mono">WO {o.wo}</span> · {o.an} · {o.st}</div></td>
                  <td className="n"><div>{money(o.parts)}</div><div className="lg-t2">{o.age} d old</div></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="pl-note">
            Prices are request estimates. <button className="lg-link" onClick={() => go({ view: 'backlog' })}>See the backlog</button>
          </p>
        </section>
      </div>
    </>
  )
}
