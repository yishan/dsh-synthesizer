import { useRef, type PointerEvent } from 'react'
import type { SynthPatch } from '../model.ts'
import { t } from './i18n.ts'

type Kind = 'env' | 'filter' | 'lfo'
type Point = [number, number]
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const normalized = (value: number, max: number) => Math.sqrt(clamp(value / max, 0, 1))
const seconds = (x: number, start: number, min: number, max: number) =>
  Math.max(min, Math.round(max * clamp((x - start) / 50, 0, 1) ** 2 * 1000) / 1000)

/** The three time segments have independent square-root scales for short attacks. */
export function graphChange(kind: Kind, handle: number, x: number, y: number): Partial<SynthPatch> {
  const level = Math.round(clamp((72 - y) / 60, 0, 1) * 100) / 100
  const u = clamp((x - 10) / 220, 0, 1)
  if (kind === 'filter') return {
    cutoff: Math.round(80 * 150 ** u / 20) * 20,
    resonance: Math.round((0.5 + level * 17.5) * 2) / 2,
  }
  if (kind === 'lfo') return {
    lfoRate: Math.round(120 ** u) / 10, lfoDepth: Math.max(0.01, level),
  }
  switch (handle) {
    case 0: return { attack: seconds(x, 10, 0.005, 0.8) }
    case 1: return { decay: seconds(x, 70, 0.02, 1.2), sustain: level }
    case 2: return { sustain: level }
    default: return { release: seconds(x, 180, 0.02, 1.5) }
  }
}

function geometry(kind: Kind, p: SynthPatch): { points: Point[]; handles: Point[] } {
  if (kind === 'env') {
    const y = 72 - 60 * p.sustain
    const handles: Point[] = [
      [10 + 50 * normalized(p.attack, 0.8), 12],
      [70 + 50 * normalized(p.decay, 1.2), y],
      [165, y], [180 + 50 * normalized(p.release, 1.5), 72],
    ]
    return { handles, points: [[8, 72], ...handles] }
  }
  const lfo = kind === 'lfo'
  const rate = p.lfoRate ?? 5
  const depth = p.lfoDepth ?? 0.3
  const u = lfo ? Math.log(rate * 10) / Math.log(120) : Math.log(p.cutoff / 80) / Math.log(150)
  const v = lfo ? depth : (p.resonance - 0.5) / 17.5
  const points: Point[] = []
  for (let i = 0; i <= 220; i++) {
    if (lfo) {
      points.push([10 + i, 42 - 30 * depth * Math.sin(2 * Math.PI * rate * i / 220)])
    } else {
      // Illustrate the base low-pass response, without key tracking or envelope modulation.
      const ratio = 80 * 150 ** (i / 220) / p.cutoff
      const db = -10 * Math.log10((1 - ratio ** 2) ** 2 + ratio ** 2 / 10 ** (p.resonance / 10))
      points.push([10 + i, clamp(34 - db * 1.2, 10, 72)])
    }
  }
  return { points, handles: [[10 + 220 * clamp(u, 0, 1), 72 - 60 * clamp(v, 0, 1)]] }
}

export function PatchGraph({ kind, patch, change }: {
  kind: Kind
  patch: SynthPatch
  change: (partial: Partial<SynthPatch>) => void
}) {
  const drag = useRef<{ pointer: number; handle: number }>()
  const { points, handles } = geometry(kind, patch)
  const coordinates = (e: PointerEvent<SVGSVGElement>): Point => {
    const rect = e.currentTarget.getBoundingClientRect()
    return [(e.clientX - rect.left) * 240 / rect.width, (e.clientY - rect.top) * 84 / rect.height]
  }
  const move = (e: PointerEvent<SVGSVGElement>) => {
    if (drag.current?.pointer !== e.pointerId) return
    change(graphChange(kind, drag.current.handle, ...coordinates(e)))
  }
  const path = points.map(([x, y]) => x + ',' + y).join(' ')
  return (
    <svg className="dsyn-graph" data-graph={kind} viewBox="0 0 240 84" preserveAspectRatio="none"
      role="img" aria-label={t(`graph.${kind}`)}
      onPointerDown={e => {
        if (e.button !== 0 || !e.isPrimary) return
        const [x, y] = coordinates(e)
        const distances = handles.map(([a, b]) => Math.hypot(a - x, b - y))
        drag.current = { pointer: e.pointerId, handle: distances.indexOf(Math.min(...distances)) }
        e.currentTarget.setPointerCapture(e.pointerId)
        move(e)
      }}
      onPointerMove={move} onLostPointerCapture={() => { drag.current = undefined }}>
      <title>{t(`graph.${kind}`)}</title>
      <path d="M10 42H230M10 72H230M65 10V72M120 10V72M175 10V72" stroke="currentColor" opacity=".16" />
      <polygon points={'10,72 ' + path + ' 230,72'} fill="currentColor" opacity=".09" />
      <polyline points={path} fill="none" stroke="currentColor" strokeWidth="1.8" />
      {handles.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="4.6" fill="var(--s-bg)" stroke="currentColor" strokeWidth="2" />)}
    </svg>
  )
}
