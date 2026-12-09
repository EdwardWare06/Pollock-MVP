/**
 * Side panel items. Each returns { key, title, wide, render }. The render is
 * a component, so it can fetch and keep its own state.
 */
import { useApi } from './api'
import { useNav } from './navContext'
import { LifeCurve, DateStrip } from './charts/charts'
import { fmtDate, num, pct, money, days, cap, STATE_LABEL } from './fmt'

export function State({ s, label }) {
  if (!s) return <span className="pl-muted">History only</span>
  return <span className={`lg-state ${s}`}>{label || STATE_LABEL[s]}</span>
}

function Loading({ error }) {
  if (error) return <p className="lg-empty">Could not load this. {error}</p>
  return <p className="pl-muted" role="status">Loading…</p>
}

export function MachineLink({ code, name }) {
  const { openAsset } = useNav()
  return (
    <>
      <button className="lg-link mono" onClick={() => openAsset(code)} title="Open the machine page">{code}</button>
      {name ? <> · {name}</> : null}
    </>
  )
}

/** A list of work orders; a click opens the order on top of the panel. */
export function OrderList({ orders, showMachine = false }) {
  const { openWo } = useNav()
  if (!orders?.length) return <p className="pl-muted">No work orders.</p>
  return (
    <table className="lg-list">
      <tbody>
        {orders.map(o => (
          <tr key={`${o.wo}${o.d}`} onClick={() => openWo(o.wo)}>
            <td style={{ whiteSpace: 'nowrap' }}>{o.d}</td>
            <td className="wrap">
              <div>{o.t}</div>
              <div className="lg-t2">
                <span className="mono">WO {o.wo}</span>
                {showMachine && o.a && <> · {o.a} {o.an}</>}
                {o.st && <> · {o.st}</>}
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/* ── Work order ─────────────────────────────────────────────────────── */
export function woItem(wo) {
  return { key: `wo:${wo}`, title: `WO ${wo}`, crumb: `WO ${wo}`, render: () => <WoPanel wo={wo} /> }
}

function WoPanel({ wo }) {
  const { data: o, error } = useApi(`order/${wo}`)
  const { openAsset } = useNav()
  if (!o) return <Loading error={error} />
  return (
    <div>
      <div className="pl-kind">Work order {o.wo} · {o.ty}</div>
      <h3 className="lg-side-title">{o.t}</h3>
      <div className="pl-path">
        {o.where?.map((w, i) => (
          <span key={w.a}>{i > 0 && '› '}<button onClick={() => openAsset(w.a)} title={w.a}>{w.an}</button></span>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <span className={`lg-state ${o.open ? 'plan' : 'ok'}`}>{o.st}</span>
        {o.safety && <span className="lg-state act">Safety</span>}
      </div>
      <div className="lg-kv">
        <div><b>{fmtDate(o.d)}</b><span>created</span></div>
        <div><b>{o.closed ? fmtDate(o.closed) : '—'}</b><span>closed (office date)</span></div>
        <div><b>{o.priority || '—'}</b><span>priority</span></div>
        <div><b>{o.h != null ? `${o.h} h` : '—'}</b><span>estimated hours</span></div>
        <div><b>{o.centre || '—'}</b><span>machine center</span></div>
        <div><b>{o.plan || '—'}</b><span>planned as</span></div>
        <div><b>{o.state || '—'}</b><span>machine state</span></div>
        <div><b>{o.craft || '—'}</b><span>craft</span></div>
      </div>
      <h4>Status path</h4>
      <ol className="pl-steps">
        {o.path?.map((p, i) => <li key={i}><b>{p.label}</b><span>{p.d}</span></li>)}
      </ol>
      <h4>Parts requested</h4>
      {o.parts?.length ? (
        <table className="lg-list">
          <thead><tr><th>Part</th><th className="n">Qty</th><th className="n">Estimated price</th></tr></thead>
          <tbody>
            {o.parts.map((p, i) => (
              <tr key={i} className="static">
                <td className="wrap">{p.desc}{p.direct ? <span className="lg-flag">direct buy</span> : null}</td>
                <td className="n">{p.qty} {p.um}</td>
                <td className="n">{money(p.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="pl-muted">No parts requested.</p>}
      <p className="pl-note">Parts lines are requests with an estimated price. Pollock does not record issued parts. {o.files ? `${o.files} file${o.files === 1 ? '' : 's'} attached in the work order system.` : ''}</p>
      <p style={{ marginTop: 14 }}><button className="lg-btn" onClick={() => openAsset(o.a)}>Open machine {o.a}</button></p>
    </div>
  )
}

/* ── Component (named part on one machine) ──────────────────────────── */
export function partItem(kind, id) {
  return { key: `part:${id}`, title: id.split('|').slice(2).join(' ') || id, crumb: 'Part', wide: true, render: () => <PartPanel kind={kind} id={id} /> }
}

function PartPanel({ kind, id }) {
  const { data, error } = useApi(`components?kind=${kind}`)
  if (!data) return <Loading error={error} />
  const c = data.rows.find(r => r.id === id)
  if (!c) return <p className="lg-empty">This part is not in the list now.</p>
  return <PartBody c={c} />
}

export function dueText(c) {
  if (c.days_left == null) return '—'
  return c.days_left >= 0 ? `about ${c.days_left} d left` : `${-c.days_left} d past usual life`
}

function PartBody({ c }) {
  return (
    <div>
      <div className="pl-kind">{cap(c.kind)} · read from work order text</div>
      <h3 className="lg-side-title">{c.name}</h3>
      <div className="lg-sub"><MachineLink code={c.asset} name={c.an} /> · {c.ar}</div>
      <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <State s={c.state} />
        {c.reason && <span className="lg-sub">{cap(c.reason)}.</span>}
      </div>
      <div className="lg-kv">
        <div><b>{dueText(c)}</b><span>against its usual life</span></div>
        <div><b>{c.in_service != null ? `${c.in_service} d` : `${c.since} d`}</b><span>since the last change</span></div>
        <div><b>{c.median_life != null ? `${c.median_life} d` : '—'}</b><span>usual life (median run)</span></div>
        <div><b>{num(c.events)}</b><span>change dates on record</span></div>
      </div>
      {c.curve ? (
        <>
          <h4>Life curve</h4>
          <p className="lg-p lg-sub">From {c.runs} past runs between changes on this machine. The line drops each time a run ended.</p>
          <LifeCurve curve={c.curve} age={c.in_service} medianLife={c.median_life} noun={c.kind} />
          {c.p30 != null && (
            <div className="lg-kv">
              <div><b>{pct(c.p30)}</b><span>of past runs that reached today’s age ended in the next 30 days</span></div>
              <div><b>{num(c.at_risk)}</b><span>past runs went this long (the base for that share)</span></div>
              <div><b>{days(c.longest_run)}</b><span>longest run on record</span></div>
            </div>
          )}
          {c.beyond_history && <p className="pl-note">Today’s age is longer than any run on record, so the curve says nothing past here. Check the records.</p>}
        </>
      ) : (
        <p className="pl-note">No life curve. A curve needs a named part with 6 or more change dates. This group has {c.events}{c.named ? '' : ' and no part name in the text'}.</p>
      )}
      <h4>Change history</h4>
      <OrderList orders={c.history?.map(h => ({ ...h }))} />
      <p className="pl-note">Each line is a repair order whose text names the part and says replace, change or install. Dates are office dates.</p>
    </div>
  )
}

/* ── Repeat group (Cluster Watch) ───────────────────────────────────── */
export function clusterItem(id) {
  return { key: `rep:${id}`, title: id.split('|').filter(Boolean).reverse().join(' · '), crumb: 'Repeat', wide: true, render: () => <ClusterPanel id={id} /> }
}

export function nextText(r) {
  if (r.state === 'ok') return `quiet ${r.since} d`
  if (r.next_in_days == null) return '—'
  if (r.overdue_days) return `overdue by ${r.overdue_days} d`
  return `in about ${r.next_in_days} d`
}
export function rangeText(r) {
  if (!r.range || r.state === 'ok') return ''
  const [a, b] = r.range
  const t = v => (v < 0 ? `${-v} d ago` : v === 0 ? 'today' : `${v} d from now`)
  return `window: ${t(a)} to ${t(b)}`
}

function ClusterPanel({ id }) {
  const { data, error } = useApi('clusters')
  if (!data) return <Loading error={error} />
  const r = data.rows.find(x => x.id === id)
  if (!r) return <p className="lg-empty">This group is not in the list now.</p>
  const from = new Date(`${data.as_of}T00:00:00Z`); from.setUTCFullYear(from.getUTCFullYear() - 1)
  const fromIso = from.toISOString().slice(0, 10)
  const dates12 = (r.dates || []).filter(d => d >= fromIso)
  return (
    <div>
      <div className="pl-kind">Repeat problem · same job on the same machine</div>
      <h3 className="lg-side-title">{r.verb || 'Work on'} {r.comp}</h3>
      <div className="lg-sub"><MachineLink code={r.asset} name={r.an} /> · {r.ar}</div>
      <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <State s={r.state} />
        {r.reason && <span className="lg-sub">{cap(r.reason)}.</span>}
        {r.routine && <span className="lg-flag">routine job</span>}
      </div>
      <div className="lg-kv">
        <div><b>{nextText(r)}</b><span>next expected · {rangeText(r) || 'no range'}</span></div>
        <div><b>{r.median_gap != null ? `${Math.round(r.median_gap)} d` : '—'}</b><span>usual gap between repeats</span></div>
        <div><b>{num(r.n12)}</b><span>orders in the last 12 months ({num(r.n_prev)} the 12 before)</span></div>
        <div><b>{r.since} d</b><span>since the last one ({r.last})</span></div>
      </div>
      {r.named?.length > 0 && <p className="lg-sub lg-p">Names in the text: {r.named.join(', ')}.</p>}
      <h4>Last 12 months</h4>
      <DateStrip dates={dates12} from={fromIso} to={data.as_of} />
      <h4>Work orders ({num(r.orders?.length)})</h4>
      <OrderList orders={r.orders} />
    </div>
  )
}

/* ── PM schedule ────────────────────────────────────────────────────── */
export function pmItem(id) {
  return { key: `pm:${id}`, title: 'PM', crumb: 'PM', render: () => <PmPanel id={id} /> }
}

function PmPanel({ id }) {
  const { data, error } = useApi('scorecard')
  if (!data) return <Loading error={error} />
  const r = data.rows.find(x => x.id === id)
  if (!r) return <p className="lg-empty">This PM schedule is not in the list.</p>
  return (
    <div>
      <div className="pl-kind">PM schedule · {r.freq}</div>
      <h3 className="lg-side-title">{r.name}</h3>
      <div className="lg-sub"><MachineLink code={r.asset} name={r.an} /> · {r.ar}{r.rolling ? ' · rolling stock' : ''}</div>
      <div className="lg-kv">
        <div><b>{pct(r.close_share12)}</b><span>of PMs made in the last 12 months are closed</span></div>
        <div><b>{num(r.gen12)}</b><span>made in the last 12 months</span></div>
        <div><b>{num(r.open)}</b><span>open now (all time)</span></div>
        <div><b>{r.lag != null ? `${r.lag} d` : '—'}</b><span>median days from made to closed</span></div>
        <div><b>{pct(r.bulk_share12)}</b><span>of closes in 12 months were bulk closes</span></div>
        <div><b>{fmtDate(r.last_closed)}</b><span>last closed</span></div>
      </div>
      <table className="lg-list">
        <thead><tr><th>All time</th><th className="n">Count</th></tr></thead>
        <tbody>
          <tr className="static"><td>Made</td><td className="n">{num(r.gen)}</td></tr>
          <tr className="static"><td>Closed</td><td className="n">{num(r.closed)}</td></tr>
          <tr className="static"><td>Canceled</td><td className="n">{num(r.cancelled)}</td></tr>
          <tr className="static"><td>Open</td><td className="n">{num(r.open)}</td></tr>
        </tbody>
      </table>
      <p className="pl-note">A bulk close is a close that shares its update date and minute with 19 or more other PM closes. A bulk close shows the order was closed. It does not show the work was done.</p>
    </div>
  )
}

/* ── Chain/belt pattern (one kind on one machine) ───────────────────── */
export function patternItem(key) {
  return { key: `pat:${key}`, title: key.split('|').reverse().join(' '), crumb: 'Pattern', wide: true, render: () => <PatternPanel pkey={key} /> }
}

const FLAG = {
  recurring_short_interval: 'Short time to failure: 4 or more dates in 12 months, and a median of 60 days or less between them',
  burst: 'Burst: 3 or more dates inside 30 days',
}

function PatternPanel({ pkey }) {
  const { data, error } = useApi('patterns')
  const kind = pkey.split('|')[0]
  const comps = useApi(`components?kind=${kind}`)
  if (!data) return <Loading error={error} />
  const r = data.rows.find(x => x.key === pkey)
  if (!r) return <p className="lg-empty">This group is not flagged now.</p>
  const curves = (comps.data?.rows || []).filter(c => c.asset === r.asset && c.curve)
  return (
    <div>
      <div className="pl-kind">{cap(r.kind)} pattern · read from work order text</div>
      <h3 className="lg-side-title">{r.an} {r.kind}s</h3>
      <div className="lg-sub"><MachineLink code={r.asset} name={r.an} /> · {r.ar}</div>
      <div className="lg-kv">
        <div><b>{r.median_gap12 != null ? `${r.median_gap12} d` : '—'}</b><span>median time between failures, last 12 months</span></div>
        <div><b>{num(r.dates12)}</b><span>dates with {r.kind} work in 12 months</span></div>
        <div><b>{num(r.max_in_30d)}</b><span>most dates inside any 30 days</span></div>
        <div><b>{num(r.orders12)}</b><span>repair orders in 12 months ({num(r.orders)} all time)</span></div>
      </div>
      <ul className="lg-p" style={{ paddingLeft: 18 }}>
        {r.flags.map(f => <li key={f}>{FLAG[f] || f}</li>)}
      </ul>
      <h4>Life curves of named {r.kind}s on this machine</h4>
      {comps.data ? (curves.length ? curves.map(c => (
        <div key={c.id} style={{ marginBottom: 14 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
            <b>{c.name}</b><State s={c.state} /><span className="lg-sub">{dueText(c)} · usual life {c.median_life} d</span>
          </div>
          <LifeCurve curve={c.curve} age={c.in_service} medianLife={c.median_life} noun={c.kind} height={190} />
        </div>
      )) : <p className="pl-muted">No named {r.kind} on this machine has 6 or more change dates, so there is no curve.</p>) : <Loading error={comps.error} />}
      <h4>Recent orders</h4>
      <OrderList orders={r.recent} />
    </div>
  )
}

/* ── Interval by location ───────────────────────────────────────────── */
export function intervalItem(id) {
  return { key: `int:${id}`, title: 'Intervals', crumb: 'Intervals', render: () => <IntervalPanel id={id} /> }
}

function IntervalPanel({ id }) {
  const { data, error } = useApi('intervals')
  if (!data) return <Loading error={error} />
  const r = data.rows.find(x => x.id === id)
  if (!r) return <p className="lg-empty">Not in the list now.</p>
  return (
    <div>
      <div className="pl-kind">{cap(r.kind)} · read from work order text</div>
      <h3 className="lg-side-title">{r.name}</h3>
      <div className="lg-sub"><MachineLink code={r.asset} name={r.an} /> · {r.ar}</div>
      <div className="lg-kv">
        <div><b>{r.median_interval} d</b><span>median time between changes</span></div>
        <div><b>{r.shortest}–{r.longest} d</b><span>shortest to longest</span></div>
        <div><b>{num(r.changes)}</b><span>change dates</span></div>
        <div><b>{r.since} d</b><span>since the last change</span></div>
      </div>
      <h4>Every change</h4>
      <OrderList orders={r.list} />
    </div>
  )
}

/* ── Causes for one flagged group ───────────────────────────────────── */
export function causeItem(key) {
  return { key: `cause:${key}`, title: 'Causes', crumb: 'Causes', wide: true, render: () => <CausePanel ckey={key} /> }
}

function CausePanel({ ckey }) {
  const { data, error } = useApi('rootcause')
  const { openWo } = useNav()
  if (!data) return <Loading error={error} />
  const r = data.rows.find(x => x.key === ckey)
  if (!r) return <p className="lg-empty">Not in the list now.</p>
  return (
    <div>
      <div className="pl-kind">{cap(r.kind)} · causes named in work order text</div>
      <h3 className="lg-side-title">{r.an} {r.kind}s</h3>
      <div className="lg-sub"><MachineLink code={r.asset} name={r.an} /> · {r.ar} · {num(r.orders12)} {r.kind} orders in 12 months</div>
      {r.causes.map(c => (
        <div key={c.cause}>
          <h4>{cap(c.cause)} · {c.total} work orders</h4>
          <p className="lg-sub lg-p">{c.text} name it in the {r.kind} order itself. {c.near} name it on another repair order on the same machine within 14 days.</p>
          <div className="pl-pills">
            {c.wos.map(w => <button key={w} className="pl-pill mono" onClick={() => openWo(w)}>WO {w}</button>)}
          </div>
        </div>
      ))}
    </div>
  )
}
