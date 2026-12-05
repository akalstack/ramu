// Which brand mark the desktop, the phone and the site show beside a forge, platform or service's name.
import type { ForgeService } from './types/forge'

/** Every brand whose mark ships in `apps/web/src/assets/brands/`. */
export const BRAND_IDS = [
  'github',
  'gitlab',
  'bitbucket',
  'azure-devops',
  'vercel',
  'netlify',
  'cloudflare',
  'fly',
  'railway',
  'neon',
  'postgres',
  'sentry',
  'expo',
  'appstore',
  'googleplay',
  'google',
  'gemini',
  'elevenlabs',
  'supabase',
  'grafana',
  'godot',
  'unity',
  'notion',
  'linear',
  'figma',
  'stripe',
  'atlassian',
  'microsoft',
  'slack',
  'telegram',
  'discord',
  'whatsapp',
  'gmail',
  'google-calendar',
  'google-drive',
  'google-docs',
  'google-sheets',
  'google-slides',
  'outlook',
  'onedrive',
  'sharepoint',
  'teams',
  'upstash',
  'salesforce',
] as const

export type BrandId = (typeof BRAND_IDS)[number]

/** The generic shape a brand without a mark falls back to, so a new adapter never leaves a gap. */
export type BrandFallback = 'git' | 'cloud' | 'database' | 'service'

const FORGE_BRANDS: Record<ForgeService, BrandId> = {
  github: 'github',
  gitlab: 'gitlab',
  bitbucket: 'bitbucket',
  azure: 'azure-devops',
}

export function forgeBrand(service: ForgeService): BrandId {
  return FORGE_BRANDS[service]
}
