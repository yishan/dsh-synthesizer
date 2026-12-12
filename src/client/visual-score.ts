import { isPlayableTrack } from './instruments.ts'
import { BEATS_PER_BAR, DRUM_PITCHES, STEP_BEATS, type Project } from '../model.ts'
import { performedNotes } from '../shared/arpeggiator.ts'

// PianoRoll lists drum pieces top to bottom. Our normalized height rises from the bottom.
const drumHeights = new Map<number, number>(DRUM_PITCHES.map((pitch, i) => [pitch, 1 - i / (DRUM_PITCHES.length - 1)]))

export type VisualMode = 'orbit' | 'arrangement' | 'landscape'

/** Score events, not measured audio levels. Use the same performed notes as audio and MIDI. */
export function visualScore(project: Project) {
  const beats = project.bars * BEATS_PER_BAR
  const tracks = project.tracks.map((track) => {
    const performance = performedNotes(track, project.swing)
    const pitches = performance.map(n => n.pitch)
    const low = Math.min(...pitches)
    const high = Math.max(...pitches)
    const notes = performance.map(n => ({
      pitch: n.pitch,
      start: n.startBeat,
      end: Math.min(beats, n.startBeat + n.durationBeats),
      height: track.instrumentId === 'drums'
        ? drumHeights.get(n.pitch) ?? 0.5
        : high === low ? 0.5 : (n.pitch - low) / (high - low),
      strength: n.velocity / 127,
    }))
    return {
      id: track.id, name: track.name, instrument: track.instrumentId,
      audible: isPlayableTrack(track, project.tracks), notes,
    }
  })
  return { beats, tracks }
}

export type Score = ReturnType<typeof visualScore>

export function orbitWindow(beat: number, beats: number) {
  const span = BEATS_PER_BAR * 4
  const start = Math.floor(Math.max(0, Math.min(beat, beats - STEP_BEATS)) / span) * span
  return { start, length: Math.min(span, beats - start) }
}

export function seekPosition(fraction: number, beats: number): number {
  return Math.max(0, Math.min(beats - STEP_BEATS, Math.floor(fraction * beats / STEP_BEATS) * STEP_BEATS))
}
