/**
 * More › Data health. Which fields the Pollock records fill, and how much
 * of the last 12 months they cover. A short page, kept until the records
 * improve.
 */
import { useApi } from '../api'
import { Wait } from '../shell/ui'
import { Meter, LineChart } from '../charts/charts'
import { num, pct, fmtMonth } from '../fmt'

const STATE = { ok: ['ok', 'Good'], part: ['watch', 'Part'], no: ['no', 'Missing'] }

export default function HealthPage() {
  const q = useApi('health')
  return <Wait q={q}>{d => <Health d={d} />}</Wait>
}

function Health({ d }) {
  const s = d.summary
  const m = d.monthly
  return (
    <>
      <div className="lg-tiles">
        <div className="lg-tile"><b>{num(s.orders12)}</b><span>work orders in the last 12 months</span></div>
        <div className="lg-tile"><b>{s.ok} · {s.part} · {s.no}</b><span>fields good · part filled · missing</span></div>
        <div className="lg-tile"><b>{num(s.new_orders)}</b><span>orders since the new process (July 2026)</span></div>
        <div className="lg-tile"><b>{pct(s.same_day_close)}</b><span>closed the same day they were made</span></div>
      </div>

      <section className="lg-card">
        <div className="lg-card-h"><h2>What the records hold</h2><span className="lg-sub">share of work orders that fill each field</span></div>
        <table className="lg-list pl-health">
          <thead><tr><th>Question</th><th>Filled</th><th>State</th><th>Note</th></tr></thead>
          <tbody>
            {d.fields.map(f => (
              <tr key={f.key} className="static">
                <td><div className="lg-t1">{f.what}</div><div className="lg-t2">{f.how}</div></td>
                <td style={{ whiteSpace: 'nowrap' }}><Meter v={f.share} color={f.state === 'ok' ? 'var(--s1)' : f.state === 'part' ? 'var(--s4)' : 'var(--act)'} />{pct(f.share, f.share < 0.1 && f.share > 0 ? 1 : 0)}</td>
                <td><span className={`lg-state ${STATE[f.state][0]}`}>{STATE[f.state][1]}</span></td>
                <td className="wrap lg-t2">{f.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="lg-grid2">
        <section className="lg-card">
          <div className="lg-card-h"><h3>New fields, by month</h3><span className="lg-sub">share of orders that fill them</span></div>
          <LineChart x={m.map(r => r.month)} yMax={1} label="Share of orders that fill the new fields"
            series={[
              { key: 'priority', label: 'Priority', color: 'var(--s1)', values: m.map(r => r.priority) },
              { key: 'state', label: 'Machine state', color: 'var(--s2)', values: m.map(r => r.state) },
              { key: 'craft', label: 'Craft', color: 'var(--s3)', values: m.map(r => r.craft) },
            ]}
            fmtX={(v, long) => fmtMonth(v, !long)} fmtY={v => pct(v)} fmtAxis={v => pct(v)} height={200} />
        </section>
        <section className="lg-card">
          <div className="lg-card-h"><h3>Left out of this dashboard</h3></div>
          {d.left_out.map(x => (
            <div key={x.view}>
              <p><b>{x.view}.</b> {x.why}</p>
              <p className="lg-sub">It can come back when: {x.back_when.charAt(0).toLowerCase() + x.back_when.slice(1)}</p>
            </div>
          ))}
          <table className="lg-list" style={{ marginTop: 10 }}>
            <thead><tr><th>Month</th><th className="n">Orders</th><th className="n">Breakdowns</th><th className="n">From a PM</th><th className="n">With files</th></tr></thead>
            <tbody>
              {m.slice(-6).map(r => (
                <tr key={r.month} className="static">
                  <td>{fmtMonth(r.month)}</td>
                  <td className="n">{num(r.orders)}</td>
                  <td className="n">{num(r.breakdown)}</td>
                  <td className="n">{num(r.from_pm)}</td>
                  <td className="n">{num(r.files)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </>
  )
}
