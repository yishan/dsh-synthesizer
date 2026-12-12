import { loadSettings, saveSettings, type Locale, type LocaleSetting } from './local-state.ts'

const listeners = new Set<() => void>()
let cachedSetting: LocaleSetting | undefined
let stopWatching: (() => void) | undefined

function normalize(lang?: string): Locale | undefined {
  const code = lang?.trim().toLowerCase().split('-')[0]
  if (code === 'en') return 'en'
  if (code === 'zh') return 'zh-CN'
}

export function getLocaleSetting(): LocaleSetting {
  return cachedSetting ??= loadSettings().locale
}

export function getLocale(): Locale {
  const setting = getLocaleSetting()
  if (setting !== 'auto') return setting
  if (typeof document === 'undefined') return 'zh-CN'
  return normalize(document.documentElement?.lang) ?? normalize(globalThis.navigator?.language) ?? 'zh-CN'
}

function notify(): void {
  for (const listener of listeners) listener()
}

function syncWatcher(): void {
  if (!listeners.size || getLocaleSetting() !== 'auto') {
    stopWatching?.()
    stopWatching = undefined
    return
  }
  if (stopWatching || typeof window === 'undefined' || typeof document === 'undefined') return
  const observer = typeof MutationObserver === 'undefined' ? undefined : new MutationObserver(notify)
  observer?.observe(document.documentElement, { attributeFilter: ['lang'] })
  window.addEventListener('languagechange', notify)
  stopWatching = () => {
    observer?.disconnect()
    window.removeEventListener('languagechange', notify)
  }
}

export function setLocaleSetting(setting: LocaleSetting): void {
  cachedSetting = setting
  saveSettings({ locale: setting })
  syncWatcher()
  notify()
}

export function resetLocaleCache(): void {
  cachedSetting = loadSettings().locale
  syncWatcher()
  notify()
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener)
  syncWatcher()
  return () => {
    listeners.delete(listener)
    syncWatcher()
  }
}
