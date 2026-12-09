/**
 * PMs › PM follow-through (the old PM Scorecard). For each PM schedule: how
 * many PM orders were made in the last 12 months, how many of those are
 * closed, how long a close takes, and how many closes were bulk closes.
 * There is no find rate: Pollock records no breakdowns before July 2026.
 */
import { useCallback, useMemo, useState } from 'react'
import { useApi } from '../api'
import { useSide } from '../shell/SidePanel'
import useListKeys from '../shell/useListKeys'
import useFilters from '../useFilters'
import How from '../shell/How'
import { Wait, Th, sortRows, useMore } from '../shell/ui'
import { LineChart, Meter } from '../charts/charts'
import { pmItem } from '../panels'
import { num, pct, fmtDate, fmtMonth } from '../fmt'

export default function PmsPage() {
  const q = useApi('scorecard')
  return <Wait q={q}>{d => <FollowThrough d={d} />}</Wait>
}

const DEF = { who: 'plant', q: '', due: 'all' }

function FollowThrough({ d }) {
  const side = useSide()
  const [f, setF] = useFilters('pm', DEF)
  const [sort, setSort] = useState({ key: 'close_share12', dir: 1 })
  const [n, more] = useMore(80)
  const s = d.summary

  const rows = useMemo(() => {
    const qq = f.q.trim().toLowerCase()
    let r = d.rows.filter(x => (f.who === 'all' || (f.who === 'rolling') === x.rolling)
      && (!qq || `${x.name} ${x.asset} ${x.an} ${x.ar} ${x.freq}`.toLowerCase().includes(qq)))
    if (f.due === 'behind') r = r.filter(x => x.gen12 > 0 && x.close_share12 != null && x.close_share12 < 0.8)
    if (f.due === 'none') r = r.filter(x => !x.gen12)
    return sortRows(r, sort)
  }, [d, f, sort])

  const open = useCallback(i => { const r = rows[i]; if (r) side.open(pmItem(r.id)) }, [rows, side])
  const [cur, setCur] = useListKeys(Math.min(rows.length, n), open)
  const counts = { plant: d.rows.filter(x => !x.rolling).length, rolling: d.rows.filter(x => x.rolling).length }

  // Monthly close share for the plant: closed of made, by the month the PM was made.
  const m = d.monthly.plant
  const share = m.gen.map((g, i) => (g ? m.closed[i] / g : null))
  const shareR = d.monthly.rolling.gen.map((g, i) => (g ? d.monthly.rolling.closed[i] / g : null))
  const from = Math.max(0, d.months.length - 24)

  return (
    <>
      <div className="lg-tiles">
        <div className="lg-tile"><b>{pct(s.plant.share)}</b><span>of plant PMs made in 12 months are closed</span><small>{num(s.plant.closed)} of {num(s.plant.gen)} · {num(s.plant.open)} open</small></div>
        <div className="lg-tile"><b>{pct(s.rolling.share)}</b><span>of rolling stock PMs made in 12 months are closed</span><small>{num(s.rolling.closed)} of {num(s.rolling.gen)} · {num(s.rolling.open)} open</small></div>
        <div className="lg-tile"><b>{pct(s.batch_share)}</b><span>of all PM closes were bulk closes</span><small>{num(s.batch_closes)} of {num(s.closes)} closes</small></div>
        <div className="lg-tile"><b>{num(s.open_total)}</b><span>PM orders open now</span><small>{num(s.open_rolling)} of them rolling stock</small></div>
      </div>

      <section className="lg-card">
        <div className="lg-card-h">
          <h2>Closed of made, by month made</h2>
          <span className="lg-sub">last 24 months · PMs made in the last weeks are still open, so the last month is low</span>
          <span className="lg-r"><How text={`For the PM orders made in each month: the share that is closed now. ${d.rules.lag}. A bulk close is ${d.rules.bulk}. A bulk close shows the order was closed. It does not show the work was done.`} /></span>
        </div>
        <LineChart x={d.months.slice(from)} label="Share of PMs closed by month made" yMax={1}
          series={[
            { key: 'plant', label: 'Plant', color: 'var(--s1)', values: share.slice(from) },
            { key: 'rolling', label: 'Rolling stock', color: 'var(--s2)', values: shareR.slice(from) },
          ]}
          fmtX={(v, long) => fmtMonth(v, !long)} fmtY={v => pct(v)} fmtAxis={v => pct(v)} height={200} />
      </section>

      <section className="lg-card">
        <div className="lg-card-h">
          <h2>PM schedules</h2>
          <span className="lg-sub">{num(rows.length)} shown of {num(d.rows.length)} · {s.interval_set} of {s.schedules} hold an interval, so the frequency comes from the name</span>
        </div>
        <div className="pl-toolbar">
          <div className="lg-chips" role="group" aria-label="Which PMs">
            {[['plant', `Plant ${counts.plant}`], ['rolling', `Rolling stock ${counts.rolling}`], ['all', 'All']].map(([k, l]) => (
              <button key={k} className="lg-chip" aria-pressed={f.who === k} onClick={() => setF({ who: k })}>{l}</button>
            ))}
          </div>
          <div className="lg-chips" role="group" aria-label="Follow-through">
            {[['all', 'Any'], ['behind', 'Under 80% closed'], ['none', 'None made in 12 months']].map(([k, l]) => (
              <button key={k} className="lg-chip" aria-pressed={f.due === k} onClick={() => setF({ due: k })}>{l}</button>
            ))}
          </div>
          <input className="lg-search" type="search" value={f.q} onChange={e => setF({ q: e.target.value })}
            placeholder="PM name, machine or frequency" aria-label="Search PMs" />
        </div>
        <div className="lg-scroll">
          <table className="lg-list">
            <thead>
              <tr>
                <Th k="name" sort={sort} onSort={setSort}>PM schedule</Th>
                <Th k="gen12" sort={sort} onSort={setSort} n title="PM orders made in the last 12 months">Made, 12 mo</Th>
                <Th k="close_share12" sort={sort} onSort={setSort} n title="Of those made in 12 months, the share closed now">Closed</Th>
                <Th k="open" sort={sort} onSort={setSort} n title="Open now, all time">Open now</Th>
                <Th k="lag" sort={sort} onSort={setSort} n title="Median days from made to closed">Days to close</Th>
                <Th k="bulk_share12" sort={sort} onSort={setSort} n title="Closes in 12 months that were bulk closes">Bulk closes</Th>
                <Th k="last_closed" sort={sort} onSort={setSort}>Last closed</Th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, n).map((r, i) => (
                <tr key={r.id} data-row={i} aria-selected={cur === i || side.top?.key === `pm:${r.id}`} onClick={() => { setCur(i); open(i) }}>
                  <td className="wrap">
                    <div className="lg-t1">{r.name}</div>
                    <div className="lg-t2"><span className="mono">{r.asset}</span> · {r.an} · {r.freq}</div>
                  </td>
                  <td className="n">{num(r.gen12)}</td>
                  <td className="n" style={{ whiteSpace: 'nowrap' }}>
                    {r.close_share12 != null && <Meter v={r.close_share12} color={r.close_share12 < 0.5 ? 'var(--act)' : r.close_share12 < 0.8 ? 'var(--s4)' : 'var(--s1)'} />}
                    {pct(r.close_share12)}
                  </td>
                  <td className="n">{num(r.open)}</td>
                  <td className="n">{r.lag != null ? `${r.lag} d` : '—'}</td>
                  <td className="n">{pct(r.bulk_share12)}</td>
                  <td className="lg-t2">{fmtDate(r.last_closed)}</td>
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
