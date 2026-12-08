// Work's filters as one row of chips: state, project, identity, host and grouping. A chip set to anything but its
// default is highlighted with a × that clears it, so the list never hides threads without saying so.
import { cn } from 'cn'
import { NO_PROJECT } from '@ramu/shared/types'
import type { ThreadStatusFilter } from '@ramu/shared/threadList'
import { Button } from '@/components/desktop-button'
import { CHIP_CLASS } from '@/components/button-classes'
import { ChevronDown, X } from '@/icons'
import { t, useLanguage } from '../i18n'
import { Menu } from '../Menu'
import { ComputerSwitcher, useComputers } from '../workspace/computers'
import { useHostThreads } from '../work/hostThreads'
import { setThreadFilters, useThreadFilters } from './threadFilters'
import { useHostsIdentities } from '../workspace/identities'

const CHIP = `${CHIP_CLASS} max-w-40 min-w-0 gap-1 [-webkit-app-region:no-drag]`
// A chip set to anything but its default is filled, as the mockup's chosen chip; violet stays for running work.
const CHOSEN = 'bg-(--selected) text-foreground hover:bg-(--selected)'

const STATUS_LABELS: Record<ThreadStatusFilter, string> = {
  active: 'Active',
  done: 'Done',
  archived: 'Archived',
  all: 'All states',
}

/** The label a project filter shows: its name, or No project. */
const projectLabel = (project: string | null) =>
  project === null ? t('All projects') : project === NO_PROJECT ? t('No project') : project

export function ThreadFilterBar() {
  useLanguage()
  const filters = useThreadFilters()
  const computers = useComputers()
  const sources = useHostThreads(computers?.computers ?? [])
  // Identities are named alike across hosts (copying settings keeps their ids), so one choice covers every host.
  const identitiesOf = useHostsIdentities(sources.map((source) => source.host))
  const identities = [
    ...new Map(
      sources.flatMap((source) =>
        (identitiesOf(source.host)?.settings.identities ?? []).map((entry) => [entry.id, entry.name] as const),
      ),
    ),
  ].sort((a, b) => a[1].localeCompare(b[1]))
  const identityName = identities.find(([id]) => id === filters.identity)?.[1]
  const names = [...new Set(sources.flatMap((source) => source.projects.map((project) => project.name)))].sort((a, b) =>
    a.localeCompare(b),
  )
  return (
    <div className="flex min-w-0 items-center gap-1.5" role="group" aria-label={t('Filters')}>
      {/* State first, as a dropdown like the rest: Active is the default, so only another state is highlighted. */}
      <FilterChip
        label={t('State')}
        value={t(STATUS_LABELS[filters.status])}
        chosen={filters.status !== 'active'}
        clear={() => setThreadFilters({ status: 'active' })}
        items={(Object.keys(STATUS_LABELS) as ThreadStatusFilter[]).map((status) => ({
          key: status,
          label: t(STATUS_LABELS[status]),
          selected: filters.status === status,
          onSelect: () => setThreadFilters({ status }),
        }))}
      />
      <FilterChip
        label={t('Project')}
        value={projectLabel(filters.project)}
        chosen={filters.project !== null}
        clear={() => setThreadFilters({ project: null })}
        items={[
          {
            key: 'all',
            label: t('All projects'),
            selected: filters.project === null,
            onSelect: () => setThreadFilters({ project: null }),
          },
          {
            key: NO_PROJECT,
            label: t('No project'),
            selected: filters.project === NO_PROJECT,
            onSelect: () => setThreadFilters({ project: NO_PROJECT }),
          },
          ...names.map((name) => ({
            key: `name:${name}`,
            label: name,
            selected: filters.project === name,
            onSelect: () => setThreadFilters({ project: name }),
          })),
        ]}
      />
      {(identities.length > 1 || filters.identity !== null) && (
        <FilterChip
          label={t('Identity')}
          value={identityName ?? t('All identities')}
          chosen={filters.identity !== null}
          clear={() => setThreadFilters({ identity: null })}
          items={[
            {
              key: 'all',
              label: t('All identities'),
              selected: filters.identity === null,
              onSelect: () => setThreadFilters({ identity: null }),
            },
            ...identities.map(([id, name]) => ({
              key: id,
              label: name,
              selected: filters.identity === id,
              onSelect: () => setThreadFilters({ identity: id }),
            })),
          ]}
        />
      )}
      <ComputerSwitcher chip={CHIP} chosen={CHOSEN} />
      <FilterChip
        label={t('Group')}
        value={filters.grouping === 'board' ? t('Group: board') : t('Group: state')}
        chosen={filters.grouping === 'board'}
        clear={() => setThreadFilters({ grouping: 'needs' })}
        items={[
          {
            key: 'needs',
            label: t('By what it needs'),
            selected: filters.grouping === 'needs',
            onSelect: () => setThreadFilters({ grouping: 'needs' }),
          },
          {
            key: 'board',
            label: t('Board'),
            title: t('Queued, Running, Waiting, Verified and Delivered, with what each does now'),
            selected: filters.grouping === 'board',
            onSelect: () => setThreadFilters({ grouping: 'board' }),
          },
        ]}
      />
    </div>
  )
}

function FilterChip({
  label,
  value,
  chosen,
  clear,
  items,
}: {
  label: string
  value: string
  chosen: boolean
  clear: () => void
  items: Parameters<typeof Menu>[0]['items']
}) {
  return (
    <div className="flex min-w-0 items-center">
      <Menu
        standard
        label={`${label}: ${value}`}
        align="start"
        items={items}
        menuClassName="max-h-[60vh] overflow-auto"
        className={cn(CHIP, chosen && CHOSEN)}
        icon={
          <>
            <span className="min-w-0 truncate">{value}</span>
            {!chosen && <ChevronDown size={12} className="flex-none text-muted-foreground" />}
          </>
        }
      />
      {chosen && (
        <Button
          variant="ghost"
          size="icon-xs"
          className="-ml-1 flex-none text-muted-foreground"
          aria-label={t('Clear {0} filter', { 0: label })}
          title={t('Clear {0} filter', { 0: label })}
          onClick={clear}
        >
          <X size={12} />
        </Button>
      )}
    </div>
  )
}
