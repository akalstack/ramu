import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { dirname } from 'node:path'
import { z } from 'zod'

const MAX_NAME = 60

/** Where this computer keeps the name it was given. */
export interface NameSources {
  platform: NodeJS.Platform
  /** macOS's own record, the name it goes by on the local network. */
  macName(): string
  /** Linux's `/etc/hostname`. */
  linuxName(): string
  /** What the system answers to right now. */
  networkName(): string
}

const sources: NameSources = {
  platform: process.platform,
  macName: () =>
    execFileSync('/usr/sbin/scutil', ['--get', 'LocalHostName'], {
      encoding: 'utf8',
      timeout: 2_000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }),
  linuxName: () => readFileSync('/etc/hostname', 'utf8'),
  networkName: hostname,
}

/**
 * The name this computer was given, which stays the same on every network. On macOS and Linux a VPN or a router can
 * change what `hostname` answers, to an internal address for one, so it is asked only when there is no name of its own.
 * Windows answers with the computer's own name. Null when only the network's answer is left.
 */
export function givenName(from: NameSources = sources): string | null {
  try {
    const name =
      from.platform === 'darwin'
        ? from.macName()
        : from.platform === 'linux'
          ? from
              .linuxName()
              .split('\n')
              .find((line) => line.trim() && !line.trim().startsWith('#'))
          : from.networkName()
    const given = name?.trim().replace(/\.local$/i, '') ?? ''
    // What Linux installers leave when no name was chosen.
    return given && !/^localhost(\.localdomain)?$/i.test(given) ? given : null
  } catch {
    return null
  }
}

/** How long a name is kept before it is read again, so renaming the computer shows without a restart. */
const NAME_FRESH_MS = 60_000
let known: { name: string; at: number } | null = null

/** The computer's own name. A read that fails keeps the last one, rather than falling back to the network's. */
export function systemHostName(): string {
  if (!known || Date.now() - known.at > NAME_FRESH_MS) {
    const name = givenName() ?? known?.name ?? hostname().replace(/\.local$/i, '')
    known = { name: name || 'Ramu host', at: Date.now() }
  }
  return known.name
}

/** A name a person typed: one line, no control characters, bounded; empty means none. */
export const cleanHostName = (name: string) =>
  name
    .replace(/\s+/g, ' ')
    // eslint-disable-next-line no-control-regex -- strips control characters on purpose
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, MAX_NAME)

export const hostNameInput = z.string().max(200).nullable()

/**
 * What this host is called wherever it names itself: to devices that pair or find it nearby, on the Ramu account, and
 * to hosts that start threads here. The person may choose it; without a choice it is the computer's own name.
 */
export class HostName {
  private chosen: string | null | undefined

  constructor(private readonly path: string) {}

  custom(): string | null {
    if (this.chosen !== undefined) return this.chosen
    try {
      const saved = JSON.parse(readFileSync(this.path, 'utf8')) as { name?: unknown }
      this.chosen = typeof saved.name === 'string' && cleanHostName(saved.name) ? cleanHostName(saved.name) : null
    } catch {
      this.chosen = null
    }
    return this.chosen
  }

  display(): string {
    return this.custom() ?? systemHostName()
  }

  /** Chooses a name, or with `null` (or nothing but spaces) goes back to the computer's own. */
  set(name: string | null): void {
    const next = name === null ? null : cleanHostName(name) || null
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 })
    writeFileSync(this.path, JSON.stringify({ name: next }), { mode: 0o600 })
    this.chosen = next
  }

  info(): { name: string; systemName: string; custom: boolean } {
    return { name: this.display(), systemName: systemHostName(), custom: this.custom() !== null }
  }
}

let current: HostName | null = null

/** Makes `names` the host's name for the whole service; done once at startup. */
export function useHostName(names: HostName): void {
  current = names
}

/** What this host is called, for services that name it to other hosts. */
export const hostDisplayName = () => current?.display() ?? systemHostName()
