import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useApi } from './api'
import { PAGE, PAGES, readUrl, writeUrl, fixView } from './nav'
import { useTheme } from './theme'
import { NavContext } from './navContext'
import { useSide } from './shell/SidePanel'
import Rail from './shell/Rail'
import PageHead from './shell/PageHead'
import Palette from './shell/Palette'
import { woItem, pmItem, partItem } from './panels'
import WeekPage from './pages/WeekPage'
import PmsPage from './pages/PmsPage'
import RepeatTab from './pages/RepeatTab'
import LifeTab from './pages/LifeTab'
import PatternsTab from './pages/PatternsTab'
import CausesTab from './pages/CausesTab'
import IntervalsTab from './pages/IntervalsTab'
import BacklogPage from './pages/BacklogPage'
import HealthPage from './pages/HealthPage'
import MachinePage from './pages/MachinePage'

const TITLE = { week: 'Week', pms: 'PM follow-through', failures: 'Failures', backlog: 'Backlog', more: 'More' }

export default function App() {
  const [ui, setUi] = useState(readUrl)
  const [themeMode, setThemeMode] = useTheme()
  const [palOpen, setPalOpen] = useState(false)
  const side = useSide()
  const meta = useApi('meta').data
  const pageRef = useRef(null)
  const pushed = useRef(false)

  // A page change gets a history entry and a scroll reset.
  const go = useCallback((next, { keepSide = false } = {}) => {
    if (!keepSide) side.close()
    setUi(prev => {
      const fixed = { ...prev, ...next, ...fixView(next.view ?? prev.view, next.sect ?? '') }
      if (fixed.view !== 'machine') fixed.asset = ''
      writeUrl(fixed, true)
      pushed.current = true
      return fixed
    })
    pageRef.current?.scrollTo?.(0, 0)
  }, [side])

  useEffect(() => {
    const onPop = () => { side.close(); setUi(readUrl()) }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [side])

  const openAsset = useCallback(asset => go({ view: 'machine', asset }), [go])
  // A work order goes on top of an open panel (Back returns), or opens one.
  const openWo = useCallback(wo => {
    const item = woItem(wo)
    if (side.stack.length) side.push(item)
    else side.open(item)
  }, [side])
  const nav = useMemo(() => ({ openAsset, openWo, go }), [openAsset, openWo, go])
  const goBack = useCallback(() => { if (pushed.current) window.history.back(); else go({ view: 'week' }) }, [go])

  // Keys: Ctrl K search, 1-5 pages.
  useEffect(() => {
    const onKey = e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalOpen(o => !o); return }
      const t = e.target
      if (e.ctrlKey || e.metaKey || e.altKey || palOpen) return
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      const p = PAGES.find(x => String(x.n) === e.key)
      if (p) { e.preventDefault(); go({ view: p.key, sect: '' }) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [palOpen, go])

  const page = PAGE[ui.view]
  let body
  if (ui.view === 'week') body = <WeekPage />
  else if (ui.view === 'pms') body = <PmsPage />
  else if (ui.view === 'backlog') body = <BacklogPage />
  else if (ui.view === 'more') body = <HealthPage />
  else if (ui.view === 'failures') {
    body = {
      repeat: <RepeatTab />, life: <LifeTab />, patterns: <PatternsTab />, causes: <CausesTab />, intervals: <IntervalsTab />,
    }[ui.sect]
  }

  return (
    <NavContext.Provider value={nav}>
      <div className="lg-app">
        <Rail view={ui.view} onPage={v => go({ view: v, sect: '' })} onSearch={() => setPalOpen(true)}
          themeMode={themeMode} onTheme={setThemeMode} meta={meta} />
        <div className="lg-main">
          <div className="lg-page" ref={pageRef}>
            {ui.view === 'machine' ? (
              <MachinePage key={ui.asset} asset={ui.asset} meta={meta} onBack={goBack} />
            ) : (
              <>
                <PageHead title={TITLE[ui.view]} meta={meta} />
                {page?.sects?.length > 1 && (
                  <div className="lg-tabs" role="tablist" aria-label={`${page.label} tabs`}>
                    {page.sects.map(s => (
                      <button key={s.key} role="tab" className="lg-tab" aria-selected={ui.sect === s.key}
                        onClick={() => go({ view: ui.view, sect: s.key })}>{s.label}</button>
                    ))}
                  </div>
                )}
                <div key={`${ui.view}|${ui.sect}`}>{body}</div>
              </>
            )}
          </div>
        </div>
        {palOpen && (
          <Palette onClose={() => setPalOpen(false)} onGo={g => go(g)} onAsset={openAsset}
            onWo={wo => side.open(woItem(wo))} onPm={h => side.open(pmItem(h.id))}
            onPart={h => side.open(partItem(h.kind, h.id))} />
        )}
      </div>
    </NavContext.Provider>
  )
}
