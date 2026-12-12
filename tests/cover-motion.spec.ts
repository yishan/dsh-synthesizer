import { describe, expect, it } from 'vitest'
import { createDefaultProject, DRUM_KICK } from '../src/model.ts'
import { scoreMotion } from '../src/client/cover-art.ts'
import { graphChange } from '../src/client/PatchGraph.tsx'
import { visualScore } from '../src/client/visual-score.ts'
import { videoFormat } from '../src/client/cover-video.ts'

describe('cover motion', () => {
  it('delays the kick impulse with swing and lets it decay', () => {
    const p = createDefaultProject()
    p.swing = 0.4
    p.tracks[0].notes.push({ pitch: DRUM_KICK, startBeat: 0.25, durationBeats: 0.25, velocity: 127 })
    const score = visualScore(p)
    expect(scoreMotion(score, 0.25, false).kick).toBe(0)
    expect(scoreMotion(score, 0.35, false).kick).toBeCloseTo(1)
    expect(scoreMotion(score, 0.7, false).kick).toBeLessThan(0.25)
  })

  it('carries the previous bar into the next turn only in loop mode', () => {
    const p = createDefaultProject()
    p.tracks[0].notes.push({ pitch: DRUM_KICK, startBeat: 15.75, durationBeats: 0.25, velocity: 120 })
    const score = visualScore(p)
    expect(scoreMotion(score, 0, false).kick).toBe(0)
    expect(scoreMotion(score, 0, true).kick).toBeGreaterThan(0)
    expect(scoreMotion(score, 0, true).kick).toBeCloseTo(scoreMotion(score, 16, true).kick)
  })

  it('respects track mute, exclusive solo and sustained notes', () => {
    const p = createDefaultProject()
    p.tracks[0].notes.push({ pitch: DRUM_KICK, startBeat: 0, durationBeats: 0.25, velocity: 127 })
    p.tracks[1].notes.push({ pitch: 51, startBeat: 0, durationBeats: 4, velocity: 100 })
    p.tracks[1].solo = true
    const score = visualScore(p)
    expect(scoreMotion(score, 0, false).kick).toBe(0)
    expect(scoreMotion(score, 3, false).levels[1]).toBeCloseTo(100 / 127)
    p.tracks[1].solo = false
    p.tracks[1].mute = true
    expect(scoreMotion(visualScore(p), 0, false).levels).toEqual([1, 0, 0, 0])
  })

  it('disables video export when the recorder is not present', () => {
    expect(videoFormat()).toBeUndefined()
  })
})

describe('graph editing', () => {
  it('keeps each ADSR handle independent and bounded', () => {
    expect(graphChange('env', 0, -40, 80)).toEqual({ attack: 0.005 })
    expect(graphChange('env', 1, 120, 42)).toEqual({ decay: 1.2, sustain: 0.5 })
    expect(graphChange('env', 2, 160, -10)).toEqual({ sustain: 1 })
    expect(graphChange('env', 3, 420, 60)).toEqual({ release: 1.5 })
  })

  it('clamps both axes to the editable filter and LFO ranges', () => {
    expect(graphChange('filter', 0, 0, 98)).toEqual({ cutoff: 80, resonance: 0.5 })
    expect(graphChange('filter', 0, 240, 0)).toEqual({ cutoff: 12000, resonance: 18 })
    expect(graphChange('lfo', 0, -4, 88)).toEqual({ lfoRate: 0.1, lfoDepth: 0.01 })
    expect(graphChange('lfo', 0, 260, -3)).toEqual({ lfoRate: 12, lfoDepth: 1 })
  })
})
