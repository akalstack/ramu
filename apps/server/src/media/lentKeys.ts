// Keys a signed-in provider already holds for a media service, so the same key is never asked for twice.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { MediaService } from '@ramu/shared/types/media'
import { providerLoginKey, providerVariable } from '../providers/providerBinaries'
import type { SharedMediaKey } from './mediaAccounts'

/** The Google key OpenCode's own `/connect` saved for its default login, which lives in OpenCode's data folder. */
export function opencodeGoogleKey(env: NodeJS.ProcessEnv = process.env): string | null {
  const data = env.XDG_DATA_HOME || join(homedir(), '.local', 'share')
  try {
    const google: unknown = JSON.parse(readFileSync(join(data, 'opencode', 'auth.json'), 'utf8'))?.google
    if (!google || typeof google !== 'object') return null
    const { type, key } = google as { type?: unknown; key?: unknown }
    return type === 'api' && typeof key === 'string' && key.trim() ? key.trim() : null
  } catch {
    return null
  }
}

/** Antigravity's Gemini key first, then one OpenCode runs Google models on. */
export function lentMediaKey(
  service: MediaService,
  opencodeKey: () => string | null = opencodeGoogleKey,
): SharedMediaKey | null {
  if (service !== 'gemini') return null
  const antigravity = providerVariable('antigravity', 'GEMINI_API_KEY')
  if (antigravity) return { token: antigravity, from: 'Antigravity' }
  const opencode =
    providerLoginKey('opencode', 'GEMINI_API_KEY') ?? providerVariable('opencode', 'GEMINI_API_KEY') ?? opencodeKey()
  return opencode ? { token: opencode, from: 'OpenCode' } : null
}
