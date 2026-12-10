/**
 * The charts. Plain SVG, one y-axis each, thin marks, a recessive grid, and
 * a hover tooltip on every chart. Series colors come from dial.css
 * (--s1..--s8: gray steps, fixed order, never orange). Text uses the ink colors only.
 */
import { useLayoutEffect, useMemo, useRef, useState } from 'react'

function useWidth() {
  const ref = useRef(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const ro = new ResizeObserver(e => setW(Math.floor(e[0].contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

function niceMax(v) {
  if (v <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(v))
  const n = v / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p
}
const ticks = (max, n = 4) => Array.from({ length: n + 1 }, (_, i) => (max * i) / n)
const fmtTick = v => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(v % 1000 ? 1 : 0)}k` : `${Math.round(v * 100) / 100}`)

function Tip({ x, y, w, children }) {
  if (x == null) return null
  const left = Math.min(Math.max(x + 12, 0), Math.max(0, w - 220))
  return <div className="pl-tip" style={{ left, top: Math.max(0, y - 10) }} role="status">{children}</div>
}

export function Legend({ series }) {
  if (!series || series.length < 2) return null
  return (
    <div className="pl-legend">
      {series.map(s => (
        <span key={s.key}><i style={{ background: s.color }} aria-hidden="true" />{s.label}</span>
      ))}
    </div>
  )
}

/**
 * Lines over a shared x axis. series: [{ key, label, color, values }].
 * fmtX(label) for the axis and tooltip, fmtY(v) for values.
 */
export function LineChart({ x, series, height = 220, fmtX = v => v, fmtY = v => v, yMax, label, every, fmtAxis = fmtTick }) {
  const [ref, w] = useWidth()
  const [hi, setHi] = useState(null)
  const pad = { l: 44, r: 14, t: 12, b: 28 }
  const max = yMax ?? niceMax(Math.max(1, ...series.flatMap(s => s.values.filter(v => v != null))))
  const iw = Math.max(10, w - pad.l - pad.r)
  const ih = height - pad.t - pad.b
  const X = i => pad.l + (x.length <= 1 ? iw / 2 : (i / (x.length - 1)) * iw)
  const Y = v => pad.t + ih - (v / max) * ih
  const step = every || Math.max(1, Math.ceil(x.length / Math.max(2, Math.floor(iw / 70))))
  const onMove = e => {
    const r = e.currentTarget.getBoundingClientRect()
    const i = Math.round(((e.clientX - r.left - pad.l) / iw) * (x.length - 1))
    setHi(Math.max(0, Math.min(x.length - 1, i)))
  }
  return (
    <div className="pl-chart" ref={ref}>
      <Legend series={series} />
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label={label} onMouseMove={onMove} onMouseLeave={() => setHi(null)}>
          {ticks(max).map(t => (
            <g key={t}>
              <line x1={pad.l} x2={w - pad.r} y1={Y(t)} y2={Y(t)} className="pl-grid" />
              <text x={pad.l - 6} y={Y(t) + 4} textAnchor="end" className="pl-axis">{fmtAxis(t)}</text>
            </g>
          ))}
          {x.map((v, i) => ((i % step === 0 && (x.length - 1 - i) >= step * 1.2) || i === x.length - 1) && (
            <text key={i} x={X(i)} y={height - 8} textAnchor={i === 0 ? 'start' : i === x.length - 1 ? 'end' : 'middle'} className="pl-axis">{fmtX(v)}</text>
          ))}
          {series.map(s => {
            let d = ''
            s.values.forEach((v, i) => { if (v != null) d += `${d && s.values[i - 1] != null ? 'L' : 'M'}${X(i)},${Y(v)}` })
            return <path key={s.key} d={d} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" />
          })}
          {hi != null && (
            <g>
              <line x1={X(hi)} x2={X(hi)} y1={pad.t} y2={pad.t + ih} className="pl-cross" />
              {series.map(s => s.values[hi] != null && (
                <circle key={s.key} cx={X(hi)} cy={Y(s.values[hi])} r="4" fill={s.color} stroke="var(--panel)" strokeWidth="2" />
              ))}
            </g>
          )}
        </svg>
      )}
      {hi != null && (
        <Tip x={X(hi)} y={pad.t + 20} w={w}>
          <b>{fmtX(x[hi], true)}</b>
          {series.map(s => (
            <div key={s.key}><i style={{ background: s.color }} />{s.label}: <b>{s.values[hi] == null ? '—' : fmtY(s.values[hi])}</b></div>
          ))}
        </Tip>
      )}
    </div>
  )
}

/** Vertical bars, one series. Rounded top, 2px gap between bars. */
export function BarChart({ x, values, height = 180, color = 'var(--s1)', fmtX = v => v, fmtY = v => v, label, name = 'Count' }) {
  const [ref, w] = useWidth()
  const [hi, setHi] = useState(null)
  const pad = { l: 40, r: 8, t: 10, b: 26 }
  const max = niceMax(Math.max(1, ...values))
  const iw = Math.max(10, w - pad.l - pad.r)
  const ih = height - pad.t - pad.b
  const bw = iw / Math.max(1, values.length)
  const Y = v => pad.t + ih - (v / max) * ih
  const step = Math.max(1, Math.ceil(values.length / Math.max(2, Math.floor(iw / 64))))
  return (
    <div className="pl-chart" ref={ref}>
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label={label} onMouseLeave={() => setHi(null)}>
          {ticks(max).map(t => (
            <g key={t}>
              <line x1={pad.l} x2={w - pad.r} y1={Y(t)} y2={Y(t)} className="pl-grid" />
              <text x={pad.l - 6} y={Y(t) + 4} textAnchor="end" className="pl-axis">{fmtTick(t)}</text>
            </g>
          ))}
          {values.map((v, i) => {
            const x0 = pad.l + i * bw + 1
            const bwi = Math.max(1, bw - 2)
            const h = Math.max(0, pad.t + ih - Y(v))
            const r = Math.min(4, bwi / 2, h)
            const y0 = pad.t + ih - h
            return (
              <g key={i} onMouseEnter={() => setHi(i)}>
                <rect x={pad.l + i * bw} y={pad.t} width={bw} height={ih} fill="transparent" />
                {h > 0 && (
                  <path d={`M${x0},${y0 + h}V${y0 + r}Q${x0},${y0} ${x0 + r},${y0}H${x0 + bwi - r}Q${x0 + bwi},${y0} ${x0 + bwi},${y0 + r}V${y0 + h}Z`}
                    fill={color} opacity={hi == null || hi === i ? 1 : 0.55} />
                )}
              </g>
            )
          })}
          {x.map((v, i) => (i % step === 0) && (
            <text key={i} x={pad.l + i * bw + bw / 2} y={height - 8} textAnchor="middle" className="pl-axis">{fmtX(v)}</text>
          ))}
        </svg>
      )}
      {hi != null && (
        <Tip x={pad.l + hi * bw + bw / 2} y={Y(values[hi])} w={w}>
          <b>{fmtX(x[hi], true)}</b>
          <div>{name}: <b>{fmtY(values[hi])}</b></div>
        </Tip>
      )}
    </div>
  )
}

/**
 * Horizontal stacked bars. rows: [{ label, values: { key: n } }];
 * series: [{ key, label, color }]. 2px surface gap between segments.
 */
export function StackBars({ rows, series, label, fmtY = v => v.toLocaleString('en-US') }) {
  const [ref, w] = useWidth()
  const [hi, setHi] = useState(null)
  const lw = 110
  const rh = 26
  const max = Math.max(1, ...rows.map(r => series.reduce((a, s) => a + (r.values[s.key] || 0), 0)))
  const iw = Math.max(10, w - lw - 60)
  return (
    <div className="pl-chart" ref={ref}>
      <Legend series={series} />
      {w > 0 && (
        <svg width={w} height={rows.length * rh + 4} role="img" aria-label={label} onMouseLeave={() => setHi(null)}>
          {rows.map((r, i) => {
            let x = lw
            const total = series.reduce((a, s) => a + (r.values[s.key] || 0), 0)
            return (
              <g key={r.label} transform={`translate(0, ${i * rh})`} onMouseEnter={() => setHi(i)}>
                <rect x="0" y="0" width={w} height={rh} fill="transparent" />
                <text x={lw - 8} y={rh / 2 + 4} textAnchor="end" className="pl-axis pl-axis-strong">{r.label}</text>
                {series.map(s => {
                  const v = r.values[s.key] || 0
                  const bw = (v / max) * iw
                  const el = bw > 0 ? <rect key={s.key} x={x} y={5} width={Math.max(1, bw - 2)} height={rh - 10} rx="2" fill={s.color} opacity={hi == null || hi === i ? 1 : 0.6} /> : null
                  x += bw
                  return el
                })}
                <text x={x + 6} y={rh / 2 + 4} className="pl-axis">{fmtY(total)}</text>
              </g>
            )
          })}
        </svg>
      )}
      {hi != null && (
        <Tip x={lw + 40} y={hi * rh + 50} w={w}>
          <b>{rows[hi].label}</b>
          {series.map(s => <div key={s.key}><i style={{ background: s.color }} />{s.label}: <b>{fmtY(rows[hi].values[s.key] || 0)}</b></div>)}
        </Tip>
      )}
    </div>
  )
}

/**
 * Life curve: share of past runs still going on each day after a change
 * (a step line from the history). Marks the age today and the median life.
 */
export function LifeCurve({ curve, age, medianLife, noun = 'part', height = 230 }) {
  const [ref, w] = useWidth()
  const [hi, setHi] = useState(null)
  const pad = { l: 44, r: 16, t: 30, b: 30 }
  const last = curve[curve.length - 1]?.day || 1
  const tmax = niceMax(Math.max(last, age || 0, medianLife || 0) * 1.05)
  const iw = Math.max(10, w - pad.l - pad.r)
  const ih = height - pad.t - pad.b
  const X = d => pad.l + (d / tmax) * iw
  const Y = s => pad.t + ih - s * ih
  const sAt = d => { let s = 1; for (const p of curve) { if (p.day <= d) s = p.s; else break } return s }
  const path = useMemo(() => {
    let d = `M${X(0)},${Y(1)}`
    let prev = 1
    for (const p of curve) { d += `H${X(p.day)}`; if (p.s !== prev) d += `V${Y(p.s)}`; prev = p.s }
    return d
  }, [curve, w, tmax]) // eslint-disable-line react-hooks/exhaustive-deps
  const onMove = e => {
    const r = e.currentTarget.getBoundingClientRect()
    const d = Math.round(((e.clientX - r.left - pad.l) / iw) * tmax)
    setHi(Math.max(0, Math.min(tmax, d)))
  }
  const xt = ticks(tmax, 4)
  return (
    <div className="pl-chart" ref={ref}>
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label={`Life curve of this ${noun}`} onMouseMove={onMove} onMouseLeave={() => setHi(null)}>
          {[0, 0.25, 0.5, 0.75, 1].map(t => (
            <g key={t}>
              <line x1={pad.l} x2={w - pad.r} y1={Y(t)} y2={Y(t)} className="pl-grid" />
              <text x={pad.l - 6} y={Y(t) + 4} textAnchor="end" className="pl-axis">{t * 100}%</text>
            </g>
          ))}
          {xt.map(t => <text key={t} x={X(t)} y={height - 10} textAnchor="middle" className="pl-axis">{Math.round(t)} d</text>)}
          {medianLife != null && (
            <g>
              <line x1={X(medianLife)} x2={X(medianLife)} y1={pad.t} y2={pad.t + ih} className="pl-ref" />
              <text x={X(medianLife) + (X(medianLife) > w - 130 ? -4 : 4)} y={pad.t - 6} textAnchor={X(medianLife) > w - 130 ? 'end' : 'start'} className="pl-axis">usual life {Math.round(medianLife)} d</text>
            </g>
          )}
          <path d={path} fill="none" stroke="var(--s1)" strokeWidth="2" />
          {age != null && (
            <g>
              <line x1={X(age)} x2={X(age)} y1={pad.t} y2={pad.t + ih} stroke="var(--ink-2)" strokeWidth="1.5" />
              <circle cx={X(age)} cy={Y(sAt(age))} r="4.5" fill="var(--ink)" stroke="var(--panel)" strokeWidth="2" />
              <text x={X(age) + (X(age) > w - 120 ? -6 : 6)} y={pad.t + ih - 8} textAnchor={X(age) > w - 120 ? 'end' : 'start'} className="pl-axis pl-axis-strong">today: {age} d</text>
            </g>
          )}
          {hi != null && <line x1={X(hi)} x2={X(hi)} y1={pad.t} y2={pad.t + ih} className="pl-cross" />}
          <text x={w - pad.r} y={12} textAnchor="end" className="pl-axis">share of past runs still going</text>
        </svg>
      )}
      {hi != null && (
        <Tip x={X(hi)} y={pad.t + 30} w={w}>
          <b>Day {hi} after a change</b>
          <div>{Math.round(sAt(hi) * 100)}% of past runs were still going</div>
        </Tip>
      )}
    </div>
  )
}

/** Dots on a time line: one dot per date. For "when did it happen again". */
export function DateStrip({ dates, from, to, height = 46 }) {
  const [ref, w] = useWidth()
  const [hi, setHi] = useState(null)
  const t0 = new Date(`${from}T00:00:00Z`).getTime()
  const t1 = new Date(`${to}T00:00:00Z`).getTime()
  const X = d => 12 + ((new Date(`${d}T00:00:00Z`).getTime() - t0) / Math.max(1, t1 - t0)) * (w - 24)
  return (
    <div className="pl-chart" ref={ref}>
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label="Dates of each repeat" onMouseLeave={() => setHi(null)}>
          <line x1="12" x2={w - 12} y1="18" y2="18" className="pl-grid" />
          {dates.map((d, i) => (
            <circle key={`${d}${i}`} cx={X(d)} cy="18" r={hi === i ? 6 : 4.5} fill="var(--s1)" stroke="var(--panel)" strokeWidth="2"
              onMouseEnter={() => setHi(i)} />
          ))}
          <text x="12" y={height - 4} className="pl-axis">{from}</text>
          <text x={w - 12} y={height - 4} textAnchor="end" className="pl-axis">{to}</text>
        </svg>
      )}
      {hi != null && <Tip x={X(dates[hi])} y={0} w={w}><b>{dates[hi]}</b></Tip>}
    </div>
  )
}

/**
 * Two-column flow: groups on the left, causes on the right, band width =
 * work orders. nodes [{ id, label, side }], links [{ source, target, value }].
 */
export function Sankey({ nodes, links, height = 420, onGroup }) {
  const [ref, w] = useWidth()
  const [hi, setHi] = useState(null)
  const left = nodes.map((n, i) => ({ ...n, i })).filter(n => n.side === 'component')
  const right = nodes.map((n, i) => ({ ...n, i })).filter(n => n.side === 'cause')
  const tot = i => links.filter(l => l.source === i || l.target === i).reduce((a, l) => a + l.value, 0)
  const gap = 8
  const pad = 6
  const layout = (col, x) => {
    const sum = col.reduce((a, n) => a + tot(n.i), 0)
    const k = (height - pad * 2 - gap * (col.length - 1)) / Math.max(1, sum)
    let y = pad
    return Object.fromEntries(col.map(n => { const h = tot(n.i) * k; const o = [n.i, { x, y, h, k }]; y += h + gap; return o }))
  }
  const nw = 10
  const lw = Math.min(220, w * 0.3)
  const rw = Math.min(170, w * 0.25)
  const L = layout(left, lw)
  const R = layout(right, w - rw - nw)
  const causeColor = Object.fromEntries(right.map((n, j) => [n.i, `var(--s${(j % 8) + 1})`]))
  // Each band starts and ends in the order of the node at its other end,
  // so bands do not cross inside a node.
  const startY = {}; const endY = {}
  if (w > 0) {
    const ok = links.map((l, j) => ({ l, j })).filter(({ l }) => L[l.source] && R[l.target])
    const off = {}
    for (const { l, j } of [...ok].sort((p, q) => R[p.l.target].y - R[q.l.target].y)) {
      const a = L[l.source]; startY[j] = a.y + (off[l.source] || 0); off[l.source] = (off[l.source] || 0) + l.value * a.k
    }
    const offB = {}
    for (const { l, j } of [...ok].sort((p, q) => L[p.l.source].y - L[q.l.source].y)) {
      const b = R[l.target]; endY[j] = b.y + (offB[l.target] || 0); offB[l.target] = (offB[l.target] || 0) + l.value * b.k
    }
  }
  const bands = w > 0 ? links.map((l, j) => {
    const a = L[l.source]; const b = R[l.target]
    if (!a || !b) return null
    const ha = l.value * a.k; const hb = l.value * b.k
    const ya = startY[j]; const yb = endY[j]
    const x0 = a.x + nw; const x1 = b.x; const mx = (x0 + x1) / 2
    return { j, l, d: `M${x0},${ya}C${mx},${ya} ${mx},${yb} ${x1},${yb}V${yb + hb}C${mx},${yb + hb} ${mx},${ya + ha} ${x0},${ya + ha}Z` }
  }).filter(Boolean) : []
  const on = b => hi == null || hi.link === b.j || hi.node === b.l.source || hi.node === b.l.target
  return (
    <div className="pl-chart" ref={ref}>
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label="Root cause map" onMouseLeave={() => setHi(null)}>
          {bands.map(b => (
            <path key={b.j} d={b.d} fill={causeColor[b.l.target]} opacity={on(b) ? 0.42 : 0.1}
              onMouseEnter={() => setHi({ link: b.j })} />
          ))}
          {left.map(n => (
            <g key={n.i} onMouseEnter={() => setHi({ node: n.i })} style={{ cursor: onGroup ? 'pointer' : undefined }} onClick={() => onGroup?.(n.id)}>
              <rect x={L[n.i].x} y={L[n.i].y} width={nw} height={Math.max(2, L[n.i].h)} rx="2" fill="var(--ink-2)" />
              <text x={L[n.i].x - 8} y={L[n.i].y + L[n.i].h / 2 + 4} textAnchor="end" className="pl-axis pl-axis-strong">{n.label}</text>
            </g>
          ))}
          {right.map(n => (
            <g key={n.i} onMouseEnter={() => setHi({ node: n.i })}>
              <rect x={R[n.i].x} y={R[n.i].y} width={nw} height={Math.max(2, R[n.i].h)} rx="2" fill={causeColor[n.i]} />
              <text x={R[n.i].x + nw + 8} y={R[n.i].y + R[n.i].h / 2 + 4} className="pl-axis pl-axis-strong">{n.label}</text>
            </g>
          ))}
        </svg>
      )}
      {hi?.link != null && (() => {
        const l = links[hi.link]
        return (
          <Tip x={w / 2 - 100} y={height / 2 - 40} w={w}>
            <b>{nodes[l.source].label} → {nodes[l.target].label}</b>
            <div>{l.value} work orders</div>
            <div>{l.text} name it in the group’s own text</div>
            <div>{l.near} name it on a nearby order</div>
          </Tip>
        )
      })()}
      {hi?.node != null && (
        <Tip x={w / 2 - 100} y={height / 2 - 40} w={w}>
          <b>{nodes[hi.node].label}</b>
          <div>{tot(hi.node)} work orders in the map</div>
        </Tip>
      )}
    </div>
  )
}

/** A thin share meter (0 to 1) for table cells. */
export function Meter({ v, color = 'var(--s1)', title }) {
  return (
    <span className="pl-meter" title={title} aria-hidden="true">
      <i style={{ width: `${Math.max(0, Math.min(1, v || 0)) * 100}%`, background: color }} />
    </span>
  )
}
