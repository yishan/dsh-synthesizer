import { afterEach, describe, expect, it, vi } from 'vitest'
import { zhCN } from '../src/shared/i18n/zh-CN.ts'
import { en } from '../src/shared/i18n/en.ts'
import { translate, type MessageKey } from '../src/shared/i18n/translate.ts'
import { getLocale, getLocaleSetting, resetLocaleCache, setLocaleSetting, subscribeLocale, t } from '../src/client/i18n.ts'
import { DRUM_KITS, drumKitLabel, drumPieceLabel, instrumentLabel } from '../src/client/instruments.ts'
import { drumPatternLabel, presetLabel, presetsFor, SCALES, scaleName, SONG_PRESETS, songPresetTitle } from '../src/client/presets.ts'

describe('i18n', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    setLocaleSetting('auto')
  })

  it('defaults to zh-CN in headless environment and switches to en', () => {
    expect(getLocale()).toBe('zh-CN')
    expect(t('panel.title')).toBe('合成器')

    setLocaleSetting('en')
    expect(getLocale()).toBe('en')
    expect(t('panel.title')).toBe('Synthesizer')
  })

  it('interpolates template variables in both locales', () => {
    setLocaleSetting('zh-CN')
    expect(t('project.barsUnit', { n: 4 })).toBe('4 小节')

    setLocaleSetting('en')
    expect(t('project.barsUnit', { n: 4 })).toBe('4 bars')
  })

  it('localizes instruments, drum kits, presets, scales, and demo songs', () => {
    setLocaleSetting('en')
    expect(instrumentLabel('lead')).toBe('Lead')
    expect(drumPieceLabel(36)).toBe('Kick')
    expect(drumKitLabel(DRUM_KITS[0]!)).toBe('Classic')
    expect(drumKitLabel(DRUM_KITS.find((k) => k.id === '12bit')!)).toBe('12-Bit ROM')
    expect(t('synth.wave.organ')).toBe('Organ')
    expect(t('synth.wave.glass')).toBe('Glass')
    expect(t('synth.wave.reed')).toBe('Reed')
    expect(t('synth.wave.brass')).toBe('Brass')
    expect(presetLabel(presetsFor('lead')[0]!)).toBe('Supersaw Lead')
    expect(presetLabel(presetsFor('keys').find((p) => p.id === 'keys-drawbar')!)).toBe('Drawbar Organ')
    expect(presetLabel(presetsFor('bell').find((p) => p.id === 'bell-ppg')!)).toBe('PPG Glass Wave')
    expect(presetLabel(presetsFor('lead').find((p) => p.id === 'lead-brass')!)).toBe('Analog Brass')
    expect(presetLabel(presetsFor('keys').find((p) => p.id === 'keys-reed')!)).toBe('Reed Clav')
    expect(presetLabel(presetsFor('bass').find((p) => p.id === 'bass-meridian')!)).toBe('Pulse Meridian')
    expect(presetLabel(presetsFor('pad').find((p) => p.id === 'pad-cathedral')!)).toBe('Glass Cathedral')
    expect(presetLabel(presetsFor('acid').find((p) => p.id === 'acid-foundry')!)).toBe('Acid Foundry')
    expect(presetLabel(presetsFor('pad').find((p) => p.id === 'pad-solaris')!)).toBe('Solaris Drift')
    expect(presetLabel(presetsFor('keys').find((p) => p.id === 'keys-dub')!)).toBe('Subterranean Dub')
    expect(drumPatternLabel({ id: 'dub', label: 'Dub Techno 脉动' })).toBe('Dub Techno Pulse')
    expect(scaleName(SCALES[0]!)).toBe('Natural Minor')
    expect(songPresetTitle(SONG_PRESETS[0]!)).toBe('Neon Drive')
  })
})

describe('shared dictionaries', () => {
  it('has matching keys and placeholders in both locales', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(zhCN).sort())
    const params = (s: string) => [...new Set(s.match(/\{\w+\}/g))].sort()
    for (const key of Object.keys(zhCN) as MessageKey[]) {
      expect(params(en[key]), key).toEqual(params(zhCN[key]))
    }
  })

  it('keeps caller locales independent and treats inserted values as literal text', () => {
    expect(translate('en', 'panel.title')).toBe('Synthesizer')
    expect(translate('zh-CN', 'panel.title')).toBe('合成器')
    expect(translate('en', 'song.randomName', { root: '$&{scale}', scale: 'major' }))
      .toBe('Random · $&{scale} major')
    expect(translate('en', 'missing' as MessageKey)).toBe('missing')
  })
})

describe('client language preferences', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    setLocaleSetting('auto')
  })

  it('prioritizes document language, then browser language, then Chinese', () => {
    const root = { lang: ' EN-GB ' }
    const browser = { language: 'zh-Hant' }
    vi.stubGlobal('document', { documentElement: root })
    vi.stubGlobal('navigator', browser)
    expect(getLocale()).toBe('en')
    root.lang = 'fr'
    expect(getLocale()).toBe('zh-CN')
    browser.language = 'en-US'
    expect(getLocale()).toBe('en')
    browser.language = 'de'
    expect(getLocale()).toBe('zh-CN')
  })

  it('persists the actual selection even if the resolved language stays the same', () => {
    const data = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
    })
    vi.stubGlobal('document', { documentElement: { lang: 'en' } })
    setLocaleSetting('en')
    resetLocaleCache()
    expect(getLocaleSetting()).toBe('en')
    setLocaleSetting('auto')
    resetLocaleCache()
    expect(getLocaleSetting()).toBe('auto')
    expect(getLocale()).toBe('en')
    expect(JSON.parse(data.get('dsh-synthesizer:settings')!).locale).toBe('auto')
  })

  it('shares automatic listeners, suspends them in manual mode and releases them on unmount', () => {
    const root = { lang: 'zh' }
    const win = new EventTarget()
    const disconnect = vi.fn()
    const observe = vi.fn()
    let changed!: () => void
    vi.stubGlobal('document', { documentElement: root })
    vi.stubGlobal('window', win)
    vi.stubGlobal('MutationObserver', class {
      constructor(callback: () => void) { changed = callback }
      observe = observe
      disconnect = disconnect
    })
    const first = vi.fn(getLocale)
    const second = vi.fn(getLocale)
    const off1 = subscribeLocale(first)
    const off2 = subscribeLocale(second)
    try {
      expect(observe).toHaveBeenCalledTimes(1)
      expect(observe).toHaveBeenCalledWith(root, { attributeFilter: ['lang'] })
      root.lang = 'en'
      changed()
      expect(first).toHaveLastReturnedWith('en')
      off1()
      expect(disconnect).not.toHaveBeenCalled()
      setLocaleSetting('zh-CN')
      expect(second).toHaveLastReturnedWith('zh-CN')
      expect(disconnect).toHaveBeenCalledTimes(1)
      win.dispatchEvent(new Event('languagechange'))
      expect(second).toHaveBeenCalledTimes(2)
      setLocaleSetting('auto')
      expect(observe).toHaveBeenCalledTimes(2)
      win.dispatchEvent(new Event('languagechange'))
      expect(second).toHaveBeenCalledTimes(4)
    } finally {
      off1()
      off2()
    }
    expect(disconnect).toHaveBeenCalledTimes(2)
    win.dispatchEvent(new Event('languagechange'))
    expect(second).toHaveBeenCalledTimes(4)
    expect(first).toHaveBeenCalledTimes(1)
  })
})
