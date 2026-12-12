import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { STEP_BEATS, type Track } from '../model.ts'
import type { CoverStyle } from './cover-art.ts'
import { Artwork } from './Artwork.tsx'
import { getEngine } from './engine.ts'
import { t } from './i18n.ts'
import { useLocale } from './use-locale.ts'
import { Icon } from './icons.tsx'
import { getProjectStore, type SessionState } from './project-store.ts'
import { PianoRoll } from './PianoRoll.tsx'
import { Transport } from './Transport.tsx'
import { visualScore, type VisualMode } from './visual-score.ts'
import { createScene, RULER_HEIGHT } from './visual-scene.ts'

type View = 'edit' | VisualMode | 'artwork'
const views: View[] = ['edit', 'arrangement', 'orbit', 'landscape', 'artwork']

export function VisualWorkspace({ state, track, children }: {
  state: SessionState
  track: Track
  children: ReactNode
}): JSX.Element {
  const [view, setView] = useState<View>('edit')
  const [cover, setCover] = useState<CoverStyle>('record')
  const root = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const [native, setNative] = useState(false)
  const [fallback, setFallback] = useState(false)
  const expanded = native || fallback
  const aligned = !expanded && (view === 'arrangement' || view === 'landscape')
  useEffect(() => {
    if (fallback) dialog.current?.showModal()
  }, [fallback])
  useEffect(() => {
    const sync = () => setNative(document.fullscreenElement === root.current)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  const toggleScreen = async () => {
    if (fallback) return dialog.current?.close()
    try {
      if (native) await document.exitFullscreen()
      else if (!document.fullscreenEnabled) setFallback(true)
      else await root.current?.requestFullscreen()
    } catch {
      if (!native) setFallback(true)
    }
  }
  const screenLabel = t(expanded ? 'view.exit' : 'view.expand')
  const workspace = (
    <div ref={root} className="dsyn-editor dsyn-workspace">
      <div className="dsyn-views">
        <div role="group" aria-label={t('view.label')} className="dsyn-view-tabs">
          {views.map(id => (
            <button key={id} type="button" data-view={id} className="dsyn-btn is-quiet"
              aria-pressed={id === view} onClick={() => setView(id)}>
              {t(`view.${id}`)}
            </button>
          ))}
        </div>
        {expanded && <Transport variant="page" />}
        {(view !== 'edit' || expanded) && (
          <button type="button" className="dsyn-btn is-icon is-quiet" title={screenLabel}
            aria-label={screenLabel} onClick={() => { void toggleScreen() }}>
            <Icon name={expanded ? 'shrink' : 'expand'} />
          </button>
        )}
      </div>
      <div
        className={aligned ? 'dsyn-body is-timeline' : 'dsyn-body'}
        style={{ '--track-count': state.project.tracks.length, '--ruler-height': `${RULER_HEIGHT}px` } as CSSProperties}
      >
        {!expanded && view !== 'artwork' && (
          <aside aria-label={t('editor.tracksAria')} className="dsyn-tracks">{children}</aside>
        )}
        <PianoRoll track={track} bars={state.project.bars} visible={view === 'edit'} />
        {view === 'edit' ? null : view === 'artwork' ? <Artwork project={state.project} style={cover} setStyle={setCover} /> : (
          <LiveScore mode={view} state={state} aligned={aligned} edit={() => setView('edit')} />
        )}
      </div>
    </div>
  )
  return fallback ? (
    <dialog className="dsyn-screen" ref={dialog} aria-label={t('view.label')} onClose={() => setFallback(false)}>
      {workspace}
    </dialog>
  ) : workspace
}

function LiveScore({ mode, state, aligned, edit }: {
  mode: VisualMode
  state: SessionState
  aligned: boolean
  edit: () => void
}) {
  const locale = useLocale()
  const canvas = useRef<HTMLCanvasElement>(null)
  const slider = useRef<HTMLInputElement>(null)
  const scene = useRef<ReturnType<typeof createScene>>()
  const { project, selectedTrackId, playing, muted } = state
  const score = useMemo(() => visualScore(project), [project])
  const engine = getEngine()
  useEffect(() => {
    const node = canvas.current
    const position = slider.current
    const g = node?.getContext('2d')
    if (!node || !position || !g) return
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    let lastPaint = -Infinity
    const paint = () => {
      if (!scene.current) return
      const beat = engine.getCurrentBeat()
      position.valueAsNumber = Math.floor(beat / STEP_BEATS) * STEP_BEATS
      position.setAttribute('aria-valuetext', `${Math.floor(beat / 4) + 1}.${Math.floor(beat % 4) + 1}`)
      g.clearRect(0, 0, node.clientWidth, node.clientHeight)
      scene.current.paint(beat, playing && !muted)
    }
    const redraw = () => {
      if (!node.clientWidth || !node.clientHeight) return
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      node.width = Math.round(node.clientWidth * ratio)
      node.height = Math.round(node.clientHeight * ratio)
      g.setTransform(ratio, 0, 0, ratio, 0, 0)
      scene.current = createScene(g, score, mode, selectedTrackId, aligned)
      paint()
    }
    const animate = (now: number) => {
      if (now - lastPaint >= (reduced.matches ? 200 : 1000 / 30 - 1)) {
        paint()
        lastPaint = now
      }
      frame = requestAnimationFrame(animate)
    }
    redraw()
    const size = new ResizeObserver(() => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      if (node.width !== Math.round(node.clientWidth * ratio) || node.height !== Math.round(node.clientHeight * ratio)) redraw()
    })
    size.observe(node)
    const theme = new MutationObserver(redraw)
    for (const element of [document.documentElement, document.body]) {
      theme.observe(element, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] })
    }
    const dark = matchMedia('(prefers-color-scheme: dark)')
    dark.addEventListener('change', redraw)
    const unsubscribe = engine.onPositionChange(paint)
    if (playing) frame = requestAnimationFrame(animate)
    return () => {
      size.disconnect()
      theme.disconnect()
      dark.removeEventListener('change', redraw)
      unsubscribe()
      cancelAnimationFrame(frame)
      scene.current = undefined
    }
  }, [score, mode, selectedTrackId, playing, muted, engine, locale, aligned])

  const onClick = (event: MouseEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const hit = scene.current?.hit(event.clientX - rect.left, event.clientY - rect.top)
    if (hit?.beat !== undefined) engine.seekBeat(hit.beat)
    if (hit?.track !== undefined) {
      getProjectStore().selectTrack(score.tracks[hit.track].id)
      if (event.detail === 2) edit()
    }
  }
  const hint = t(`view.${mode}Hint`)
  return (
    <div className="dsyn-visual">
      <canvas ref={canvas} role="img" aria-label={t(`view.${mode}`) + ' · ' + hint} onClick={onClick} />
      <div className="dsyn-visual-footer">
        <input ref={slider} type="range" min={0} max={score.beats - STEP_BEATS} step={STEP_BEATS}
          defaultValue={0} aria-label={t('transport.positionAria')} onChange={event => engine.seekBeat(event.target.valueAsNumber)} />
        <div className="dsyn-view-hint">{hint}</div>
      </div>
    </div>
  )
}
