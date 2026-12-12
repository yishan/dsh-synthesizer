import { en } from './en.ts'
import { zhCN, type MessageKey } from './zh-CN.ts'

export type { MessageKey }
const dictionaries = { 'zh-CN': zhCN, en }
export type Locale = keyof typeof dictionaries

export function translate(locale: Locale, key: MessageKey, vars?: Record<string, string | number>): string {
  const text = dictionaries[locale]?.[key] ?? zhCN[key] ?? key
  if (!vars) return text
  return text.replace(/\{(\w+)\}/g, (token, name: string) =>
    Object.hasOwn(vars, name) ? String(vars[name]) : token)
}
