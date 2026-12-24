/** What a new chat shows before its first message, the same on the desktop and the phone. */

type Translate = (text: string, values?: Record<string, string | number>) => string

export function chatGreeting(hour: number, t: Translate): string {
  if (hour < 5 || hour >= 18) return t('Good evening')
  if (hour < 12) return t('Good morning')
  return t('Good afternoon')
}
