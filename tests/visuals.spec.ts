import { describe, expect, it } from 'vitest'
import { artworkSeed } from '../src/artwork.ts'
import { createDefaultProject, DRUM_CYMBAL, DRUM_KICK, sanitizeProject } from '../src/model.ts'
import { SONG_PRESETS } from '../src/client/presets.ts'
import { advanceScheduler, initialSchedulerState } from '../src/client/scheduler.ts'
import { orbitWindow, seekPosition, visualScore } from '../src/client/visual-score.ts'
import { ridgeSamples } from '../src/client/visual-scene.ts'

describe('playback views', () => {
  it('follows the scheduler for delayed sixteenths without shifting note ends', () => {
    const project = createDefaultProject()
    project.swing = 0.6
    project.tracks[1].notes.push({ startBeat: 0.25, durationBeats: 0.25, pitch: 42, velocity: 96 })
    const note = visualScore(project).tracks[1].notes[0]
    const [event] = advanceScheduler(initialSchedulerState(0, project), 0, 1, project, true).events
    expect(note.start).toBeCloseTo(event.time * project.bpm / 60)
    expect(note.end).toBeCloseTo(event.stopTime * project.bpm / 60)
    expect(note.height).toBe(0.5)
  })

  it('keeps drum rows stable and respects exclusive solo and zero gain', () => {
    const project = createDefaultProject()
    project.tracks[0].solo = true
    project.tracks[0].notes = [DRUM_KICK, DRUM_CYMBAL].map(pitch => ({
      pitch, startBeat: 0, durationBeats: 0.25, velocity: 127,
    }))
    const score = visualScore(project)
    expect(score.tracks.map(t => t.audible)).toEqual([true, false, false, false])
    expect(score.tracks[0].notes.map(n => n.height)).toEqual([0, 1])
    project.tracks[0].gain = 0
    expect(visualScore(project).tracks.some(t => t.audible)).toBe(false)
  })

  it('pages four bars at a time including a short last page', () => {
    expect(orbitWindow(15.99, 20)).toEqual({ start: 0, length: 16 })
    expect(orbitWindow(16, 20)).toEqual({ start: 16, length: 4 })
    expect(orbitWindow(128, 128)).toEqual({ start: 112, length: 16 })
    expect(seekPosition(1, 128)).toBe(127.75)
    expect(seekPosition(-0.05, 128)).toBe(0)
    expect(seekPosition(0.51, 16)).toBe(8)
  })

  it('renders flat empty lanes and finite contours for a dense 32-bar score', () => {
    const p = createDefaultProject()
    p.bars = 32
    const empty = visualScore(p)
    expect(ridgeSamples(empty.tracks[0], empty.beats, 128).every(x => x === 0)).toBe(true)
    p.tracks[1].notes = Array.from({ length: 512 }, (_, i) => ({
      startBeat: i / 4, durationBeats: 0.25, pitch: 50 + i % 12, velocity: 120,
    }))
    const dense = visualScore(p)
    const field = ridgeSamples(dense.tracks[1], dense.beats, 350)
    expect(field.length).toBe(351)
    expect(field.every(x => x > 0 && x <= 1)).toBe(true)
  })
})

describe('generated artwork', () => {
  it('survives a round trip, rename, duplication and playback controls', () => {
    const project = sanitizeProject(SONG_PRESETS[0].build())
    const copy = sanitizeProject(JSON.parse(JSON.stringify(project)))
    copy.id = 'duplicate'
    copy.name = 'New title'
    copy.tracks[0].name = 'New track'
    copy.tracks[0].mute = true
    copy.tracks[1].solo = true
    copy.loop = !copy.loop
    expect(artworkSeed(copy)).toEqual(artworkSeed(project))
    copy.tracks[0].notes[0].pitch++
    expect(artworkSeed(copy)).not.toEqual(artworkSeed(project))
  })

  it('distinguishes the eight built-in songs and responds to tempo and instrument changes', () => {
    const seeds = SONG_PRESETS.map(s => artworkSeed(s.build()))
    expect(new Set(seeds).size).toBe(SONG_PRESETS.length)
    const song = SONG_PRESETS[0].build()
    expect(artworkSeed({ ...song, bpm: 99 })).not.toEqual(seeds[0])
    song.tracks[1].instrumentId = 'bell'
    expect(artworkSeed(song)).not.toEqual(seeds[0])
  })
})
