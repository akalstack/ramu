import { useState } from 'react'
import type { GitBranchInfo } from '@ramu/shared/types'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/dialog'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Plus } from '@/icons'
import { t, useLanguage } from '../i18n'
import { filterComboboxOptions } from '@/components/combobox-options'
import { ComboboxRows } from '@/components/combobox'
import { branchOptions } from './GitControls'

/** Find a branch to switch to, or type a new name to create one. */
export function SwitchBranchPicker({
  branches,
  current,
  cwd,
  onSwitch,
  onCreate,
  onClose,
}: {
  branches: GitBranchInfo[]
  current: string | null
  cwd: string
  onSwitch: (branch: string) => void
  onCreate: (name: string) => void
  onClose: () => void
}) {
  useLanguage()
  const [query, setQuery] = useState('')
  const options = branchOptions(branches, current, cwd)
  const { groups } = filterComboboxOptions(options, query, { keep: current ?? '' })
  const name = query.trim().replace(/\s+/g, '-')
  const creatable = !!name && !branches.some((branch) => branch.name === name)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[min(440px,calc(100vw-48px))] gap-2 p-2" aria-describedby={undefined}>
        <DialogHeader className="px-1.5 pt-1">
          <DialogTitle>{t('Switch branch')}</DialogTitle>
        </DialogHeader>
        <Command className="p-0" label={t('Switch branch')} shouldFilter={false} loop>
          <CommandInput
            autoFocus
            placeholder={t('Search or create a branch…')}
            value={query}
            onValueChange={setQuery}
          />
          <CommandList className="max-h-80 px-1 pb-1">
            {!creatable && <CommandEmpty>{t('No matches')}</CommandEmpty>}
            <ComboboxRows
              groups={groups}
              value={current ?? ''}
              pick={(branch) => {
                onClose()
                if (branch !== current) onSwitch(branch)
              }}
            />
            {creatable && (
              <CommandItem
                value="create"
                onSelect={() => {
                  onClose()
                  onCreate(name)
                }}
              >
                <Plus size={14} />
                <span className="min-w-0 truncate">{t('Create branch “{0}”', { '0': name })}</span>
              </CommandItem>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
