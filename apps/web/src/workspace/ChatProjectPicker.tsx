import { useMemo } from 'react'
import { Combobox, type ComboboxOption } from '@/components/combobox'
import { ProjectIcon } from '@/components/project-icon'
import { GitBranch, MessageSquare } from '@/icons'
import { t, useLanguage } from '../i18n'
import { useWorkspace } from './workspace'
import type { ChatPanelTargetState } from './panelTarget'

/**
 * Compact searchable dropdown beside the file filter inside a chat: switches what the panel inspects
 * ("This chat", a project this chat's threads worked in with its live worktrees, or another project on this host)
 * without leaving the chat.
 */
export function ChatProjectPicker({ picker, className = '' }: { picker: ChatPanelTargetState; className?: string }) {
  useLanguage()
  const ws = useWorkspace()
  const options = useMemo<ComboboxOption[]>(() => {
    const projectById = new Map(ws.projects.map((project) => [project.id, project]))
    return picker.options.map((target) => {
      if (target.kind === 'chat') {
        return {
          value: target.value,
          label: t('This chat'),
          icon: <MessageSquare size={14} className="text-muted-foreground" />,
        }
      }
      if (target.kind === 'project') {
        const project = projectById.get(target.projectId)
        return {
          value: target.value,
          label: target.label,
          group: target.group === 'recent' ? t('Projects in this chat') : t('Other projects'),
          icon: project ? <ProjectIcon project={project} size={14} /> : undefined,
        }
      }
      const detail = [target.branch, target.running ? t('Running') : null].filter(Boolean).join(' · ')
      return {
        value: target.value,
        label: target.label,
        detail: detail || undefined,
        keywords: `${target.projectName} ${target.branch ?? ''}`,
        group: t('Projects in this chat'),
        title: [target.projectName, target.label, target.branch].filter(Boolean).join(' · '),
        icon: (
          <span className="ml-3 flex items-center text-muted-foreground">
            <GitBranch size={13} />
          </span>
        ),
      }
    })
  }, [picker.options, ws.projects])

  const selectedIcon = (() => {
    const target = picker.target
    if (target.kind === 'chat') return <MessageSquare size={14} className="text-muted-foreground" />
    const project = ws.projects.find((entry) => entry.id === target.projectId)
    return project ? <ProjectIcon project={project} size={14} /> : undefined
  })()

  return (
    <div className={`chat-project-picker flex min-w-0 max-w-[55%] flex-none ${className}`}>
      <Combobox
        label={t('Project or worktree')}
        value={picker.target.value}
        options={options}
        onChange={picker.setTarget}
        icon={selectedIcon}
        searchPlaceholder={t('Search projects or worktrees…')}
        emptyText={t('No matches')}
        className="h-7 min-h-7 max-w-full gap-1.5 bg-transparent px-2 text-control text-muted-foreground hover:text-foreground"
      />
    </div>
  )
}
