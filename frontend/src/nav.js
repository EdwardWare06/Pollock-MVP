/**
 * The pages of the Pollock dashboard. Only the views the plant asked for:
 * Week, PMs (PM follow-through), Failures (Repeat problems, Component life,
 * Chain/Belt patterns, Causes, Intervals by location), Backlog, More (Data
 * health), and one machine page.
 */
export const PAGES = [
  { key: 'week', label: 'Week', n: 1, icon: 'week' },
  { key: 'pms', label: 'PMs', n: 2, icon: 'pm' },
  {
    key: 'failures', label: 'Failures', n: 3, icon: 'fail',
    sects: [
      { key: 'repeat', label: 'Repeat problems' },
      { key: 'life', label: 'Component life' },
      { key: 'patterns', label: 'Chain/Belt patterns' },
      { key: 'causes', label: 'Causes' },
      { key: 'intervals', label: 'Intervals by location' },
    ],
  },
  { key: 'backlog', label: 'Backlog', n: 4, icon: 'backlog' },
  { key: 'more', label: 'More', n: 5, icon: 'more', sects: [{ key: 'health', label: 'Data health' }] },
]

export const PAGE = Object.fromEntries(PAGES.map(p => [p.key, p]))

export function fixView(view, sect) {
  if (view === 'machine') return { view, sect: '' }
  const p = PAGE[view] || PAGE.week
  const s = p.sects ? (p.sects.some(x => x.key === sect) ? sect : p.sects[0].key) : ''
  return { view: p.key, sect: s }
}

/** Page state in the URL: ?view=&sect=&asset= . */
export function readUrl() {
  const q = new URLSearchParams(window.location.search)
  const { view, sect } = fixView(q.get('view') || 'week', q.get('sect') || '')
  return { view, sect, asset: q.get('asset') || '' }
}

/**
 * Write the page state. A page change drops the old page's filters
 * (`prefix.key` params) and makes a history entry.
 */
export function writeUrl(s, push) {
  const q = push ? new URLSearchParams() : new URLSearchParams(window.location.search)
  for (const k of ['view', 'sect', 'asset']) q.delete(k)
  if (s.view !== 'week') q.set('view', s.view)
  if (s.sect && PAGE[s.view]?.sects?.[0]?.key !== s.sect) q.set('sect', s.sect)
  if (s.view === 'machine' && s.asset) q.set('asset', s.asset)
  const url = `${window.location.pathname}${q.toString() ? `?${q}` : ''}`
  if (url === `${window.location.pathname}${window.location.search}`) return
  if (push) window.history.pushState(null, '', url)
  else window.history.replaceState(null, '', url)
}

/** A page's filters live in the URL as `prefix.key`, so a link keeps them. */
export function readFilters(prefix, defaults) {
  const q = new URLSearchParams(window.location.search)
  const out = { ...defaults }
  for (const k of Object.keys(defaults)) {
    const v = q.get(`${prefix}.${k}`)
    if (v != null) out[k] = typeof defaults[k] === 'boolean' ? v === '1' : v
  }
  return out
}

export function writeFilters(prefix, defaults, values) {
  const q = new URLSearchParams(window.location.search)
  for (const k of Object.keys(defaults)) {
    const v = values[k]
    const def = defaults[k]
    if (v === def || v === '' || v == null) q.delete(`${prefix}.${k}`)
    else q.set(`${prefix}.${k}`, typeof def === 'boolean' ? (v ? '1' : '0') : v)
  }
  window.history.replaceState(null, '', `${window.location.pathname}${q.toString() ? `?${q}` : ''}`)
}
