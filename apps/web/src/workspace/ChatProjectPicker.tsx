import { useMemo } from 'react'
import { Combobox, type ComboboxOption } from '@/components/combobox'
import { ProjectIcon } from '@/components/project-icon'
import { FolderClosed, MessageSquare } from '@/icons'
import { t, useLanguage } from '../i18n'
import { useWorkspace } from './workspace'
import type { ChatPanelTargetState } from './panelTarget'

/**
 * Compact searchable dropdown over the file filter inside a chat: switches what the panel inspects (the
 * project's own folder, what its Context holds, or another repository on this host) without leaving the chat.
 */
export function ChatProjectPicker({ picker, className = '' }: { picker: ChatPanelTargetState; className?: string }) {
  useLanguage()
  const ws = useWorkspace()
  const options = useMemo<ComboboxOption[]>(() => {
    const projectById = new Map(ws.projects.map((project) => [project.id, project]))
    return picker.options.map((target) => {
      if (target.kind === 'chat')
        return {
          value: target.value,
          label: t('Project folder'),
          icon: <MessageSquare size={14} className="text-muted-foreground" />,
        }
      const group = target.group && t(target.group)
      if (target.kind === 'folder')
        return {
          value: target.value,
          label: target.label,
          group,
          keywords: target.path,
          title: target.path,
          icon: <FolderClosed size={14} className="text-muted-foreground" />,
        }
      const project = projectById.get(target.projectId)
      return {
        value: target.value,
        label: target.label,
        group,
        icon: project ? <ProjectIcon project={project} size={14} /> : undefined,
      }
    })
  }, [picker.options, ws.projects])

  return (
    <div className={`chat-project-picker flex min-w-0 flex-1 ${className}`}>
      <Combobox
        label={t('Repository')}
        value={picker.target.value}
        options={options}
        onChange={picker.setTarget}
        searchPlaceholder={t('Search repositories…')}
        emptyText={t('No matches')}
        className="h-7 min-h-7 w-full gap-1.5 bg-transparent px-2 text-control text-muted-foreground hover:text-foreground"
      />
    </div>
  )
}
