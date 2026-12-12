import { useEffect, useRef, useState } from 'react'
import { coverPainter, drawCover, type CoverStyle } from './cover-art.ts'
import { recordCover, videoFormat } from './cover-video.ts'
import { getEngine } from './engine.ts'
import { useProject } from './use-project.ts'
import type { Project } from '../model.ts'
import { downloadFile, safeFileName } from './download.ts'
import { t } from './i18n.ts'
import { Icon } from './icons.tsx'

export function Thumbnail({ seed, bpm, tracks }: { seed: number; bpm: number; tracks: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => { if (ref.current) drawCover(ref.current, seed, bpm, tracks) }, [seed, bpm, tracks])
  return <canvas ref={ref} aria-hidden="true" width={96} height={96} className="dsyn-thumbnail" />
}

const styles: CoverStyle[] = ['record', 'particles', 'terminal']

export function Artwork({ project, style, setStyle }: {
  project: Project
  style: CoverStyle
  setStyle: (next: CoverStyle) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const recording = useRef<AbortController>()
  const [failed, setFailed] = useState(false)
  const [seconds, setSeconds] = useState<15 | 30>(15)
  const [elapsed, setElapsed] = useState<number | null>(null)
  const { playing, muted, masterVolume } = useProject()
  const busy = elapsed !== null
  const supported = videoFormat()
  const engine = getEngine()
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const paint = coverPainter(canvas, project, style)
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    let last = -Infinity
    const update = (now: number) => {
      const live = !muted && masterVolume > 0 && !reduced.matches
      if (now - last >= 40) {
        const beat = live ? engine.getCurrentBeat() : 0
        paint(beat, live && (playing || beat > 0))
        last = now
      }
      if (live && playing) frame = requestAnimationFrame(update)
    }
    const refresh = () => {
      cancelAnimationFrame(frame)
      last = -Infinity
      update(performance.now())
    }
    refresh()
    const unsubscribe = engine.onPositionChange(refresh)
    reduced.addEventListener('change', refresh)
    return () => {
      unsubscribe()
      reduced.removeEventListener('change', refresh)
      cancelAnimationFrame(frame)
    }
  }, [project, style, engine, playing, muted, masterVolume])
  useEffect(() => {
    setFailed(false)
    setElapsed(null)
    return () => {
      recording.current?.abort()
      recording.current = undefined
    }
  }, [project.id, style])

  const save = () => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1600
    // Keep the original static record reproducible. Other styles capture the displayed beat.
    const beat = style === 'record' || muted || !masterVolume || matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 0 : engine.getCurrentBeat()
    coverPainter(canvas, project, style)(beat, false)
    canvas.toBlob(blob => {
      setFailed(!blob)
      if (blob) downloadFile(blob, 'image/png', `${safeFileName(project.name)}.png`)
    }, 'image/png')
  }
  const video = async () => {
    if (recording.current) {
      recording.current.abort()
      return
    }
    setFailed(false)
    setElapsed(0)
    const controller = new AbortController()
    recording.current = controller
    const onVisibility = () => {
      if (document.hidden) controller.abort()
    }
    document.addEventListener('visibilitychange', onVisibility)
    try {
      const blob = await recordCover(project, style, seconds, controller.signal, setElapsed)
      if (!controller.signal.aborted) {
        const extension = blob.type === 'video/mp4' ? 'mp4' : 'webm'
        downloadFile(blob, blob.type, `${safeFileName(project.name)}-${style}-${seconds}s.${extension}`)
      }
    } catch {
      if (!controller.signal.aborted) setFailed(true)
    } finally {
      document.removeEventListener('visibilitychange', onVisibility)
      if (recording.current === controller) {
        recording.current = undefined
        setElapsed(null)
      }
    }
  }
  return (
    <div className="dsyn-artwork">
      <div className="dsyn-sleeve">
        <canvas width={1080} height={1080} ref={ref} role="img"
          aria-label={t('view.cover', { name: project.name }) + ' · ' + t(`cover.${style}`)} />
      </div>
      <div className="dsyn-cover-tools">
        <div className="dsyn-seg" role="group" aria-label={t('cover.style')}>
          {styles.map(id => (
            <button type="button" key={id} disabled={busy} data-cover={id}
              aria-pressed={style === id} onClick={() => setStyle(id)}>{t(`cover.${id}`)}</button>
          ))}
        </div>
        <button type="button" onClick={save} className="dsyn-btn" title="1600 × 1600">
          <Icon name="download" /> {t('view.download')}
        </button>
        <div className="dsyn-line">
          <select className="dsyn-field" aria-label={t('cover.duration')} value={seconds} disabled={busy || !supported}
            onChange={e => setSeconds(e.target.value === '30' ? 30 : 15)}>
            <option value="15">15 s</option><option value="30">30 s</option>
          </select>
          <button type="button" onClick={() => { void video() }} className="dsyn-btn"
            disabled={!supported} data-video={busy ? 'busy' : 'ready'} title={t('cover.videoHint')}>
            {busy ? `${t('cover.cancel')} · ${elapsed}/${seconds} s` : t('cover.video')}
          </button>
        </div>
      </div>
      {busy && <span role="status" className="dsyn-caption">{t('cover.recording')}</span>}
      {!supported && <span className="dsyn-caption">{t('cover.unsupported')}</span>}
      {failed && <div role="alert">{t('view.exportError')}</div>}
    </div>
  )
}
