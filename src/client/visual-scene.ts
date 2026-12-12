import { BEATS_PER_BAR } from '../model.ts'
import { trackColor } from './styles.ts'
import { orbitWindow, seekPosition, type Score, type VisualMode } from './visual-score.ts'

export const RULER_HEIGHT = 33
const TAU = 2 * Math.PI
type Ink = CanvasRenderingContext2D
interface Scene {
  paint: (beat: number, playing: boolean) => void
  hit: (x: number, y: number) => { track?: number; beat?: number }
}

function line(g: Ink, x: number, y: number, u: number, v: number, color: string, width = 1) {
  g.beginPath()
  g.moveTo(x, y)
  g.lineTo(u, v)
  g.strokeStyle = color
  g.lineWidth = width
  g.stroke()
}

function label(g: Ink, text: string, x: number, y: number, size: number, color: string, maxWidth = 200) {
  g.fillStyle = color
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `500 ${size}px ui-monospace, Menlo, monospace`
  g.fillText(text, x, y, maxWidth)
}

function orbit(g: Ink, score: Score, width: number, height: number, fg: string, selected: string): Scene {
  const { beats, tracks } = score
  const radius = Math.min(width, height) * 0.41
  const band = radius * 0.68 / tracks.length
  const scale = Math.min(1.6, radius / 218)
  const cx = width / 2
  const cy = height / 2
  const point = (angle: number, r: number): [number, number] => [Math.cos(angle) * r, Math.sin(angle) * r]
  function arc(r: number, a: number, b: number, color: string, thickness: number) {
    g.beginPath()
    g.arc(0, 0, r, a, b)
    g.strokeStyle = color
    g.lineWidth = thickness
    g.stroke()
  }
  return {
    hit(x, y) {
      const r = Math.hypot(x - cx, y - cy)
      const track = Math.floor((radius - r) / band)
      return track >= 0 && track < tracks.length ? { track } : {}
    },
    paint(beat, playing) {
      const { start, length } = orbitWindow(beat, beats)
      const angle = (b: number) => TAU * ((b - start) / length - 0.25)
      g.save()
      g.translate(cx, cy)
      for (let step = 0; step < length * 4; step++) {
        const a = angle(start + step / 4)
        const bar = step % 16 === 0
        g.globalAlpha = bar ? 1 : step % 4 ? 0.22 : 0.55
        line(g, ...point(a, radius), ...point(a, radius + scale * (bar ? 14 : step % 4 ? 4 : 9)), fg)
        if (bar) {
          label(g, String((start + step / 4) / BEATS_PER_BAR + 1).padStart(2, '0'),
            ...point(a, radius + scale * 29), Math.max(10, 12 * scale), fg)
        }
        if (step % 4 === 0) {
          g.globalAlpha = bar ? 0.19 : 0.06
          line(g, ...point(a, radius * 0.31), ...point(a, radius), fg)
        }
      }
      tracks.forEach((track, index) => {
        const color = trackColor(track.instrument)
        const r = radius - band * (index + 0.5)
        const active = selected === track.id
        g.globalAlpha = active ? 0.15 : 0.045
        arc(r, 0, TAU, active ? color : fg, band * 0.93)
        for (const note of track.notes) {
          const left = Math.max(start, note.start)
          const right = Math.min(start + length, note.end)
          if (right <= left) continue
          const sounding = playing && track.audible && note.start <= beat && beat < note.end
          g.globalAlpha = track.audible ? 0.44 + note.strength * 0.56 : 0.18
          arc(r + (note.height - 0.5) * band * 0.61, angle(left), angle(right - Math.min(0.032, (right - left) / 5)),
            sounding ? fg : color, Math.max(1.5, band * (track.instrument === 'drums' ? 0.125 : 0.19)))
        }
      })
      g.globalAlpha = 1
      const a = angle(beat)
      line(g, ...point(a, radius * 0.30), ...point(a, radius + 3), fg, 1.6)
      g.fillStyle = fg
      g.beginPath()
      g.arc(...point(a, radius), 3.5, 0, TAU)
      g.fill()
      const current = tracks.find(track => track.id === selected)
      label(g, `${Math.floor(beat / 4) + 1} · ${Math.floor(beat % 4) + 1}`, 0, -radius * 0.045, Math.max(13, 24 * scale), fg, radius * 0.48)
      if (current) label(g, current.name, 0, radius * 0.092, Math.max(10, 12 * scale), fg, radius * 0.48)
      g.restore()
    },
  }
}

/** A single sampled envelope per lane. Only visit samples within each note's footprint. */
export function ridgeSamples(track: Score['tracks'][number], beats: number, resolution: number) {
  const samples = new Float32Array(resolution + 1)
  const density = resolution / beats
  for (const n of track.notes) {
    const center = density * (n.start + n.end) / 2
    const spread = Math.max(0.65, density * (0.075 + (n.end - n.start) * 0.24))
    const peak = (0.45 + n.height * 0.55) * n.strength
    const last = Math.min(resolution, Math.ceil(center + 3 * spread))
    for (let k = Math.max(0, Math.floor(center - 3 * spread)); k <= last; k++) {
      const delta = (k - center) / spread
      samples[k] = Math.max(samples[k], peak * Math.exp(-0.5 * delta * delta))
    }
  }
  return samples
}

/** Cache the score and contours at device resolution. Only the playback cursor moves. */
function timeline(g: Ink, score: Score, width: number, height: number, fg: string, bg: string, selected: string, landscape: boolean, aligned: boolean): Scene {
  const { tracks, beats } = score
  const layer = document.createElement('canvas')
  layer.width = g.canvas.width
  layer.height = g.canvas.height
  const base = layer.getContext('2d')!
  base.setTransform(g.getTransform())
  const left = aligned ? 0 : width < 480 ? 55 : 94
  const right = width - 12
  const depth = landscape ? (right - left) * 0.074 : 0
  const span = right - left - depth
  const top = RULER_HEIGHT
  const bottom = aligned ? height : height - 12
  const lane = (bottom - top) / tracks.length
  const resolution = Math.max(128, Math.min(768, Math.ceil(span)))
  const ridges = landscape ? tracks.map(track => ridgeSamples(track, beats, resolution)) : []
  function noteRect(i: number, note: Score['tracks'][number]['notes'][number]): [number, number, number, number] {
    const w = (note.end - note.start) / beats * span
    return [
      left + note.start / beats * span, top + lane * (i + 0.82 - 0.71 * note.height),
      Math.max(1, w - Math.min(1.5, w * 0.15)), Math.max(2, Math.min(8, lane * 0.065)),
    ]
  }
  const rows = 18
  const point = (i: number, u: number, z: number): [number, number] => {
    const peak = ridges[i][Math.round(u * resolution)]
    const amplitude = peak * (0.8 + 0.2 * Math.sin(u * 14 + z * 4 + i)) * (0.6 - 0.29 * z)
    return [left + depth * (1 - z) + u * span, top + lane * (i + 0.59 + z * 0.33 - amplitude)]
  }
  const barStep = Math.max(1, Math.ceil(32 * beats / (4 * span)))
  for (let b = 0; b < beats; b++) {
    const x = left + depth + b / beats * span
    if (b % (4 * barStep) === 0) label(base, String(1 + b / 4).padStart(2, '0'), x + 7, 15, 11, fg)
    base.globalAlpha = b % 4 ? 0.05 : 0.14
    if (b % 4 === 0 || span / beats >= 12) line(base, x, top - 5, x, landscape ? top : bottom, fg)
    base.globalAlpha = 1
  }
  tracks.forEach((track, i) => {
    const color = trackColor(track.instrument)
    const y = top + lane * i
    const active = selected === track.id
    if (!aligned) {
      base.globalAlpha = track.audible ? 1 : 0.38
      label(base, track.name, left / 2, y + lane / 2, width < 480 ? 11 : 13, fg, left - 14)
      if (active) line(base, 2, y + lane * 0.29, 2, y + lane * 0.71, color, 3)
    }
    if (landscape) {
      for (let row = 0; row <= rows; row++) {
        const z = row / rows
        const baseline = top + lane * (i + 0.59 + z * 0.33)
        base.beginPath()
        base.moveTo(left + depth * (1 - z), baseline)
        for (let j = 0; j <= resolution; j++) base.lineTo(...point(i, j / resolution, z))
        base.lineTo(right - depth * z, baseline)
        base.globalAlpha = 1
        base.fillStyle = bg
        base.fill()
        base.globalAlpha = track.audible ? 0.47 + z * 0.5 : 0.15
        base.strokeStyle = color
        base.lineWidth = 0.85 + z * 0.5
        base.stroke()
      }
    } else {
      base.fillStyle = color
      for (const n of track.notes) {
        base.globalAlpha = track.audible ? 0.4 + 0.6 * n.strength : 0.18
        base.fillRect(...noteRect(i, n))
      }
    }
    if (aligned || !landscape) {
      base.globalAlpha = 0.12
      line(base, left, y, aligned ? width : right, y, fg)
      if (active) {
        base.globalAlpha = aligned ? 0.1 : 0.065
        base.fillStyle = color
        base.fillRect(left, y, aligned ? width : span, lane)
      }
    }
  })
  return {
    hit(x, y) {
      if (y < top) return x < left + depth ? {} : { beat: seekPosition((x - left - depth) / span, beats) }
      const track = Math.floor((y - top) / lane)
      return track < tracks.length ? { track } : {}
    },
    paint(beat, playing) {
      g.drawImage(layer, 0, 0, width, height)
      const u = beat / beats
      const x = left + depth + u * span
      line(g, x, top - 9, x, landscape ? top + 3 : bottom, fg, 1.6)
      tracks.forEach((track, i) => {
        if (!track.audible) return
        if (!landscape) {
          if (!playing) return
          g.fillStyle = fg
          for (const note of track.notes) {
            if (note.start <= beat && note.end > beat) g.fillRect(...noteRect(i, note))
          }
          return
        }
        // Brighten the contours in the wake of the moving section.
        if (playing) {
          g.strokeStyle = trackColor(track.instrument)
          g.lineWidth = 1.65
          g.beginPath()
          const first = Math.max(0, Math.floor((u - 0.5 / beats) * resolution))
          const last = Math.floor(u * resolution)
          for (let row = 0; row <= rows; row++) {
            g.moveTo(...point(i, first / resolution, row / rows))
            for (let j = first + 1; j <= last; j++) g.lineTo(...point(i, j / resolution, row / rows))
          }
          g.stroke()
        }
        g.beginPath()
        for (let row = 0; row <= rows; row++) g.lineTo(...point(i, u, row / rows))
        g.strokeStyle = fg
        g.lineWidth = 2
        g.stroke()
      })
    },
  }
}

export function createScene(g: Ink, score: Score, mode: VisualMode, selected: string, aligned: boolean): Scene {
  const { clientWidth: w, clientHeight: h } = g.canvas
  const style = getComputedStyle(g.canvas)
  const fg = style.color
  const bg = style.backgroundColor
  return mode === 'orbit'
    ? orbit(g, score, w, h, fg, selected)
    : timeline(g, score, w, h, fg, bg, selected, mode === 'landscape', aligned)
}
