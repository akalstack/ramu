import type { AgentToolDetails, AgentToolKind } from '../types'

export const TOOL_KINDS: AgentToolKind[] = [
  'read',
  'edit',
  'delete',
  'move',
  'search',
  'execute',
  'think',
  'fetch',
  'switch_mode',
  'other',
]
export function toolKind(tool: AgentToolDetails & { name: string }): AgentToolKind {
  if (tool.toolKind) return tool.toolKind
  const name = tool.name.toLowerCase().replace(/[^a-z]/g, '')
  if (/^(bash|shell|execute|execcommand|runcommand|terminal|writestdin)$/.test(name)) return 'execute'
  if (
    /^(edit|multiedit|write|notebookedit|applypatch|patchedit|patch|filechange|editfile|writefile|createfile|writetofile|replacefilecontent|multireplacefilecontent)$/.test(
      name,
    )
  )
    return 'edit'
  if (/^(read|readfile|viewimage|imageview|openfile|viewfile)$/.test(name)) return 'read'
  if (
    /^(grep|grepsearch|glob|search|websearch|searchweb|semsearch|find|findbyname|list|ls|listfiles|listdir)$/.test(name)
  )
    return 'search'
  if (/^(webfetch|fetch|openpage|browse|readurlcontent)$/.test(name)) return 'fetch'
  if (/^(think|thinking|reasoning|plan)$/.test(name)) return 'think'
  if (/^(delete|deletefile|removefile|fsremove)$/.test(name)) return 'delete'
  if (/^(move|movefile|rename|renamefile)$/.test(name)) return 'move'
  if (name === 'switchmode') return 'switch_mode'
  return 'other'
}
export const KIND_VERB: Record<AgentToolKind, string> = {
  read: 'Read',
  edit: 'Edited',
  delete: 'Deleted',
  move: 'Moved',
  search: 'Searched',
  execute: 'Ran',
  think: 'Thought',
  fetch: 'Fetched',
  switch_mode: 'Changed mode',
  other: 'Used',
}
export const KIND_LABEL: Record<AgentToolKind, string> = {
  read: 'Read',
  edit: 'Edit',
  delete: 'Delete',
  move: 'Move',
  search: 'Search',
  execute: 'Shell',
  think: 'Thinking',
  fetch: 'Fetch',
  switch_mode: 'Mode',
  other: 'Tool',
}
