import { describe, expect, it } from 'vitest'
import { DEFAULT_ARP, coerceProject, createDefaultProject, projectSchema, sanitizeProject, type Arpeggiator, type Track } from '../src/schema.ts'
import { artworkSeed } from '../src/artwork.ts'
import { performedNotes } from '../src/client/arpeggiator.ts'
import { advanceScheduler, initialSchedulerState } from '../src/client/scheduler.ts'
import { visualScore } from '../src/client/visual-score.ts'
import { projectToMidi } from '../src/client/midi.ts'

function chord(settings: Partial<Arpeggiator> = {}): Track {
  return {
    ...createDefaultProject().tracks[2],
    arp: { ...DEFAULT_ARP, enabled: true, ...settings },
    notes: [67, 60, 64].map(pitch => ({ pitch, velocity: pitch + 20, startBeat: 0, durationBeats: 4 })),
  }
}
function song(track: Track) {
  return { ...createDefaultProject('chord'), bars: 1, tracks: [track], swing: 0.4 }
}

describe('arpeggiator', () => {
  it('orders chords, reflects at the ends and keeps the original velocities', () => {
    const first = (direction: Arpeggiator['direction']) =>
      performedNotes(chord({ direction })).slice(0, 6).map(n => n.pitch)
    expect(first('up')).toEqual([60, 64, 67, 60, 64, 67])
    expect(first('down')).toEqual([67, 64, 60, 67, 64, 60])
    expect(first('upDown')).toEqual([60, 64, 67, 64, 60, 64])
    expect(performedNotes(chord({ octaves: 2 }))[3]).toMatchObject({ pitch: 72, velocity: 80 })
  })

  it('replays the same random performance after export, import and seek', () => {
    const source = song(chord({ direction: 'random', octaves: 3 }))
    const reopened = coerceProject(JSON.parse(JSON.stringify(source)))!
    const expected = performedNotes(source.tracks[0], source.swing)
    expect(new Set(expected.map(n => n.pitch)).size).toBeGreaterThan(3)
    expect(performedNotes(reopened.tracks[0], reopened.swing)).toEqual(expected)
    const fromMiddle = advanceScheduler({ ...initialSchedulerState(0, source), scheduledUntilBeat: 2 }, 1, 1, source, true)
    expect(fromMiddle.events.map(e => e.pitch)).toEqual(expected.slice(8).map(n => n.pitch))
  })

  it('subdivides each swung interval monotonically, fits the gate and never runs over a bar', () => {
    for (const rate of [4, 8, 16, 32] as const) {
      const notes = performedNotes(chord({ rate, gate: 65 }), 0.6)
      expect(notes).toHaveLength(rate)
      notes.forEach((n, i) => {
        const span = (notes[i+1]?.startBeat ?? 4) - n.startBeat
        expect(n.durationBeats).toBeGreaterThan(0)
        expect(n.durationBeats).toBeCloseTo(span * 0.65)
      })
    }
    expect(performedNotes(chord({ rate: 32 }), 0.6).slice(0, 5).map(n => n.startBeat))
      .toEqual([0, 0.2, 0.4, 0.45, 0.5])
  })

  it('follows changes, shortens the last step, skips rests and drops out-of-range octaves', () => {
    const track = chord({ rate: 4, gate: 100, octaves: 4, direction: 'down' })
    track.notes = [
      { pitch: 100, startBeat: 0, durationBeats: 1.5, velocity: 90 },
      { pitch: 127, startBeat: 0.5, durationBeats: 0.5, velocity: 120 },
      { pitch: 60, startBeat: 3, durationBeats: 1, velocity: 80 },
    ]
    expect(performedNotes(track).map(n => [n.startBeat, n.durationBeats, n.pitch]))
      .toEqual([[0, 0.5, 124], [0.5, 0.5, 127], [1, 0.5, 124], [3, 1, 96]])
  })

  it('keeps original notes, disabled settings and legacy arp alias independent', () => {
    const track = chord()
    const initial = structuredClone(track.notes)
    performedNotes(track)
    expect(track.notes).toEqual(initial)
    const off = { ...track, arp: { ...track.arp!, enabled: false } }
    expect(performedNotes(off)).toEqual(initial)
    expect(artworkSeed(song(off))).toEqual(artworkSeed(song({ ...track, arp: undefined })))
    const legacy = projectSchema.parse(song({ ...track, instrumentId: 'arp', arp: undefined }))
    expect(legacy.tracks[0].instrumentId).toBe('pluck')
    expect(performedNotes(legacy.tracks[0])).toEqual(initial)
  })

  it('excludes drums and validates host settings', () => {
    const drum = { ...chord(), instrumentId: 'drums' }
    expect(performedNotes(drum)).toBe(drum.notes)
    expect(sanitizeProject(song(drum)).tracks[0].arp).toBeUndefined()
    expect(projectSchema.safeParse(song(drum)).success).toBe(false)
    for (const invalid of [{ rate: 64 }, { gate: 0 }, { octaves: 5 }, { direction: 'sideways' }]) {
      expect(projectSchema.safeParse(song({ ...chord(), arp: { ...DEFAULT_ARP, ...invalid } as Arpeggiator })).success).toBe(false)
    }
  })

  it('shares exact pitches and timing across split lookahead windows, loops, visual score and MIDI', () => {
    const source = song(chord({ rate: 32, gate: 50 }))
    const timeline = visualScore(source).tracks[0].notes
    let cursor = initialSchedulerState(0, source)
    const played = []
    for (let i = 0; i < 40; i++) {
      const result = advanceScheduler(cursor, i / 10, 0.1, source, true)
      cursor = result.state
      played.push(...result.events)
    }
    expect(played).toHaveLength(64)
    played.forEach((event, i) => {
      const note = timeline[i % 32]
      const offset = i >= 32 ? 2 : 0
      expect(event.pitch).toBe(note.pitch)
      expect(event.time).toBeCloseTo(offset + note.start / 2)
      expect(event.stopTime).toBeCloseTo(offset + note.end / 2)
    })
    // Swung 32nd at 120 BPM lasts 84 MIDI ticks, with a 42 tick gate.
    expect(Buffer.from(projectToMidi(source)).includes(Buffer.from([0x90, 60, 80, 42, 0x80, 60, 0, 42, 0x90, 64, 84]))).toBe(true)
  })

  it('renders long generated sequences beyond the editable note cap', () => {
    const track = chord({ rate: 32 })
    track.notes.forEach(n => { n.durationBeats = 128 })
    const project = projectSchema.parse({ ...song(track), bars: 32 })
    expect(performedNotes(project.tracks[0])).toHaveLength(1024)
    expect(project.tracks[0].notes).toHaveLength(3)
  })
})
