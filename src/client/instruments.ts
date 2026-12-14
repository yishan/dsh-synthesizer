/**
 * Browser instruments. Built-in voices are real-time Web Audio synthesizers;
 * `sample` is a slot another instrument can register later without changing project JSON.
 */
import {
  BUILTIN_IDS,
  canonicalInstrumentId,
  isTrackAudible,
  type BuiltinId,
  DRUM_CLAP,
  DRUM_CYMBAL,
  DRUM_HAT,
  DRUM_KICK,
  DRUM_OPEN_HAT,
  DRUM_RIM,
  DRUM_SNARE,
  DRUM_TOM_LOW,
  type LfoTarget,
  type SynthPatch,
  type SynthWaveform,
  type Track,
} from '../model.ts'
import { resolveSynthPatch } from '../shared/synth-patch.ts'
import { t, type MessageKey } from './i18n.ts'

export interface ScheduledNote {
  stop(time: number): void
  updatePatch?(patch: SynthPatch, now: number): void
}

export interface Instrument {
  readonly id: string
  readonly kind: 'synth' | 'sample'
  noteOn(
    ctx: AudioContext,
    out: AudioNode,
    time: number,
    pitch: number,
    velocity: number,
    patch?: SynthPatch,
    /** Instrument-specific variant. For drums, the kit id. */
    variant?: string,
    glideFromPitch?: number,
  ): ScheduledNote
}

export type DrumPiece = 'kick' | 'rim' | 'snare' | 'clap' | 'hat' | 'tom' | 'openHat' | 'cymbal'

export const INSTRUMENT_LABELS: Record<string, string> = {
  lead: '主音 Lead',
  bass: '贝斯 Bass',
  pad: '铺底 Pad',
  keys: '键盘 Keys',
  acid: '酸液 303',
  pluck: '拨弦 Pluck',
  chip: '红白机 8-Bit',
  bell: '星际铃 Bell',
  drums: '鼓组 Drums',
}

/**
 * What a track is called until the user names it: its role in the song, not
 * its sound. The instrument and sound are already shown under the name.
 */
export const TRACK_NAMES: Record<string, string> = {
  lead: '主旋律',
  bass: '贝斯',
  pad: '铺底',
  keys: '键盘',
  acid: '酸液',
  pluck: '拨弦',
  chip: '红白机',
  bell: '铃音',
  drums: '鼓',
}

const INSTRUMENT_LABEL_KEYS: Record<string, MessageKey> = {
  lead: 'inst.lead',
  bass: 'inst.bass',
  pad: 'inst.pad',
  keys: 'inst.keys',
  acid: 'inst.acid',
  pluck: 'inst.pluck',
  chip: 'inst.chip',
  bell: 'inst.bell',
  drums: 'inst.drums',
}

const TRACK_NAME_KEYS: Record<string, MessageKey> = {
  lead: 'track.lead',
  bass: 'track.bass',
  pad: 'track.pad',
  keys: 'track.keys',
  acid: 'track.acid',
  pluck: 'track.pluck',
  chip: 'track.chip',
  bell: 'track.bell',
  drums: 'track.drums',
}

const DRUM_LABEL_KEYS: Record<number, MessageKey> = {
  [DRUM_CYMBAL]: 'drum.cymbal',
  [DRUM_OPEN_HAT]: 'drum.openHat',
  [DRUM_TOM_LOW]: 'drum.tom',
  [DRUM_HAT]: 'drum.hat',
  [DRUM_CLAP]: 'drum.clap',
  [DRUM_SNARE]: 'drum.snare',
  [DRUM_RIM]: 'drum.rim',
  [DRUM_KICK]: 'drum.kick',
}

const KIT_LABEL_KEYS: Record<string, { label: MessageKey; desc: MessageKey }> = {
  classic: { label: 'kit.classic', desc: 'kit.classicDesc' },
  '808': { label: 'kit.808', desc: 'kit.808Desc' },
  lofi: { label: 'kit.lofi', desc: 'kit.lofiDesc' },
  chip: { label: 'kit.chip', desc: 'kit.chipDesc' },
  '12bit': { label: 'kit.12bit', desc: 'kit.12bitDesc' },
}

export function instrumentLabel(id: string): string {
  const key = INSTRUMENT_LABEL_KEYS[id]
  return key !== undefined ? t(key) : (INSTRUMENT_LABELS[id] ?? id)
}

export function drumPieceLabel(pitch: number): string {
  const key = DRUM_LABEL_KEYS[pitch]
  return key !== undefined ? t(key) : (DRUM_LABELS[pitch]?.name ?? '')
}

export function drumKitLabel(kit: { id: string; label: string }): string {
  const keys = KIT_LABEL_KEYS[kit.id]
  return keys !== undefined ? t(keys.label) : kit.label
}

export function drumKitDescription(kit: { id: string; description: string }): string {
  const keys = KIT_LABEL_KEYS[kit.id]
  return keys !== undefined ? t(keys.desc) : kit.description
}

export function defaultTrackName(instrumentId: string): string {
  const key = Object.hasOwn(TRACK_NAME_KEYS, instrumentId) ? TRACK_NAME_KEYS[instrumentId] : undefined
  return key !== undefined ? t(key) : t('track.default')
}

export const DRUM_LABELS: Record<number, { name: string; short: string; piece: DrumPiece; color: string }> = {
  [DRUM_CYMBAL]: { name: '吊镲 Crash', short: 'CR', piece: 'cymbal', color: '#f59e0b' },
  [DRUM_OPEN_HAT]: { name: '开镲 Open Hat', short: 'OH', piece: 'openHat', color: '#eab308' },
  [DRUM_TOM_LOW]: { name: '通鼓 Low Tom', short: 'TM', piece: 'tom', color: '#10b981' },
  [DRUM_HAT]: { name: '闭镲 Closed Hat', short: 'CH', piece: 'hat', color: '#06b6d4' },
  [DRUM_CLAP]: { name: '拍手 Clap', short: 'CP', piece: 'clap', color: '#ec4899' },
  [DRUM_SNARE]: { name: '军鼓 Snare', short: 'SD', piece: 'snare', color: '#f97316' },
  [DRUM_RIM]: { name: '边击 Rimshot', short: 'RM', piece: 'rim', color: '#8b5cf6' },
  [DRUM_KICK]: { name: '底鼓 Kick', short: 'BD', piece: 'kick', color: '#ef4444' },
}

const registry = new Map<string, Instrument>()
const noiseBuffers = new WeakMap<AudioContext, AudioBuffer>()
const metallicBuffers = new WeakMap<AudioContext, AudioBuffer>()
const crunchNoiseBuffers = new WeakMap<AudioContext, AudioBuffer>()
const crunchMetallicBuffers = new WeakMap<AudioContext, AudioBuffer>()
const periodicWaves = new WeakMap<AudioContext, Map<string, PeriodicWave>>()
const activeOpenHats = new WeakMap<AudioContext, { gain: GainNode; startAt: number; stopAt: number }>()
const driveCurves = new Map<number, Float32Array<ArrayBuffer>>()
let bitcrushCurveCache: Float32Array<ArrayBuffer> | undefined

export function registerInstrument(instrument: Instrument): void {
  registry.set(instrument.id, instrument)
}

export function unregisterInstrument(id: string): void {
  registry.delete(id)
}

export function hasInstrument(id: string): boolean {
  return registry.has(canonicalInstrumentId(id))
}

// A missing solo track must not suppress every playable track.
export function isPlayableTrack(track: Track, tracks: readonly Track[]): boolean {
  return isTrackAudible(track, tracks, hasInstrument)
}

export function getInstrument(id: string): Instrument {
  const found = registry.get(canonicalInstrumentId(id))
  if (found === undefined) throw new Error(`unknown_instrument:${id}`)
  return found
}

export function listInstruments(): readonly Instrument[] {
  return [...registry.values()]
}

/** General-MIDI-ish 8-piece drum kit. Unmapped pitches stay silent. */
export function drumPiece(pitch: number): DrumPiece | null {
  if (pitch === DRUM_KICK) return 'kick'
  if (pitch === DRUM_RIM) return 'rim'
  if (pitch === DRUM_SNARE) return 'snare'
  if (pitch === DRUM_CLAP) return 'clap'
  if (pitch === DRUM_HAT) return 'hat'
  if (pitch === DRUM_TOM_LOW) return 'tom'
  if (pitch === DRUM_OPEN_HAT) return 'openHat'
  if (pitch === DRUM_CYMBAL) return 'cymbal'
  return null
}

function silence(): ScheduledNote {
  return { stop() {} }
}

function disconnectOnEnded(
  source: AudioScheduledSourceNode,
  nodes: readonly (AudioNode | undefined)[],
): void {
  try {
    source.onended = () => {
      for (const node of nodes) {
        try {
          node?.disconnect()
        } catch {
          /* Already disconnected. */
        }
      }
    }
  } catch {
    /* Some minimal test doubles do not allow assigning onended. */
  }
}

export function midiHz(pitch: number): number {
  return 440 * 2 ** ((pitch - 69) / 12)
}

function amplitude(velocity: number): number {
  return Math.max(0, Math.min(1, velocity / 127)) * 0.22
}

function getDriveCurve(amount: number): Float32Array<ArrayBuffer> {
  const key = Math.round(Math.max(0, Math.min(1, amount)) * 20)
  const cached = driveCurves.get(key)
  if (cached !== undefined) return cached
  const k = (key / 20) * 36
  // Include both endpoints and an exact zero. Otherwise every pre-scheduled
  // shaper emits DC while its oscillator is silent, accumulating in dense scores.
  const samples = 257
  const curve = new Float32Array(new ArrayBuffer(samples * 4))
  for (let i = 0; i < samples; i += 1) {
    const x = (i * 2) / (samples - 1) - 1
    curve[i] = k === 0 ? x : ((1 + k / 12) * x) / (1 + (k / 12) * Math.abs(x))
  }
  driveCurves.set(key, curve)
  return curve
}

function getBitcrushCurve(): Float32Array<ArrayBuffer> {
  if (bitcrushCurveCache !== undefined) return bitcrushCurveCache
  // Odd length with exact zero at center so idle shapers emit zero DC offset.
  const samples = 257
  const levels = 32
  const curve = new Float32Array(new ArrayBuffer(samples * 4))
  for (let i = 0; i < samples; i += 1) {
    const x = (i * 2) / (samples - 1) - 1
    const driven = Math.tanh(x * 1.35)
    curve[i] = Math.round(driven * levels) / levels
  }
  curve[(samples - 1) / 2] = 0
  bitcrushCurveCache = curve
  return curve
}

type CustomWaveform = Exclude<SynthWaveform, 'sawtooth' | 'square' | 'triangle' | 'sine'>

/** Fourier sine-partial amplitudes (index 0 = DC) for PeriodicWave wavetables. */
const PERIODIC_WAVE_HARMONICS: Record<CustomWaveform, readonly number[]> = {
  organ: [0, 1.0, 0.72, 0.48, 0.55, 0.08, 0.34, 0.05, 0.24, 0, 0.12, 0, 0.08],
  glass: [0, 1.0, 0.12, 0.62, 0.08, 0.44, 0.04, 0.32, 0.02, 0.22, 0.02, 0.16, 0, 0.1],
  reed: [0, 0.85, 0.28, 0.92, 0.18, 0.68, 0.14, 0.42, 0.1, 0.25, 0.06, 0.14],
  brass: [0, 0.9, 0.82, 0.68, 0.54, 0.42, 0.3, 0.2, 0.13, 0.08, 0.05],
}

const FALLBACK_OSC_TYPE: Record<CustomWaveform, OscillatorType> = {
  organ: 'triangle',
  glass: 'sine',
  reed: 'square',
  brass: 'sawtooth',
}

function getPeriodicWave(ctx: AudioContext, waveform: CustomWaveform): PeriodicWave | null {
  if (typeof ctx.createPeriodicWave !== 'function') return null
  let byWave = periodicWaves.get(ctx)
  if (byWave === undefined) {
    byWave = new Map()
    periodicWaves.set(ctx, byWave)
  }
  const cached = byWave.get(waveform)
  if (cached !== undefined) return cached
  const imagValues = PERIODIC_WAVE_HARMONICS[waveform]
  const real = new Float32Array(imagValues.length)
  const imag = new Float32Array(imagValues)
  const wave = ctx.createPeriodicWave(real, imag)
  byWave.set(waveform, wave)
  return wave
}

function applyOscillatorWaveform(ctx: AudioContext, oscillator: OscillatorNode, waveform: SynthWaveform): void {
  if (waveform === 'sawtooth' || waveform === 'square' || waveform === 'triangle' || waveform === 'sine') {
    oscillator.type = waveform
    return
  }
  const periodic = getPeriodicWave(ctx, waveform)
  if (periodic !== null && typeof oscillator.setPeriodicWave === 'function') {
    oscillator.setPeriodicWave(periodic)
  } else {
    oscillator.type = FALLBACK_OSC_TYPE[waveform]
  }
}

interface ToneOptions {
  type: SynthWaveform
  detuneCents?: readonly number[]
  subMix?: number
  attack: number
  decay: number
  sustain: number
  release: number
  filterHz?: number
  resonance?: number
  envMod?: number
  drive?: number
  lfo?: { target: LfoTarget; rate: number; depth: number }
  glideFromPitch?: number
}

/**
 * Click-free ADSR + Resonant Lowpass Filter voice.
 * Properly interpolates the envelope level at `stopTime` even when `stop(stopTime)`
 * is called immediately after `noteOn()` for short 16th-note events.
 */
function tone(
  ctx: AudioContext,
  out: AudioNode,
  time: number,
  pitch: number,
  velocity: number,
  options: ToneOptions,
): ScheduledNote {
  const gain = ctx.createGain()
  const unisonNorm = (options.detuneCents?.length ?? 1) >= 3 ? 0.82 : 1
  const peak = amplitude(velocity) * unisonNorm * (options.drive !== undefined && options.drive > 0 ? 1 + options.drive * 0.25 : 1)
  const sustainLevel = peak * options.sustain
  const attackEnd = time + options.attack
  const decayEnd = attackEnd + options.decay

  gain.gain.setValueAtTime(0, time)
  gain.gain.linearRampToValueAtTime(peak, attackEnd)
  gain.gain.linearRampToValueAtTime(sustainLevel, decayEnd)

  let target: AudioNode = gain
  let shaper: WaveShaperNode | undefined
  if (options.drive !== undefined && options.drive > 0.05 && typeof ctx.createWaveShaper === 'function') {
    shaper = ctx.createWaveShaper()
    shaper.curve = getDriveCurve(options.drive)
    shaper.connect(gain)
    target = shaper
  }

  let filter: BiquadFilterNode | undefined
  let filterBaseHz = 0
  if (options.filterHz !== undefined) {
    filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    const keyTrack = 2 ** (((pitch - 60) / 12) * 0.5)
    const baseHz = Math.max(40, Math.min(16000, options.filterHz * keyTrack))
    filterBaseHz = baseHz
    const velNorm = Math.max(0, Math.min(1, velocity / 127))
    const velFilterScale = 0.5 + 0.5 * velNorm
    const modHz = options.envMod !== undefined && options.envMod > 0
      ? Math.min(16000, baseHz + options.envMod * velFilterScale * 7200)
      : baseHz
    filter.frequency.setValueAtTime(baseHz, time)
    if (modHz > baseHz + 1) {
      filter.frequency.linearRampToValueAtTime(modHz, attackEnd)
      const sustainCutoff = Math.max(40, baseHz + (modHz - baseHz) * options.sustain * 0.35)
      filter.frequency.exponentialRampToValueAtTime(
        sustainCutoff,
        decayEnd + options.decay * 0.3,
      )
    }
    if (options.resonance !== undefined && filter.Q !== undefined) {
      filter.Q.setValueAtTime(options.resonance, time)
    }
    filter.connect(target)
    target = filter
  }

  const baseFreq = midiHz(pitch)
  const hasGlide = options.glideFromPitch !== undefined && options.glideFromPitch !== pitch
  const glideStartFreq = hasGlide ? midiHz(options.glideFromPitch!) : baseFreq
  const glideEndTime = time + 0.045
  const unisonOscs = (options.detuneCents ?? [0]).map((cents) => {
    const oscillator = ctx.createOscillator()
    applyOscillatorWaveform(ctx, oscillator, options.type)
    oscillator.frequency.setValueAtTime(glideStartFreq * 2 ** (cents / 1200), time)
    if (hasGlide) {
      oscillator.frequency.exponentialRampToValueAtTime?.(baseFreq * 2 ** (cents / 1200), glideEndTime)
    }
    oscillator.connect(target)
    oscillator.start(time)
    return oscillator
  })
  const oscillators = [...unisonOscs]

  let subGain: GainNode | undefined
  if (options.subMix !== undefined && options.subMix > 0.02 && pitch >= 24) {
    const subOsc = ctx.createOscillator()
    subOsc.type = 'sine'
    const subStartPitch = hasGlide ? Math.max(12, options.glideFromPitch! - 12) : pitch - 12
    subOsc.frequency.setValueAtTime(midiHz(subStartPitch), time)
    if (hasGlide) {
      subOsc.frequency.exponentialRampToValueAtTime?.(midiHz(pitch - 12), glideEndTime)
    }
    subGain = ctx.createGain()
    subGain.gain.setValueAtTime(options.subMix * 0.55, time)
    subOsc.connect(subGain)
    subGain.connect(target)
    subOsc.start(time)
    oscillators.push(subOsc)
  }

  // LFO: one sine per voice, restarted with the note, routed to pitch, filter, or level.
  let voiceOut: AudioNode = gain
  let lfoOsc: OscillatorNode | undefined
  let lfoGain: GainNode | undefined
  let tremolo: GainNode | undefined
  const lfo = options.lfo
  if (lfo !== undefined && lfo.depth > 0) {
    lfoOsc = ctx.createOscillator()
    lfoOsc.type = 'sine'
    lfoOsc.frequency.setValueAtTime(lfo.rate, time)
    lfoGain = ctx.createGain()
    lfoOsc.connect(lfoGain)
    if (lfo.target === 'pitch') {
      // Up to a semitone either way.
      lfoGain.gain.setValueAtTime(lfo.depth * 100, time)
      for (const oscillator of oscillators) {
        if (oscillator.detune !== undefined) lfoGain.connect(oscillator.detune)
      }
    } else if (lfo.target === 'filter' && filter !== undefined) {
      // Sweeps the cutoff around its base value, never down to zero.
      lfoGain.gain.setValueAtTime(lfo.depth * filterBaseHz * 0.9, time)
      lfoGain.connect(filter.frequency)
    } else if (lfo.target === 'amp') {
      tremolo = ctx.createGain()
      tremolo.gain.setValueAtTime(1 - lfo.depth / 2, time)
      lfoGain.gain.setValueAtTime(lfo.depth / 2, time)
      lfoGain.connect(tremolo.gain)
      gain.connect(tremolo)
      voiceOut = tremolo
    }
    lfoOsc.start(time)
    oscillators.push(lfoOsc)
  }

  voiceOut.connect(out)
  if (unisonOscs[0] !== undefined) {
    disconnectOnEnded(unisonOscs[0], [voiceOut])
  }
  let scheduledStop: number | undefined

  return {
    // A voice gets its planned stop time as soon as it starts. A later call may
    // only move the stop earlier (a held preview key being released).
    stop(stopTime: number) {
      const at = Math.max(stopTime, time + 0.004)
      if (scheduledStop !== undefined && at >= scheduledStop) return
      scheduledStop = at
      const elapsed = at - time
      let levelAtStop = sustainLevel
      if (elapsed < options.attack) {
        levelAtStop = peak * (elapsed / Math.max(0.001, options.attack))
      } else if (elapsed < options.attack + options.decay) {
        const decayFraction = (elapsed - options.attack) / Math.max(0.001, options.decay)
        levelAtStop = peak + (sustainLevel - peak) * decayFraction
      }

      gain.gain.cancelScheduledValues(at)
      if (at <= attackEnd) {
        gain.gain.setValueAtTime(0, time)
        gain.gain.linearRampToValueAtTime(levelAtStop, at)
      } else if (at < decayEnd) {
        gain.gain.setValueAtTime(0, time)
        gain.gain.linearRampToValueAtTime(peak, attackEnd)
        gain.gain.linearRampToValueAtTime(levelAtStop, at)
      } else {
        gain.gain.setValueAtTime(levelAtStop, at)
      }
      gain.gain.linearRampToValueAtTime(0, at + options.release)

      for (const oscillator of oscillators) {
        try {
          oscillator.stop(at + options.release + 0.02)
        } catch {
          /* Already stopped. */
        }
      }
    },
    updatePatch(patch: SynthPatch, now: number) {
      const at = Math.max(now, time)
      const keyTrack = 2 ** (((pitch - 60) / 12) * 0.5)
      const nextBaseHz = Math.max(40, Math.min(16000, patch.cutoff * keyTrack))
      filterBaseHz = nextBaseHz
      if (filter !== undefined) {
        filter.frequency.cancelScheduledValues(at)
        filter.frequency.setValueAtTime(nextBaseHz, at)
        if (filter.Q !== undefined) filter.Q.setValueAtTime(patch.resonance, at)
      }
      const centsList = unisonOscs.length >= 3
        ? [-patch.detune, 0, patch.detune]
        : unisonOscs.length === 2
          ? [-patch.detune, patch.detune]
          : [0]
      for (let i = 0; i < unisonOscs.length; i += 1) {
        const osc = unisonOscs[i]!
        const cents = centsList[i] ?? 0
        applyOscillatorWaveform(ctx, osc, patch.waveform)
        osc.frequency.setValueAtTime(baseFreq * 2 ** (cents / 1200), at)
      }
      if (subGain !== undefined) {
        subGain.gain.setValueAtTime(patch.subMix * 0.55, at)
      }
      if (shaper !== undefined) {
        shaper.curve = getDriveCurve(patch.drive)
      }
      if (lfoOsc !== undefined && lfoGain !== undefined && lfo !== undefined) {
        lfoOsc.frequency.setValueAtTime(patch.lfoRate ?? 5, at)
        const depth = patch.lfoTarget === lfo.target ? (patch.lfoDepth ?? 0) : 0
        if (lfo.target === 'pitch') {
          lfoGain.gain.setValueAtTime(depth * 100, at)
        } else if (lfo.target === 'filter') {
          lfoGain.gain.setValueAtTime(depth * filterBaseHz * 0.9, at)
        } else if (lfo.target === 'amp' && tremolo !== undefined) {
          tremolo.gain.setValueAtTime(1 - depth / 2, at)
          lfoGain.gain.setValueAtTime(depth / 2, at)
        }
      }
    },
  }
}

function patchToToneOptions(patch: SynthPatch): ToneOptions {
  const detuneCents = patch.detune >= 16
    ? [-patch.detune, 0, patch.detune]
    : patch.detune > 0.5
      ? [-patch.detune, patch.detune]
      : [0]
  return {
    type: patch.waveform,
    detuneCents,
    subMix: patch.subMix,
    attack: patch.attack,
    decay: patch.decay,
    sustain: patch.sustain,
    release: patch.release,
    filterHz: patch.cutoff,
    resonance: patch.resonance,
    envMod: patch.envMod,
    drive: patch.drive,
    ...(patch.lfoTarget !== undefined && patch.lfoDepth !== undefined && patch.lfoDepth > 0
      ? { lfo: { target: patch.lfoTarget, rate: patch.lfoRate ?? 5, depth: patch.lfoDepth } }
      : {}),
  }
}

function noiseBuffer(ctx: AudioContext): AudioBuffer {
  const cached = noiseBuffers.get(ctx)
  if (cached !== undefined) return cached
  const rate = ctx.sampleRate || 44100
  const buffer = ctx.createBuffer(1, Math.max(1, Math.floor(rate * 0.5)), rate)
  const channel = buffer.getChannelData(0)
  for (let index = 0; index < channel.length; index += 1) channel[index] = Math.random() * 2 - 1
  noiseBuffers.set(ctx, buffer)
  return buffer
}

function metallicBuffer(ctx: AudioContext): AudioBuffer {
  const cached = metallicBuffers.get(ctx)
  if (cached !== undefined) return cached
  const rate = ctx.sampleRate || 44100
  const length = Math.max(1, Math.floor(rate * 0.5))
  const buffer = ctx.createBuffer(1, length, rate)
  const channel = buffer.getChannelData(0)
  const freqs = [304, 417, 543, 681, 837, 1022]
  const twoPiOverSr = (2 * Math.PI) / rate
  for (let index = 0; index < length; index += 1) {
    let sum = 0
    for (let k = 0; k < freqs.length; k += 1) {
      sum += Math.sin(index * freqs[k]! * twoPiOverSr) >= 0 ? 1 : -1
    }
    const metal = sum / freqs.length
    const air = (Math.random() * 2 - 1) * 0.45
    channel[index] = metal * 0.72 + air * 0.38
  }
  metallicBuffers.set(ctx, buffer)
  return buffer
}

function quantizeBuffer(source: AudioBuffer, ctx: AudioContext, holdSamples: number, levels: number): AudioBuffer {
  const length = source.length
  const out = ctx.createBuffer(1, length, source.sampleRate || 44100)
  const src = source.getChannelData(0)
  const dst = out.getChannelData(0)
  let held = 0
  for (let i = 0; i < length; i += 1) {
    if (i % holdSamples === 0) {
      held = Math.round((src[i] ?? 0) * levels) / levels
    }
    dst[i] = held
  }
  return out
}

function crunchNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const cached = crunchNoiseBuffers.get(ctx)
  if (cached !== undefined) return cached
  const buffer = quantizeBuffer(noiseBuffer(ctx), ctx, 2, 48)
  crunchNoiseBuffers.set(ctx, buffer)
  return buffer
}

function crunchMetallicBuffer(ctx: AudioContext): AudioBuffer {
  const cached = crunchMetallicBuffers.get(ctx)
  if (cached !== undefined) return cached
  const buffer = quantizeBuffer(metallicBuffer(ctx), ctx, 2, 48)
  crunchMetallicBuffers.set(ctx, buffer)
  return buffer
}

function noiseHit(
  ctx: AudioContext,
  out: AudioNode,
  time: number,
  velocity: number,
  decay: number,
  highpass: number | null,
  onGain?: (gain: GainNode) => void,
  metallic = false,
  crunch = false,
): ScheduledNote {
  const source = ctx.createBufferSource()
  source.buffer = crunch
    ? (metallic ? crunchMetallicBuffer(ctx) : crunchNoiseBuffer(ctx))
    : (metallic ? metallicBuffer(ctx) : noiseBuffer(ctx))
  const gain = ctx.createGain()
  const peak = amplitude(velocity)
  gain.gain.setValueAtTime(peak, time)
  gain.gain.exponentialRampToValueAtTime(0.001, time + decay)
  let filter: BiquadFilterNode | undefined
  if (highpass === null) {
    source.connect(gain)
  } else {
    filter = ctx.createBiquadFilter()
    filter.type = 'highpass'
    filter.frequency.setValueAtTime(highpass, time)
    source.connect(filter)
    filter.connect(gain)
  }
  gain.connect(out)
  disconnectOnEnded(source, [gain])
  source.start(time)
  source.stop(time + decay + 0.02)
  onGain?.(gain)
  return RING_OUT
}

/**
 * A drum hit is a one-shot: it rings for its own length and ignores note-off.
 * Cutting it at the end of a sixteenth-note step clipped kicks and cymbals.
 */
const RING_OUT: ScheduledNote = { stop() {} }

interface SweepVoice {
  type: OscillatorType
  /** Pitch falls from `from` to `to` Hz over `sweep` seconds. */
  from: number
  to: number
  sweep: number
  decay: number
  level: number
}

interface NoiseVoice {
  decay: number
  highpass: number
  level: number
}

/** One synthesized drum kit: the same eight pieces, voiced differently. */
export interface DrumKit {
  id: string
  label: string
  description: string
  kick: SweepVoice
  tom: SweepVoice
  snare: { type: SynthWaveform; pitch: number; toneDecay: number; noiseDecay: number; highpass: number }
  clap: { decay: number; highpass: number }
  rim: { pitch: number; decay: number; filterHz: number }
  hat: NoiseVoice
  openHat: NoiseVoice
  cymbal: NoiseVoice
}

export const DEFAULT_DRUM_KIT = 'classic'

export const DRUM_KITS: readonly DrumKit[] = [
  {
    id: 'classic',
    label: '电子鼓',
    description: '干净利落的通用电子鼓',
    kick: { type: 'sine', from: 155, to: 46, sweep: 0.12, decay: 0.24, level: 1.45 },
    tom: { type: 'sine', from: 115, to: 68, sweep: 0.16, decay: 0.2, level: 1.25 },
    snare: { type: 'triangle', pitch: 50, toneDecay: 0.08, noiseDecay: 0.16, highpass: 1200 },
    clap: { decay: 0.18, highpass: 1300 },
    rim: { pitch: 76, decay: 0.035, filterHz: 2400 },
    hat: { decay: 0.05, highpass: 6200, level: 0.72 },
    openHat: { decay: 0.26, highpass: 5600, level: 0.78 },
    cymbal: { decay: 0.45, highpass: 4200, level: 0.85 },
  },
  {
    id: '808',
    label: '808',
    description: '长尾低频底鼓、清脆军鼓和细亮的镲',
    kick: { type: 'sine', from: 130, to: 40, sweep: 0.09, decay: 0.55, level: 1.5 },
    tom: { type: 'sine', from: 150, to: 90, sweep: 0.2, decay: 0.32, level: 1.2 },
    snare: { type: 'triangle', pitch: 55, toneDecay: 0.1, noiseDecay: 0.2, highpass: 2200 },
    clap: { decay: 0.24, highpass: 1100 },
    rim: { pitch: 81, decay: 0.03, filterHz: 3200 },
    hat: { decay: 0.035, highpass: 8500, level: 0.65 },
    openHat: { decay: 0.32, highpass: 7800, level: 0.7 },
    cymbal: { decay: 0.7, highpass: 6000, level: 0.75 },
  },
  {
    id: 'lofi',
    label: '磁带 Lo-Fi',
    description: '发闷、偏短、高频收敛的磁带质感',
    kick: { type: 'sine', from: 105, to: 48, sweep: 0.1, decay: 0.2, level: 1.3 },
    tom: { type: 'sine', from: 100, to: 62, sweep: 0.14, decay: 0.18, level: 1.1 },
    snare: { type: 'triangle', pitch: 47, toneDecay: 0.09, noiseDecay: 0.13, highpass: 650 },
    clap: { decay: 0.14, highpass: 900 },
    rim: { pitch: 72, decay: 0.04, filterHz: 1700 },
    hat: { decay: 0.04, highpass: 3800, level: 0.6 },
    openHat: { decay: 0.2, highpass: 3400, level: 0.62 },
    cymbal: { decay: 0.32, highpass: 2800, level: 0.65 },
  },
  {
    id: 'chip',
    label: '8-Bit',
    description: '方波鼓和极短的噪声，红白机味道',
    kick: { type: 'square', from: 240, to: 55, sweep: 0.06, decay: 0.1, level: 0.8 },
    tom: { type: 'square', from: 300, to: 120, sweep: 0.08, decay: 0.12, level: 0.7 },
    snare: { type: 'square', pitch: 64, toneDecay: 0.04, noiseDecay: 0.07, highpass: 2500 },
    clap: { decay: 0.06, highpass: 3000 },
    rim: { pitch: 88, decay: 0.02, filterHz: 5000 },
    hat: { decay: 0.018, highpass: 9500, level: 0.6 },
    openHat: { decay: 0.09, highpass: 9000, level: 0.6 },
    cymbal: { decay: 0.16, highpass: 7000, level: 0.6 },
  },
  {
    id: '12bit',
    label: '12-Bit 复古',
    description: '模拟老式 EPROM 鼓机的低采样颗粒与 12-bit 阶梯冲击力',
    kick: { type: 'sine', from: 148, to: 44, sweep: 0.1, decay: 0.26, level: 1.55 },
    tom: { type: 'triangle', from: 135, to: 74, sweep: 0.15, decay: 0.22, level: 1.25 },
    snare: { type: 'triangle', pitch: 53, toneDecay: 0.09, noiseDecay: 0.18, highpass: 1650 },
    clap: { decay: 0.2, highpass: 1500 },
    rim: { pitch: 79, decay: 0.032, filterHz: 2900 },
    hat: { decay: 0.045, highpass: 5400, level: 0.76 },
    openHat: { decay: 0.24, highpass: 4800, level: 0.82 },
    cymbal: { decay: 0.42, highpass: 3800, level: 0.84 },
  },
]

export function getDrumKit(id?: string): DrumKit {
  return DRUM_KITS.find((kit) => kit.id === id) ?? DRUM_KITS[0]!
}

function sweepHit(ctx: AudioContext, out: AudioNode, time: number, velocity: number, voice: SweepVoice, crunch = false): ScheduledNote {
  const oscillator = ctx.createOscillator()
  oscillator.type = voice.type
  oscillator.frequency.setValueAtTime(voice.from, time)
  oscillator.frequency.exponentialRampToValueAtTime(voice.to, time + voice.sweep)
  const gain = ctx.createGain()
  gain.gain.setValueAtTime(amplitude(velocity) * voice.level, time)
  gain.gain.exponentialRampToValueAtTime(0.001, time + voice.decay)
  let tail: AudioNode = gain
  if (crunch && typeof ctx.createWaveShaper === 'function') {
    const shaper = ctx.createWaveShaper()
    shaper.curve = getBitcrushCurve()
    oscillator.connect(shaper)
    shaper.connect(gain)
  } else {
    oscillator.connect(gain)
  }
  tail.connect(out)
  disconnectOnEnded(oscillator, [tail])
  oscillator.start(time)
  oscillator.stop(time + voice.decay + 0.02)
  return RING_OUT
}

function chokeOpenHat(ctx: AudioContext, time: number): void {
  const ringing = activeOpenHats.get(ctx)
  if (ringing !== undefined && ringing.startAt <= time && ringing.stopAt > time + 0.005) {
    ringing.gain.gain.cancelScheduledValues(time)
    ringing.gain.gain.linearRampToValueAtTime(0.0001, time + 0.012)
    activeOpenHats.delete(ctx)
  }
}

function playDrum(
  ctx: AudioContext,
  out: AudioNode,
  time: number,
  piece: DrumPiece,
  velocity: number,
  kit: DrumKit,
): ScheduledNote {
  const crunch = kit.id === '12bit'
  switch (piece) {
    case 'kick':
      return sweepHit(ctx, out, time, velocity, kit.kick, crunch)
    case 'tom':
      return sweepHit(ctx, out, time, velocity, kit.tom, crunch)
    case 'snare':
      tone(ctx, out, time, kit.snare.pitch, velocity, {
        type: kit.snare.type,
        attack: 0.001,
        decay: kit.snare.toneDecay,
        sustain: 0,
        release: 0.04,
        ...(crunch ? { drive: 0.35 } : {}),
      }).stop(time + kit.snare.toneDecay)
      return noiseHit(ctx, out, time, velocity, kit.snare.noiseDecay, kit.snare.highpass, undefined, false, crunch)
    case 'clap':
      noiseHit(ctx, out, time, velocity * 0.85, 0.025, kit.clap.highpass + 200, undefined, false, crunch)
      noiseHit(ctx, out, time + 0.012, velocity * 0.9, 0.03, kit.clap.highpass + 200, undefined, false, crunch)
      return noiseHit(ctx, out, time + 0.024, velocity, kit.clap.decay, kit.clap.highpass, undefined, false, crunch)
    case 'rim':
      tone(ctx, out, time, kit.rim.pitch, velocity * 1.1, {
        type: 'square',
        attack: 0.001,
        decay: kit.rim.decay,
        sustain: 0,
        release: 0.02,
        filterHz: kit.rim.filterHz,
        resonance: 6,
        ...(crunch ? { drive: 0.3 } : {}),
      }).stop(time + kit.rim.decay)
      return RING_OUT
    case 'hat':
      chokeOpenHat(ctx, time)
      return noiseHit(ctx, out, time, velocity * kit.hat.level, kit.hat.decay, kit.hat.highpass, undefined, kit.id !== 'chip', crunch)
    case 'openHat':
      chokeOpenHat(ctx, time)
      return noiseHit(ctx, out, time, velocity * kit.openHat.level, kit.openHat.decay, kit.openHat.highpass, (gain) => {
        activeOpenHats.set(ctx, { gain, startAt: time, stopAt: time + kit.openHat.decay })
      }, kit.id !== 'chip', crunch)
    case 'cymbal':
      tone(ctx, out, time, 84, velocity * 0.5, {
        type: 'square',
        detuneCents: [-19, 23],
        attack: 0.002,
        decay: kit.cymbal.decay * 0.4,
        sustain: 0,
        release: 0.15,
        filterHz: Math.min(16000, kit.cymbal.highpass + 3300),
      }).stop(time + kit.cymbal.decay * 0.4)
      return noiseHit(ctx, out, time, velocity * kit.cymbal.level, kit.cymbal.decay, kit.cymbal.highpass, undefined, kit.id !== 'chip', crunch)
    default: {
      const unexpected: never = piece
      throw new Error(`unexpected drum ${String(unexpected)}`)
    }
  }
}

export type { BuiltinId } from '../model.ts'

function playBuiltin(
  id: BuiltinId,
  ctx: AudioContext,
  out: AudioNode,
  time: number,
  pitch: number,
  velocity: number,
  patch?: SynthPatch,
  variant?: string,
  glideFromPitch?: number,
): ScheduledNote {
  if (id === 'drums') {
    const piece = drumPiece(pitch)
    if (piece === null) return silence()
    return playDrum(ctx, out, time, piece, velocity, getDrumKit(variant))
  }
  const glideOpt = glideFromPitch !== undefined ? { glideFromPitch } : {}
  if (patch !== undefined) {
    return tone(ctx, out, time, pitch, velocity, { ...patchToToneOptions(patch), ...glideOpt })
  }
  switch (id) {
    case 'lead':
      return tone(ctx, out, time, pitch, velocity, {
        type: 'sawtooth',
        attack: 0.01,
        decay: 0.12,
        sustain: 0.55,
        release: 0.08,
        ...glideOpt,
      })
    case 'bass':
      return tone(ctx, out, time, pitch, velocity, {
        type: 'square',
        attack: 0.005,
        decay: 0.18,
        sustain: 0.45,
        release: 0.06,
        filterHz: 420,
        ...glideOpt,
      })
    case 'pad':
      return tone(ctx, out, time, pitch, velocity, {
        type: 'sine',
        detuneCents: [-7, 7],
        attack: 0.08,
        decay: 0.2,
        sustain: 0.75,
        release: 0.2,
        ...glideOpt,
      })
    case 'keys':
      return tone(ctx, out, time, pitch, velocity, {
        type: 'triangle',
        attack: 0.005,
        decay: 0.35,
        sustain: 0.15,
        release: 0.12,
        ...glideOpt,
      })
    case 'acid':
    case 'pluck':
    case 'chip':
    case 'bell':
      return tone(ctx, out, time, pitch, velocity, { ...patchToToneOptions(resolveSynthPatch(id)), ...glideOpt })
    default: {
      const unexpected: never = id
      throw new Error(`unexpected instrument ${String(unexpected)}`)
    }
  }
}

function builtin(id: BuiltinId): Instrument {
  return {
    id,
    kind: 'synth',
    noteOn(ctx, out, time, pitch, velocity, patch, variant, glideFromPitch) {
      return playBuiltin(id, ctx, out, time, pitch, velocity, patch, variant, glideFromPitch)
    },
  }
}

for (const id of BUILTIN_IDS) {
  registerInstrument(builtin(id))
}
