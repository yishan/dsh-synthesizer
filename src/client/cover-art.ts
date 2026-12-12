import { artworkSeed } from '../artwork.ts'
import { DRUM_KICK, type Project } from '../model.ts'
import { visualScore, type Score } from './visual-score.ts'

export type CoverStyle = 'record' | 'particles' | 'terminal'
type Motion = { kick: number; tone: number; turn: number }
const tau = 2 * Math.PI

/** Beat-relative envelopes make scrubbing and offline playback reproducible. */
export function scoreMotion(score: Score, beat: number, loop: boolean) {
  let kick = 0
  let tone = 0
  const levels = score.tracks.map(track => {
    if (!track.audible) return 0
    let level = 0
    for (const note of track.notes) {
      let age = beat - note.start
      if (age < 0 && loop) age += score.beats
      if (age < 0) continue
      const drum = track.instrument === 'drums'
      const tail = drum ? age : Math.max(0, age - (note.end - note.start))
      if (tail > 1.5) continue
      const value = note.strength * Math.exp(-tail * (drum ? 5 : 3))
      level = Math.max(level, value)
      if (drum && note.pitch === DRUM_KICK) kick = Math.max(kick, value)
      if (!drum) tone = Math.max(tone, value * (0.4 + 0.6 * note.height))
    }
    return level
  })
  return { levels, kick, tone, turn: tau * beat / score.beats }
}

const palettes = [
  ['#171d30', '#ff6647', '#f3daa3', '#749ce0'],
  ['#122623', '#c4f687', '#6bc7ad', '#ff9666'],
  ['#f2e9d6', '#0c3e80', '#4691b9', '#d94b23'],
  ['#251a2a', '#ffa098', '#bd89ed', '#fdcc67'],
  ['#f2c057', '#232128', '#b13b29', '#fff1cc'],
  ['#111317', '#e8eddf', '#71888f', '#d6ff67'],
]

/** A family of nested, phase-shifted record grooves, drawn in a 1000-unit square. */
export function drawCover(canvas: HTMLCanvasElement, seed: number, bpm: number, tracks: number, motion?: Motion) {
  const g = canvas.getContext('2d')
  if (!g) return
  const [paper, first, second, accent] = palettes[seed % palettes.length]
  const lobes = 2 + (seed >>> 8) % 6
  const drift = ((seed >>> 12) % 9 - 4) * 0.28
  const phase = (seed >>> 18) / 16384 * tau
  const rings = 38 + Math.round(bpm / 5)
  const resolution = canvas.width < 128 ? 90 : motion ? 288 : 520
  const scale = canvas.width / 1000
  g.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2)
  g.fillStyle = paper
  g.fillRect(-500, -500, 1000, 1000)
  g.rotate(phase + (motion?.turn ?? 0))
  const pulse = motion?.kick ?? 0
  const breath = motion?.tone ?? 0
  for (let i = 0; i < rings; i++) {
    const u = i / (rings - 1)
    g.beginPath()
    for (let j = 0; j < resolution; j++) {
      const a = j / resolution * tau
      const wave = Math.sin(lobes * a + drift * u * 4) * 0.15 + Math.cos((tracks + 1) * a - phase - u * 3) * 0.055
      const ripple = motion ? 0.034 * breath * Math.sin(3 * a + motion.turn * 4 - 5 * u) : 0
      const r = (67 + 331 * u) * (1 + wave + ripple) + pulse * 13 * (1 - u)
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
  g.arc(60 * Math.sin(phase), 50 * Math.cos(phase), 38 + 9 * pulse, 0, tau)
  g.arc(60 * Math.sin(phase), 50 * Math.cos(phase), 7, 0, tau)
  g.fillStyle = accent
  g.fill('evenodd')
}

type Frame = ReturnType<typeof scoreMotion>
const inks = ['#ff9d73', '#94efc6', '#bb9cf8', '#88cafa', '#ffdb87', '#ef8ac8', '#80e4e1', '#e4f49d']

/** Project a twisted band of points per instrument. Depth changes size and opacity. */
function particles(g: CanvasRenderingContext2D, score: Score, seed: number, frame: Frame) {
  g.fillStyle = '#0b0e16'
  g.fillRect(0, 0, 1000, 1000)
  g.translate(500, 500)
  g.rotate(-0.52)
  g.globalCompositeOperation = 'lighter'
  score.tracks.forEach((track, i) => {
    const energy = frame.levels[i]
    const phase = tau * i / score.tracks.length + (seed % 401) / 90
    const drums = track.instrument === 'drums'
    const bass = track.instrument === 'bass'
    const twist = bass ? 2 : drums ? 4 : 3
    const base = (bass ? 152 : drums ? 310 : 248) + 34 * energy + frame.kick * 12
    g.fillStyle = inks[i % inks.length]
    for (let j = 0; j < 200; j++) {
      const a = tau * j / 200
      const t = a + phase + frame.turn
      const wave = twist * a + phase + frame.turn * (bass ? -2 : 2)
      const radius = base + 39 * Math.sin(wave)
      for (let k = 0; k < 8; k++) {
        const strip = k / 7 - 0.5
        const r = radius + strip * (40 + energy * 62) * Math.cos(wave)
        const z = r * Math.sin(t)
        const perspective = 1024 / (1200 - z)
        const x = r * Math.cos(t) * perspective
        const y = (z * 0.52 + Math.sin(wave) * (89 + strip * 107) + (i - (score.tracks.length - 1) / 2) * 23) * perspective
        const dot = (1.25 + 1.45 * energy + (j % 8 === 0 ? 0.8 : 0)) * perspective
        g.globalAlpha = (track.audible ? 0.35 + energy * 0.35 : 0.055) * perspective
        g.fillRect(x, y, dot, dot)
      }
    }
  })
  g.globalAlpha = 1
  g.globalCompositeOperation = 'source-over'
}

function terminal(g: CanvasRenderingContext2D, score: Score, bpm: number, beat: number, frame: Frame) {
  const mint = '#acf9ac'
  g.fillStyle = '#0b1915'
  g.fillRect(0, 0, 1000, 1000)
  g.font = 'bold 30px Menlo, monospace'
  g.fillStyle = mint
  g.fillText('DSH / SEQUENCER', 60, 86)
  g.textAlign = 'right'
  g.fillText(bpm + ' BPM', 940, 86)
  g.textAlign = 'left'
  const start = Math.floor(beat / 4) * 4
  const step = Math.floor((beat - start) * 4)
  const row = 452 / score.tracks.length
  for (let n = 0; n < 16; n++) {
    const x = 284 + 41 * n
    g.fillStyle = n === step ? '#244e37' : n % 4 === 0 ? '#18332a' : '#10241e'
    g.fillRect(x, 134, 36, 476)
  }
  score.tracks.forEach((track, i) => {
    const y = 150 + row * (i + 0.5)
    g.fillStyle = track.audible ? mint : '#54725e'
    g.font = '26px Menlo, monospace'
    g.fillText(track.name, 60, y + 8, 200)
    const cells = new Float32Array(16)
    for (const note of track.notes) {
      const from = Math.max(0, Math.floor((note.start - start) * 4))
      const end = Math.min(16, Math.ceil((note.end - start) * 4))
      for (let j = from; j < end; j++) cells[j] = Math.max(cells[j], note.strength)
    }
    g.font = '34px Menlo, monospace'
    cells.forEach((c, j) => {
      g.fillStyle = !track.audible ? '#40594a' : j === step ? '#faffc3' : c ? '#78ce8c' : '#497b59'
      g.fillText(c ? '▁▂▃▄▅▆▇█'[Math.round(7 * c)] : '·', 291 + 41 * j, y + 10)
    })
  })
  // One equal-width meter per track, sampled from the same envelopes as the particles.
  const width = 880 / frame.levels.length
  frame.levels.forEach((level, i) => {
    for (let j = 0; j < 13; j++) {
      g.fillStyle = j < level * 13 ? j > 10 ? '#ffe088' : mint : '#1e392c'
      g.fillRect(60 + i * width, 817 - 13 * j, width - 8, 9)
    }
  })
  g.font = 'bold 32px Menlo, monospace'
  g.fillStyle = mint
  g.fillText('BAR ' + String(1 + start / 4).padStart(2, '0') + ' / ' + String(score.beats / 4).padStart(2, '0'), 60, 922)
  g.fillText('STEP ' + String(step + 1).padStart(2, '0') + ' / 16', 692, 922)
}

/** Prepare note data once for live playback, stills and video. */
export function coverPainter(canvas: HTMLCanvasElement, project: Project, style: CoverStyle) {
  const score = visualScore(project)
  const seed = artworkSeed(project)
  const g = canvas.getContext('2d')
  if (!g) throw new Error('canvas_unavailable')
  return (beat: number, animate: boolean) => {
    const frame = scoreMotion(score, beat, project.loop)
    if (style === 'record') {
      drawCover(canvas, seed, project.bpm, score.tracks.length, animate ? frame : undefined)
      return
    }
    g.setTransform(canvas.width / 1000, 0, 0, canvas.height / 1000, 0, 0)
    g.save()
    if (style === 'particles') particles(g, score, seed, frame)
    else terminal(g, score, project.bpm, beat, frame)
    g.restore()
  }
}
