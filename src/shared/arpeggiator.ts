import { STEP_BEATS, type Arpeggiator, type Note, type Track } from '../model.ts'

type Tone = Pick<Note, 'pitch' | 'velocity'>

/** Interpolate between swung sixteenths so a 32nd stays between its neighbours. */
export function swingOffset(beat: number, swing = 0): number {
  const phase = (beat / STEP_BEATS) % 2
  return (1 - Math.abs(1 - phase)) * STEP_BEATS * swing
}

export function arpTones(held: readonly Tone[], octaves: number): Tone[] {
  const tones = new Map<number, Tone>()
  for (let octave = 0; octave < octaves; octave++) {
    for (const note of held) {
      const pitch = note.pitch + 12 * octave
      if (pitch <= 127 && !tones.has(pitch)) tones.set(pitch, { pitch, velocity: note.velocity })
    }
  }
  return [...tones.values()].sort((a, b) => a.pitch - b.pitch)
}

/** Stateless choices keep random mode identical after a seek, loop or offline render. */
export function arpTone(tones: Tone[], direction: Arpeggiator['direction'], step: number, seed: number): Tone {
  const n = tones.length
  if (n === 1) return tones[0]
  if (direction === 'down') return tones[n - 1 - step % n]
  if (direction === 'upDown') {
    const period = (n - 1) * 2
    const i = step % period
    return tones[Math.min(i, period - i)]
  }
  if (direction === 'random') {
    let x = Math.imul(seed + step + 1, 0x9e3779b1)
    x = Math.imul(x ^ (x >>> 16), 0x85ebca6b)
    return tones[((x ^ (x >>> 13)) >>> 0) % n]
  }
  return tones[step % n]
}

export function arpTiming(beat: number, arp: Arpeggiator, swing: number, end = Infinity) {
  const next = Math.min(end, beat + 4 / arp.rate)
  const startBeat = beat + swingOffset(beat, swing)
  const durationBeats = (next + swingOffset(next, swing) - startBeat) * arp.gate / 100
  return { startBeat, durationBeats }
}

/** A chord starts afresh when a note enters or leaves. Rests remain silent. */
function expand(notes: Note[], arp: Arpeggiator, swing: number): Note[] {
  const changes = new Map<number, { on: Note[]; off: Note[] }>()
  function at(beat: number) {
    let entry = changes.get(beat)
    if (!entry) {
      entry = { on: [], off: [] }
      changes.set(beat, entry)
    }
    return entry
  }
  for (const note of notes) {
    at(note.startBeat).on.push(note)
    at(note.startBeat + note.durationBeats).off.push(note)
  }

  const held = new Set<Note>()
  const output: Note[] = []
  const boundaries = [...changes.keys()].sort((a, b) => a - b)
  for (let i = 0; i < boundaries.length - 1; i++) {
    const start = boundaries[i]
    const end = boundaries[i + 1]
    const change = changes.get(start)!
    for (const note of change.off) held.delete(note)
    for (const note of change.on) held.add(note)
    if (!held.size) continue
    const tones = arpTones([...held], arp.octaves)
    for (let step = 0, beat = start; beat < end; step++, beat += 4 / arp.rate) {
      const tone = arpTone(tones, arp.direction, step, start * 8)
      output.push({ ...tone, ...arpTiming(beat, arp, swing, end) })
    }
  }
  return output
}

// ProjectClient replaces tracks on edit. Cache the performance, never the editable notes on disk.
const cache = new WeakMap<Track, { key: string; source: Note[]; result: Note[] }>()

/** Shared audio, MIDI and visualization timeline. Swing is already applied. */
export function performedNotes(track: Track, swing = 0): Note[] {
  const arp = track.instrumentId !== 'drums' && track.arp?.enabled ? track.arp : undefined
  if (!arp && !swing) return track.notes
  const key = arp ? [swing, arp.direction, arp.octaves, arp.rate, arp.gate].join('/') : String(swing)
  const cached = cache.get(track)
  if (cached?.key === key && cached.source === track.notes) return cached.result
  const result = arp ? expand(track.notes, arp, swing) : track.notes.map(note => {
    const offset = swingOffset(note.startBeat, swing)
    return { ...note, startBeat: note.startBeat + offset, durationBeats: note.durationBeats - offset }
  })
  cache.set(track, { key, source: track.notes, result })
  return result
}
