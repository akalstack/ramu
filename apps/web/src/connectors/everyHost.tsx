import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { brandOf } from '@ramu/shared/brands'
import { displayName } from '@ramu/shared/browseCatalog'
import type { CustomizeKind, CustomizeRow } from '@ramu/shared/customizeList'
import { Blocks, BookOpen, Globe, Plug } from '@/icons'
import { notifyError } from '../chat/Notifications'
import { errorText } from '../lib/errors'
import type { ToolSettingsSection } from './openToolSettings'

export const SECTIONS: Record<
  CustomizeKind,
  { section: ToolSettingsSection; title: string; help: string; search: string; Icon: typeof Plug }
> = {
  plugin: {
    section: 'browse',
    title: 'Plugins',
    help: 'Plugins installed on your hosts. To find something new, choose one host.',
    search: 'Search plugins',
    Icon: Blocks,
  },
  connector: {
    section: 'connectors',
    title: 'Connectors',
    help: 'Services your hosts are signed in to. Each host keeps its own sign-in.',
    search: 'Search services',
    Icon: Plug,
  },
  mcp: {
    section: 'mcp',
    title: 'MCP servers',
    help: 'Tools from other services, on all your hosts. Each host keeps its own keys and sign-ins.',
    search: 'Search MCP servers',
    Icon: Globe,
  },
  skill: {
    section: 'skills',
    title: 'Skills',
    help: 'What agents know how to do, on all your hosts.',
    search: 'Search skills',
    Icon: BookOpen,
  },
}

export const iconOf = (row: CustomizeRow) => {
  const { Icon } = SECTIONS[row.kind]
  return row.kind !== 'skill' && brandOf(row.name) ? undefined : <Icon size={16} />
}
export const titleOf = (row: CustomizeRow) => row.title ?? displayName(row.name)

interface Job {
  key: string
  hostId: string
  error?: string
  retry: () => void
}

/**
 * What hosts are being asked to change, one entry per item and host: each ends by itself, and one that failed keeps its
 * reason and Try again beside it without undoing the others.
 */
export function useItemWork(nameOf: (hostId: string) => string, onChanged: (hostId: string) => void) {
  const [jobs, setJobs] = useState<Record<string, Job>>({})
  const running = useRef(new Set<string>())
  const shown = useRef(false)
  const latest = useRef({ nameOf, onChanged })
  latest.current = { nameOf, onChanged }
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
    }
  }, [])
  /** `changes` is the host whose lists change, when a change for a host that is away is kept on another. */
  const run = useCallback((key: string, hostId: string, work: () => Promise<unknown>, changes = hostId) => {
    const id = `${key}|${hostId}`
    if (running.current.has(id)) return
    running.current.add(id)
    const retry = () => run(key, hostId, work, changes)
    const without = (all: Record<string, Job>) => Object.fromEntries(Object.entries(all).filter(([own]) => own !== id))
    setJobs((all) => ({ ...all, [id]: { key, hostId, retry } }))
    void work()
      .then(
        () => setJobs(without),
        (reason: unknown) => {
          const error = errorText(reason)
          if (!shown.current) return notifyError(error, latest.current.nameOf(hostId))
          setJobs((all) => ({ ...all, [id]: { key, hostId, error, retry } }))
        },
      )
      .finally(() => {
        running.current.delete(id)
        latest.current.onChanged(changes)
      })
  }, [])
  return useMemo(
    () => ({
      run,
      of: (key: string, hostId: string): Job | undefined => jobs[`${key}|${hostId}`],
      failures: (prefix: string) =>
        Object.values(jobs).flatMap(({ key, hostId, error, retry }) =>
          error && key.startsWith(prefix) ? [{ key, hostId, text: error, retry }] : [],
        ),
    }),
    [jobs, run],
  )
}
