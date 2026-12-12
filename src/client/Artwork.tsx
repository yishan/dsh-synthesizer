import { useEffect, useRef, useState } from 'react'
import { artworkSeed } from '../artwork.ts'
import type { Project } from '../model.ts'
import { downloadFile, safeFileName } from './download.ts'
import { t } from './i18n.ts'
import { Icon } from './icons.tsx'

const palettes = [
  ['#171d30', '#ff6647', '#f3daa3', '#749ce0'],
  ['#122623', '#c4f687', '#6bc7ad', '#ff9666'],
  ['#f2e9d6', '#0c3e80', '#4691b9', '#d94b23'],
  ['#251a2a', '#ffa098', '#bd89ed', '#fdcc67'],
  ['#f2c057', '#232128', '#b13b29', '#fff1cc'],
  ['#111317', '#e8eddf', '#71888f', '#d6ff67'],
]

/** A family of nested, phase-shifted record grooves, drawn in a 1000-unit square. */
function drawCover(canvas: HTMLCanvasElement, seed: number, bpm: number, tracks: number) {
  const g = canvas.getContext('2d')
  if (!g) return
  const [paper, first, second, accent] = palettes[seed % palettes.length]
  const tau = Math.PI * 2
  const lobes = 2 + (seed >>> 8) % 6
  const drift = ((seed >>> 12) % 9 - 4) * 0.28
  const phase = (seed >>> 18) / 16384 * tau
  const rings = 38 + Math.round(bpm / 5)
  const resolution = canvas.width < 128 ? 90 : 520
  const scale = canvas.width / 1000
  g.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2)
  g.fillStyle = paper
  g.fillRect(-500, -500, 1000, 1000)
  g.rotate(phase)
  for (let i = 0; i < rings; i++) {
    const u = i / (rings - 1)
    g.beginPath()
    for (let j = 0; j < resolution; j++) {
      const a = j / resolution * tau
      const wave = Math.sin(lobes * a + drift * u * 4) * 0.15 + Math.cos((tracks + 1) * a - phase - u * 3) * 0.055
      const r = (67 + 331 * u) * (1 + wave)
      const x = Math.cos(a) * r + 60 * (1 - u) * Math.sin(u * 5 + phase)
      const y = Math.sin(a) * r + 50 * (1 - u) * Math.cos(u * 5 + phase)
      g.lineTo(x, y)
    }
    g.closePath()
    g.lineWidth = 2.6 + 1.35 * Math.sin(3 * tau * u + phase)
    g.strokeStyle = u < 0.22 ? accent : u < 0.52 ? second : first
    g.stroke()
  }
  g.beginPath()
  g.arc(60 * Math.sin(phase), 50 * Math.cos(phase), 38, 0, tau)
  g.arc(60 * Math.sin(phase), 50 * Math.cos(phase), 7, 0, tau)
  g.fillStyle = accent
  g.fill('evenodd')
}

export function Thumbnail({ seed, bpm, tracks }: { seed: number; bpm: number; tracks: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => { if (ref.current) drawCover(ref.current, seed, bpm, tracks) }, [seed, bpm, tracks])
  return <canvas ref={ref} aria-hidden="true" width={96} height={96} className="dsyn-thumbnail" />
}

export function Artwork({ project }: { project: Project }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
    if (ref.current) drawCover(ref.current, artworkSeed(project), project.bpm, project.tracks.length)
  }, [project])
  const save = () => {
    ref.current?.toBlob(blob => {
      setFailed(!blob)
      if (blob) downloadFile(blob, 'image/png', `${safeFileName(project.name)}.png`)
    }, 'image/png')
  }
  return (
    <div className="dsyn-artwork">
      <div className="dsyn-sleeve">
        <canvas width={1600} height={1600} ref={ref} role="img" aria-label={t('view.cover', { name: project.name })} />
      </div>
      <button type="button" onClick={save} className="dsyn-btn">
        <Icon name="download" /> {t('view.download')} · 1600 × 1600
      </button>
      {failed && <div role="alert">{t('view.exportError')}</div>}
    </div>
  )
}
