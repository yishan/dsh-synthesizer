import { useEffect, useState, useSyncExternalStore } from 'react'
import { ARP_DIRECTIONS, ARP_OCTAVES, ARP_RATES, BEATS_PER_BAR, DEFAULT_ARP, type Track } from '../model.ts'
import { performedNotes } from '../shared/arpeggiator.ts'
import { getEngine } from './engine.ts'
import { t } from './i18n.ts'
import { ROOT_NOTES } from './presets.ts'
import { getProjectStore } from './project-store.ts'
import { rangeFill } from './styles.ts'

export function ArpSwitch({ track }: { track: Track }) {
  const enabled = track.arp?.enabled ?? false
  return (
    <label className="dsyn-label dsyn-arp-switch">
      {t('arp.name')}
      <button type="button" role="switch" aria-label={t('arp.name')} aria-checked={enabled}
        className={`dsyn-switch${enabled ? ' is-on' : ''}`}
        onClick={() => getProjectStore().updateArp(track.id, { enabled: !enabled })}>
        <span className="dsyn-switch-thumb" />
      </button>
    </label>
  )
}

function Choices<T extends string | number>({ label, items, value, change, format }: {
  label: string; items: readonly T[]; value: T; change: (item: T) => void; format: (item: T) => string
}) {
  return (
    <div className="dsyn-label">
      {label}
      <div className="dsyn-seg" role="group" aria-label={label}>
        {items.map(item => (
          <button key={item} type="button" aria-pressed={item === value} onClick={() => change(item)}>
            {format(item)}
          </button>
        ))}
      </div>
    </div>
  )
}

export function ArpControls({ track, playing, swing }: { track: Track; playing: boolean; swing?: number }) {
  const store = getProjectStore()
  const arp = track.arp ?? DEFAULT_ARP
  return (
    <div className="dsyn-arp" role="group" aria-label={t('arp.name')}>
      <div className="dsyn-arp-controls">
        <Choices label={t('arp.direction')} items={ARP_DIRECTIONS} value={arp.direction}
          change={direction => store.updateArp(track.id, { direction })} format={id => t(`arp.${id}`)} />
        <Choices label={t('arp.rate')} items={ARP_RATES} value={arp.rate}
          change={rate => store.updateArp(track.id, { rate })} format={rate => '1/' + rate} />
        <Choices label={t('arp.octaves')} items={ARP_OCTAVES} value={arp.octaves}
          change={octaves => store.updateArp(track.id, { octaves })} format={String} />
        <label className="dsyn-label dsyn-arp-gate">
          {t('arp.gate')}
          <input aria-label={t('arp.gate')} aria-valuetext={arp.gate + '%'} type="range" min={5} max={100}
            value={arp.gate} className="dsyn-range" style={rangeFill(arp.gate, 5, 100)}
            onChange={e => store.updateArp(track.id, { gate: Number(e.target.value) })} />
          <output>{arp.gate}%</output>
        </label>
      </div>
      <Sequence track={track} playing={playing} swing={swing} />
    </div>
  )
}

function Sequence({ track, playing, swing }: { track: Track; playing: boolean; swing?: number }) {
  const engine = getEngine()
  const live = useSyncExternalStore(engine.subscribeLiveSequence, engine.getLiveSequence)
  const held = live?.trackId === track.id ? live : null
  const [clock, setBeat] = useState(() => engine.getCurrentBeat())
  useEffect(() => {
    const refresh = () => setBeat(engine.getCurrentBeat())
    refresh()
    const unsubscribe = engine.onPositionChange(refresh)
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const timer = playing ? setInterval(refresh, reduced.matches ? 200 : 40) : undefined
    return () => { clearInterval(timer); unsubscribe() }
  }, [engine, playing])
  const beat = held?.beat ?? clock
  const notes = held?.notes ?? performedNotes(track, swing)
  if (!notes.length) return <div className="dsyn-caption">{t('arp.empty')}</div>
  const position = playing || beat > 0 ? beat : notes[0].startBeat
  const bar = Math.floor(position / BEATS_PER_BAR) * BEATS_PER_BAR
  const visible = notes.filter(n => n.startBeat < bar + BEATS_PER_BAR && n.startBeat + n.durationBeats > bar)
  const low = Math.min(...visible.map(n => n.pitch))
  const range = Math.max(...visible.map(n => n.pitch)) - low
  const label = (pitch: number) => ROOT_NOTES[pitch % 12].name + (Math.floor(pitch / 12) - 1)
  const dense = visible.some((n, i) => i > 0 && n.startBeat - visible[i-1].startBeat < 0.19)
  return (
    <div className={dense ? 'dsyn-arp-seq is-dense' : 'dsyn-arp-seq'} role="img" aria-label={t('arp.bar', { n: bar / BEATS_PER_BAR + 1 }) + ' ' + visible.map(n => label(n.pitch)).join(' ')}>
      {visible.map(n => {
        const end = n.startBeat + n.durationBeats
        const active = (playing || held !== null) && beat >= n.startBeat && beat < end
        return (
          <div key={n.startBeat} className={active ? 'is-active' : ''} title={label(n.pitch)}
            style={{ left: (n.startBeat - bar) * 25 + '%', width: n.durationBeats * 25 + '%',
              bottom: 5 + (range ? (n.pitch - low) / range * 28 : 14) }}>
            <span>{label(n.pitch)}</span>
          </div>
        )
      })}
    </div>
  )
}
