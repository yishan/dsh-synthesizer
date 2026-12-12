import { useSyncExternalStore } from 'react'
import { getLocale, getLocaleSetting, subscribeLocale } from './locale-store.ts'

export function useLocale() {
  return useSyncExternalStore(subscribeLocale, getLocale, getLocale)
}

// The selection can change even when the resolved language stays the same.
export function useLocaleSetting() {
  return useSyncExternalStore(subscribeLocale, getLocaleSetting, getLocaleSetting)
}
