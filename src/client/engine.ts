/**
 * Module-level playback. The editor page can unmount without stopping the loop;
 * the sidebar transport keeps the same AudioContext.
 */
import { STEP_BEATS, type Note, type Project, type SynthPatch, type Track } from '../model.ts'
import { arpTiming, arpTone, arpTones, performedNotes } from '../shared/arpeggiator.ts'
import { resolveSynthPatch } from '../shared/synth-patch.ts'
import { hasInstrument, isPlayableTrack, type ScheduledNote } from './instruments.ts'
import { createMixGraph, type MixGraph } from './mix.ts'
import { getProjectStore, type ProjectClient } from './project-store.ts'
import {
  advanceScheduler,
  playEvents,
  schedulerSignature,
  type ScheduleEvent,
  type SchedulerState,
} from './scheduler.ts'

const LOOKAHEAD_SECONDS = 0.1
const POLL_MS = 25

interface LiveVoice {
  trackId: string
  note: ScheduledNote
  stopTime: number
}

export class Engine {
  private audio: AudioContext | undefined
  private mix: MixGraph | undefined
  private voices: LiveVoice[] = []
  private previews = new Map<number, { voice?: ScheduledNote; velocity: number; startedAtBeat: number | null; trackId: string }>()
  private heldArp?: { trackId: string; next: number; step: number; timer: ReturnType<typeof setInterval>; voice?: ScheduledNote }
  private cursor: SchedulerState | undefined
  private timer: ReturnType<typeof setInterval> | undefined
  private pausedBeat = 0
  private reported = new Set<string>()
  private signature = ''
  private projectId = ''
  private resuming = false
  private unsubscribeStore: (() => void) | undefined

  constructor(private readonly store: ProjectClient) {
    let previous = store.getState().project
    this.projectId = previous.id
    this.unsubscribeStore = store.subscribe(() => {
      const before = previous
      const current = this.store.getState()
      previous = current.project
      const nextId = current.project.id
      if (nextId !== this.projectId) {
        this.projectId = nextId
        this.reported.clear()
        if (this.store.getState().playing || this.timer !== undefined || this.voices.length > 0 || this.previews.size > 0) {
          this.pause(true)
        } else {
          this.pausedBeat = 0
        }
        return
      }
      if (current.playing && before !== current.project) this.syncArpSwitches(before, current.project)
      this.syncLiveVoices()
    })
  }

  togglePlay(): void {
    if (this.store.getState().playing) {
      this.pause(false)
      return
    }
    const audio = this.ensure()
    if (audio === undefined) {
      this.store.setError('web_audio_unavailable')
      return
    }
    void audio.resume()
    if (this.timer !== undefined) {
      clearInterval(this.timer)
      this.timer = undefined
    }
    this.stopVoices(audio.currentTime)
    const project = this.store.getState().project
    this.projectId = project.id
    const loopBeats = project.bars * project.beatsPerBar
    const secondsPerBeat = 60 / project.bpm
    const beat = ((this.pausedBeat % loopBeats) + loopBeats) % loopBeats
    this.syncDelayTempo(project.bpm)
    this.cursor = {
      origin: audio.currentTime - beat * secondsPerBeat,
      scheduledUntilBeat: beat,
      signature: schedulerSignature(project),
    }
    this.signature = this.cursor.signature
    this.applyMute()
    this.store.setPlaying(true)
    this.timer = setInterval(() => { this.tick() }, POLL_MS)
    this.tick()
  }

  stopAndRewind(): void {
    this.pause(true)
  }

  // Paused views have no animation loop. Notify them on explicit seeks and rewinds.
  private positionListeners = new Set<() => void>()

  onPositionChange(listener: () => void): () => void {
    this.positionListeners.add(listener)
    return () => { this.positionListeners.delete(listener) }
  }

  seekBeat(targetBeat: number): void {
    const project = this.store.getState().project
    const loopBeats = project.bars * project.beatsPerBar
    const clamped = ((targetBeat % loopBeats) + loopBeats) % loopBeats
    this.pausedBeat = clamped
    if (this.store.getState().playing && this.audio !== undefined) {
      this.stopVoices(this.audio.currentTime)
      const secondsPerBeat = 60 / project.bpm
      this.cursor = {
        origin: this.audio.currentTime - clamped * secondsPerBeat,
        scheduledUntilBeat: clamped,
        signature: schedulerSignature(project),
      }
      this.tick()
    }
    this.positionListeners.forEach(listener => listener())
  }

  getCurrentBeat(): number {
    const state = this.store.getState()
    const project = state.project
    const loopBeats = Math.max(1, project.bars * project.beatsPerBar)
    if (!state.playing || this.audio === undefined || this.cursor === undefined) {
      return ((this.pausedBeat % loopBeats) + loopBeats) % loopBeats
    }
    const secondsPerBeat = 60 / project.bpm
    const rawBeat = (this.audio.currentTime - this.cursor.origin) / secondsPerBeat
    if (!project.loop) return Math.max(0, Math.min(loopBeats, rawBeat))
    return ((rawBeat % loopBeats) + loopBeats) % loopBeats
  }

  readWaveform(target: Uint8Array<ArrayBuffer>): boolean {
    const analyser = this.mix?.analyser
    if (analyser === undefined || !this.store.getState().playing) return false
    analyser.getByteTimeDomainData(target)
    return true
  }

  toggleMute(): void {
    this.store.setMuted(!this.store.getState().muted)
    this.applyMute()
  }

  previewDown(instrumentId: string, pitch: number, synth?: SynthPatch, velocity = 105): void {
    if (!hasInstrument(instrumentId)) return
    const audio = this.ensure()
    if (audio === undefined) return
    void audio.resume()
    this.previewUp(pitch)
    this.applyMute()
    const vel = Math.max(1, Math.min(127, Math.round(velocity)))
    const state = this.store.getState()
    const selectedTrack = state.project.tracks.find((t) => t.id === state.selectedTrackId)
    const effectiveSynth = synth ?? selectedTrack?.synth
    const startedAtBeat = state.playing && state.recordArm ? this.getCurrentBeat() : null
    try {
      const arpeggiate = selectedTrack?.arp?.enabled && selectedTrack.instrumentId === instrumentId
      const [voice] = arpeggiate ? [] : playEvents([{
        key: `preview:${pitch}`,
        trackId: 'preview',
        instrumentId,
        pitch,
        velocity: vel,
        // Audition at the track's own level, so a quiet track previews quietly.
        gain: selectedTrack?.gain ?? 0.82,
        ...(selectedTrack?.pan !== undefined ? { pan: selectedTrack.pan } : {}),
        synth: effectiveSynth,
        kit: instrumentId === 'drums' && selectedTrack?.instrumentId === 'drums' ? selectedTrack.kit : undefined,
        time: audio.currentTime,
        stopTime: audio.currentTime + 8,
      }], audio, (event) => this.outputFor(event))
      if (voice || arpeggiate) {
        this.previews.set(pitch, {
          voice, velocity: vel,
          startedAtBeat,
          trackId: selectedTrack?.id ?? '',
        })
      }
      if (arpeggiate && !this.heldArp) {
        this.heldArp = { trackId: selectedTrack.id, next: audio.currentTime, step: 0,
          timer: setInterval(() => this.playHeldStep(), 10) }
        this.playHeldStep()
      }
      if (startedAtBeat !== null && selectedTrack !== undefined) {
        const loopBeats = state.project.bars * state.project.beatsPerBar
        const quantizedStart = Math.round(startedAtBeat / STEP_BEATS) * STEP_BEATS % loopBeats
        this.store.upsertTrackNote(selectedTrack.id, {
          pitch,
          startBeat: quantizedStart,
          durationBeats: STEP_BEATS,
          velocity: vel,
        })
      }
    } catch {
      this.report(instrumentId)
    }
  }

  previewUp(pitch: number): void {
    const entry = this.previews.get(pitch)
    const audio = this.audio
    if (entry === undefined || audio === undefined) return
    entry.voice?.stop(audio.currentTime)
    this.previews.delete(pitch)
    if (this.heldArp && ![...this.previews.values()].some(p => !p.voice)) this.stopHeldArp()
    const state = this.store.getState()
    if (entry.startedAtBeat !== null && state.playing && state.recordArm && entry.trackId !== '') {
      const loopBeats = state.project.bars * state.project.beatsPerBar
      const startBeat = Math.round(entry.startedAtBeat / STEP_BEATS) * STEP_BEATS % loopBeats
      const nowBeat = this.getCurrentBeat()
      let heldBeats = nowBeat - entry.startedAtBeat
      if (heldBeats < 0) heldBeats += loopBeats
      const durationBeats = Math.max(
        STEP_BEATS,
        Math.min(loopBeats - startBeat, Math.round(heldBeats / STEP_BEATS) * STEP_BEATS),
      )
      if (durationBeats > STEP_BEATS) {
        this.store.upsertTrackNote(entry.trackId, {
          pitch,
          startBeat,
          durationBeats,
          velocity: entry.velocity,
        })
      }
    }
  }

  // Record the held chord via previewDown/Up, never the generated subdivisions.
  private playHeldStep(): void {
    const held = this.heldArp
    const audio = this.audio
    if (!held || !audio || held.next > audio.currentTime + 0.012) return
    const { project, selectedTrackId } = this.store.getState()
    const track = project.tracks.find(t => t.id === held.trackId)
    if (!track?.arp?.enabled || selectedTrackId !== track.id || audio.state === 'closed') {
      this.stopHeldArp()
      return
    }
    const tones = arpTones(this.heldKeys(track), track.arp.octaves)
    if (!tones.length) return this.stopHeldArp()
    const arp = track.arp
    const tone = arpTone(tones, arp.direction, held.step, 0)
    const beat = held.step * 4 / arp.rate
    const timing = arpTiming(beat, arp, project.swing ?? 0)
    const time = Math.max(audio.currentTime, held.next)
    const seconds = 60 / project.bpm
    const stopTime = time + timing.durationBeats * seconds
    held.next = time + timing.durationBeats * 100 / arp.gate * seconds
    held.step++
    try {
      const [voice] = playEvents([{
        ...tone, key: 'held', trackId: 'preview', instrumentId: track.instrumentId,
        gain: track.gain, pan: track.pan, synth: track.synth, time, stopTime,
      }], audio, event => this.outputFor(event))
      held.voice = voice
      if (this.liveListeners.size) {
        const start = Math.floor((held.step - 1) / arp.rate) * arp.rate
        const notes = Array.from({ length: arp.rate }, (_, i) => ({
          ...arpTone(tones, arp.direction, i + start, 0),
          ...arpTiming(i * 4 / arp.rate, arp, project.swing ?? 0),
        }))
        this.liveSequence = { notes, trackId: track.id, beat: notes[held.step - 1 - start].startBeat }
        this.liveListeners.forEach(fn => fn())
      }
    } catch {
      this.stopHeldArp()
      this.report(track.instrumentId)
    }
  }

  private liveSequence: { notes: Note[]; trackId: string; beat: number } | null = null
  private liveListeners = new Set<() => void>()
  getLiveSequence = () => this.liveSequence
  subscribeLiveSequence = (fn: () => void) => {
    this.liveListeners.add(fn)
    return () => { this.liveListeners.delete(fn) }
  }

  private heldKeys(track: Track) {
    return [...this.previews].flatMap(([pitch, entry]) =>
      entry.trackId === track.id && !entry.voice ? [{ pitch, velocity: entry.velocity }] : [])
  }

  private stopHeldArp(): void {
    if (!this.heldArp) return
    clearInterval(this.heldArp.timer)
    this.heldArp.voice?.stop(this.audio?.currentTime ?? 0)
    this.heldArp = undefined
    this.liveSequence = null
    this.liveListeners.forEach(fn => fn())
    for (const [pitch, entry] of this.previews) if (!entry.voice) this.previews.delete(pitch)
  }

  releasePreviews(): void {
    for (const pitch of [...this.previews.keys()]) this.previewUp(pitch)
  }

  dispose(): void {
    this.unsubscribeStore?.()
    this.unsubscribeStore = undefined
    this.pause(true)
    void this.audio?.close()
    this.audio = undefined
    this.mix = undefined
  }

  private pause(restart: boolean): void {
    const project = this.store.getState().project
    if (!restart && this.cursor !== undefined && this.audio !== undefined) {
      const loopBeats = project.bars * project.beatsPerBar
      const beat = (this.audio.currentTime - this.cursor.origin) / (60 / project.bpm)
      if (Number.isFinite(beat) && loopBeats > 0) {
        this.pausedBeat = ((beat % loopBeats) + loopBeats) % loopBeats
      }
    } else if (restart) {
      this.pausedBeat = 0
    }
    if (this.timer !== undefined) clearInterval(this.timer)
    this.timer = undefined
    try {
      this.stopVoices(this.audio?.currentTime ?? 0)
    } finally {
      this.voices = []
      this.stopHeldArp()
      this.previews.clear()
      this.cursor = undefined
      this.store.setPlaying(false)
      this.positionListeners.forEach(listener => listener())
    }
  }

  private tick(): void {
    const audio = this.audio
    const cursor = this.cursor
    if (audio === undefined || cursor === undefined) return
    if (audio.state === 'closed') {
      this.pause(false)
      return
    }
    const { project, playing } = this.store.getState()
    if (!playing) return
    if (audio.state === 'suspended' && !this.resuming && typeof audio.resume === 'function') {
      this.resuming = true
      void Promise.resolve(audio.resume()).catch(() => {}).finally(() => { this.resuming = false })
    }
    this.syncDelayTempo(project.bpm)
    const loopBeats = project.bars * project.beatsPerBar
    const loopEnd = cursor.origin + loopBeats * (60 / project.bpm)
    if (!project.loop && audio.currentTime >= loopEnd) {
      this.pause(true)
      return
    }
    this.applyMute()
    const step = advanceScheduler(cursor, audio.currentTime, LOOKAHEAD_SECONDS, project, true)
    this.cursor = step.state
    if (step.state.signature !== this.signature) {
      this.signature = step.state.signature
      this.pausedBeat = 0
    }
    for (const event of step.events) this.scheduleVoice(event, audio)
    const now = audio.currentTime
    this.voices = this.voices.filter((voice) => now < voice.stopTime + 0.5)
    if (this.voices.length > 512) {
      this.voices = this.voices.slice(-256)
    }
  }

  private scheduleVoice(event: ScheduleEvent, audio: AudioContext): void {
    try {
      const notes = playEvents([event], audio, item => this.outputFor(item), undefined, this.mix)
      for (const note of notes) this.voices.push({ trackId: event.trackId, note, stopTime: event.stopTime })
    } catch {
      this.report(event.instrumentId)
    }
  }

  // On a mid-chord toggle, release the previous voicing and fill the already scheduled
  // window for this track only. Neither the transport nor the other tracks restart.
  private syncArpSwitches(before: Project, project: Project): void {
    const audio = this.audio
    const cursor = this.cursor
    if (!audio || !cursor || cursor.signature !== schedulerSignature(project)) return
    for (const track of project.tracks) {
      const old = before.tracks.find(t => t.id === track.id)
      if (!old || !!old.arp?.enabled === !!track.arp?.enabled || track.instrumentId === 'drums') continue
      const now = audio.currentTime
      this.voices = this.voices.filter(v => {
        if (v.trackId !== track.id) return true
        if (v.stopTime > now) v.note.stop(now)
        return false
      })
      if (!isPlayableTrack(track, project.tracks)) continue
      const spb = 60 / project.bpm
      const loopBeats = project.bars * project.beatsPerBar
      const offset = Math.floor((now - cursor.origin) / spb / loopBeats) * loopBeats
      for (const note of performedNotes(track, project.swing)) {
        const start = offset + note.startBeat
        const stopTime = cursor.origin + (start + note.durationBeats) * spb
        if (start >= cursor.scheduledUntilBeat || stopTime <= now) continue
        this.scheduleVoice({
          key: 'arp-switch', trackId: track.id, instrumentId: track.instrumentId, synth: track.synth,
          pitch: note.pitch, velocity: note.velocity, gain: track.gain, pan: track.pan,
          time: Math.max(now, cursor.origin + start * spb), stopTime,
        }, audio)
      }
    }
  }

  private syncLiveVoices(): void {
    const audio = this.audio
    if (audio === undefined || audio.state === 'closed') return
    this.applyMute()
    const now = audio.currentTime
    const state = this.store.getState()
    const { project } = state
    if (this.heldArp && (this.heldArp.trackId !== state.selectedTrackId ||
      !project.tracks.find(t => t.id === state.selectedTrackId)?.arp?.enabled)) this.stopHeldArp()
    for (const track of project.tracks) {
      if (this.mix !== undefined) {
        this.mix.input(track.id, isPlayableTrack(track, project.tracks) ? track.gain : 0, track.synth, track.pan, track.instrumentId)
        if (track.id === state.selectedTrackId) {
          this.mix.input('preview', track.gain, track.synth, track.pan, track.instrumentId)
        }
      }
      if (track.instrumentId === 'drums') continue
      const patch = resolveSynthPatch(track.instrumentId, track.synth)
      for (const voice of this.voices) {
        if (voice.trackId === track.id && now < voice.stopTime) {
          try {
            voice.note.updatePatch?.(patch, now)
          } catch {
            /* Ignore stale voices while updating patches. */
          }
        }
      }
      for (const entry of this.previews.values()) {
        if (entry.trackId === track.id) {
          try {
            entry.voice?.updatePatch?.(patch, now)
          } catch {
            /* Ignore stale preview voices while updating patches. */
          }
        }
      }
    }
  }

  private ensure(): AudioContext | undefined {
    const Constructor = globalThis.AudioContext
    if (Constructor === undefined) return undefined
    if (this.audio !== undefined && this.audio.state === 'closed') {
      this.audio = undefined
      this.mix = undefined
      this.voices = []
      this.stopHeldArp()
      this.previews.clear()
      this.cursor = undefined
    }
    if (this.audio === undefined) {
      this.audio = new Constructor({ latencyHint: 'interactive' })
      this.mix = createMixGraph(this.audio, this.audio.destination)
      this.applyMute()
    }
    return this.audio
  }

  private syncDelayTempo(bpm: number): void {
    this.mix?.setTempo(bpm)
  }

  private applyMute(): void {
    const state = this.store.getState()
    this.mix?.setMuted(state.muted)
    this.mix?.setMasterVolume?.(state.masterVolume)
    this.mix?.setSidechainStrength?.(state.sidechainStrength)
  }

  private outputFor(event: ScheduleEvent): GainNode {
    if (this.mix === undefined) throw new Error('audio_unavailable')
    return this.mix.input(event.trackId, event.gain, event.synth, event.pan, event.instrumentId)
  }

  private stopVoices(when: number): void {
    for (const voice of this.voices) {
      try {
        voice.note.stop(when)
      } catch {
        /* Ignore already-stopped or invalid voices so pause never aborts. */
      }
    }
    this.voices = []
    for (const entry of this.previews.values()) {
      try {
        entry.voice?.stop(when)
      } catch {
        /* Ignore already-stopped preview voices. */
      }
    }
    this.stopHeldArp()
    this.previews.clear()
  }

  private report(id: string): void {
    if (this.reported.has(id)) return
    this.reported.add(id)
    this.store.setError('playback_failed:' + id)
  }
}

let singleton: Engine | undefined

export function getEngine(): Engine {
  if (singleton === undefined) singleton = new Engine(getProjectStore())
  return singleton
}
