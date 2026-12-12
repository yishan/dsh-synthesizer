import { translate, type MessageKey } from '../shared/i18n/translate.ts'
import { getLocale } from './locale-store.ts'

export type { MessageKey } from '../shared/i18n/translate.ts'
export { getLocale, getLocaleSetting, resetLocaleCache, setLocaleSetting, subscribeLocale } from './locale-store.ts'
export type { Locale, LocaleSetting } from './local-state.ts'

export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  return translate(getLocale(), key, vars)
}
