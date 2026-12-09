/**
 * The top of every page: the title, then one thin line that says where the
 * numbers come from. Pollock data is a file export, so the line says the
 * date of the newest order in it, plainly.
 */
import { fmtDate, num } from '../fmt'

export default function PageHead({ title, sub, meta, right }) {
  return (
    <>
      <div className="lg-head">
        <h1 className="lg-title">{title}</h1>
        {right && <div className="lg-head-r">{right}</div>}
      </div>
      <div className="lg-line">
        <span>{sub || 'Pollock Plywood Plant · all areas'}</span>
        {meta && (
          <span className="lg-line-fresh" title={`${meta.notes?.join(' ') || ''}\nFile: ${meta.dump}`}>
            <span className="lg-dot idle" aria-hidden="true" />
            Data up to <b>{fmtDate(meta.as_of)}</b>
            <span>· last Pollock export · {num(meta.orders)} work orders</span>
          </span>
        )}
      </div>
    </>
  )
}
