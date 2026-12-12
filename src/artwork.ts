import type { Project } from './model.ts'

/** Stable across rename, duplication, mute/solo and transport changes. No new project fields. */
export function artworkSeed(project: Project): number {
  let hash = 2166136261
  const mix = (n: number) => { hash = Math.imul(hash ^ n, 16777619) }
  const text = (value: string) => {
    mix(value.length)
    for (let i = 0; i < value.length; i++) mix(value.charCodeAt(i))
  }
  mix(project.bpm)
  mix(project.bars)
  mix(Math.round((project.swing ?? 0) * 10000))
  mix(project.scaleRoot ?? 0)
  text(project.scaleId ?? '')
  for (const track of project.tracks) {
    text(track.instrumentId)
    text(track.kit ?? '')
    for (const [key, value] of Object.entries(track.synth ?? {}).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
      if (value === undefined) continue
      text(key)
      text(String(value))
    }
    if (track.arp?.enabled) {
      text(track.arp.direction)
      mix(track.arp.rate)
      mix(track.arp.octaves)
      mix(track.arp.gate)
    }
    mix(track.notes.length)
    for (const n of track.notes) {
      mix(n.startBeat * 4)
      mix(n.durationBeats * 4)
      mix(n.pitch)
      mix(n.velocity)
    }
  }
  return hash >>> 0
}
