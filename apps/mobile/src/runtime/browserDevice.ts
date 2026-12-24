// Which browser and system a user agent names, so a host's device list says "Safari on iOS" and not only "a browser".
import type { DeviceOs } from '@ramu/shared/types'

const BROWSERS: [RegExp, string][] = [
  [/\bEdg(?:e|A|iOS)?\//, 'Edge'],
  [/\bOPR\//, 'Opera'],
  [/\b(?:Firefox|FxiOS)\//, 'Firefox'],
  [/\b(?:Chrome|CriOS)\//, 'Chrome'],
  [/\bSafari\//, 'Safari'],
]

const SYSTEMS: [RegExp, DeviceOs['os'], string, DeviceOs['form']][] = [
  [/\biPad\b/, 'ipados', 'iPadOS', 'tablet'],
  [/\biPhone\b/, 'ios', 'iOS', 'phone'],
  [/\bAndroid\b(?!.*\bMobile\b)/, 'android', 'Android', 'tablet'],
  [/\bAndroid\b/, 'android', 'Android', 'phone'],
  [/\bMacintosh\b/, 'macos', 'macOS', 'computer'],
  [/\bWindows\b/, 'windows', 'Windows', 'computer'],
  [/\b(?:Linux|CrOS)\b/, 'linux', 'Linux', 'computer'],
]

export function browserDevice(userAgent: string, touchPoints = 0): { name: string; os: DeviceOs } {
  const browser = BROWSERS.find(([pattern]) => pattern.test(userAgent))?.[1] ?? 'Browser'
  // Safari on an iPad calls itself a Mac; no Mac has a touch screen.
  const agent = touchPoints > 1 && /\bMacintosh\b/.test(userAgent) ? 'iPad' : userAgent
  const [, os, system, form] = SYSTEMS.find(([pattern]) => pattern.test(agent)) ?? [null, 'unknown', '', 'computer']
  return {
    name: system ? `${browser} on ${system}` : browser,
    os: { os, form, model: browser } as DeviceOs,
  }
}
