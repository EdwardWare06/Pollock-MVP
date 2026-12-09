/** Small text helpers used by every page. */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** 2026-08-25 -> Aug 25, 2026 */
export function fmtDate(iso) {
  if (!iso) return '—'
  const [y, m, d] = String(iso).split('-')
  if (!d) return `${MONTHS[parseInt(m, 10) - 1]} ${y}`
  return `${MONTHS[parseInt(m, 10) - 1]} ${parseInt(d, 10)}, ${y}`
}

/** 2026-08 -> Aug 2026; short = Aug ’26 */
export function fmtMonth(ym, short = false) {
  if (!ym) return ''
  const [y, m] = ym.split('-')
  return short ? `${MONTHS[parseInt(m, 10) - 1]} ’${y.slice(2)}` : `${MONTHS[parseInt(m, 10) - 1]} ${y}`
}

export const num = v => (v == null ? '—' : Number(v).toLocaleString('en-US'))
export const pct = (v, d = 0) => (v == null ? '—' : `${(v * 100).toFixed(d)}%`)
export const money = v => (v == null ? '—' : `$${Math.round(v).toLocaleString('en-US')}`)
export const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`

/** Days as plain text: "12 d", or years for long spans. */
export function days(v) {
  if (v == null) return '—'
  if (Math.abs(v) >= 730) return `${(v / 365).toFixed(1)} yr`
  return `${Math.round(v)} d`
}

/** Text for the state token. `ok` on a repeat group means it went quiet. */
export const STATE_LABEL = { act: 'Act now', watch: 'Watch', plan: 'Plan', ok: 'Stopped' }

/** One word with a capital first letter. */
export const cap = t => (t ? t.charAt(0).toUpperCase() + t.slice(1) : '')
