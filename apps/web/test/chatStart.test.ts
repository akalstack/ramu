import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

vi.mock('../src/deviceStorage', () => ({
  deviceStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
}))
vi.mock('../src/i18n', () => ({ t: (text: string) => text, useLanguage: () => 'en' }))
vi.mock('../src/composer/Composer', () => ({ Composer: () => 'message box' }))
vi.mock('../src/composer/ComposerInput', () => ({ focusComposer: () => {} }))
vi.mock('../src/composer/ComposerStack', () => ({
  ComposerStack: ({ children }: { children: unknown }) => children,
}))
vi.mock('../src/composer/ComposerTray', () => ({ ComposerTray: ({ children }: { children: unknown }) => children }))
vi.mock('../src/composer/drafts', () => ({
  draftKey: { newChat: () => 'draft' },
  draftStore: () => ({}),
  loadDraft: () => '',
  loadJsonDraft: () => [],
  saveJsonDraft: () => {},
  saveDraft: () => {},
  useDraftPersistence: () => () => {},
}))
vi.mock('../src/models/ModelSets', () => ({
  useModelSets: () => ({ initialSettings: {} }),
  useInitialSettingsReader: () => () => ({}),
}))
vi.mock('../src/navigation/SidebarChats', () => ({
  useInAppChatHosts: () => () => true,
  useIssueProjectHosts: () => () => true,
}))
vi.mock('../src/views/agent/components/StartingThread', () => ({ StartingThreadView: () => null }))
const paired = vi.hoisted(() => ({ computers: [] as { id: string; name: string; status: string }[] }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => paired }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'mac' }) }))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ select: () => {} }) }))
vi.mock('../src/workspace/RunOnMenu', () => ({ RunOnMenu: () => null }))
vi.mock('../src/workspace/StartBar', () => ({ StartBar: () => null }))
vi.mock('../src/composer/WaitingThreads', () => ({ noteStartFailed: () => {} }))
vi.mock('../src/composer/StartNotice', () => ({ StartNotice: ({ children }: { children: string }) => children }))
vi.mock('../src/chat/beginChat', () => ({ beginChat: async () => {} }))
vi.mock('../src/chat/newChat', () => ({ chatSentOn: () => {}, pickChatHost: () => {}, useOpenedChat: () => {} }))
vi.mock('../src/NewThread', () => ({ newThreadFromIssue: () => {} }))
vi.mock('../src/work/hostThreads', () => ({ useHostThreads: () => [] }))
vi.mock('../src/chat/IssueNotice', () => ({ IssueNotice: () => null }))
vi.mock('../src/chat/ChatContextDialog', () => ({ ChatContextChip: () => null }))
vi.mock('../src/chat/AgentControls', () => ({ AgentControls: () => null }))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({ tasks: [], projects: [] }) }))
vi.mock('../src/workspace/workspaceModel', () => ({ NEW_CHAT: 'new-chat' }))

const { ChatStart } = await import('../src/chat/ChatStart')

it('draws a new project as what it does and message box, with no shortcut buttons', () => {
  const html = renderToStaticMarkup(createElement(ChatStart))
  expect(html).toContain('Ramu plans the work, starts threads in your repositories')
  expect(html).toContain('message box')
  // The mark is the one button left: it only plays its animation.
  const buttons = html.match(/<button[^>]*>/g) ?? []
  expect(buttons).toHaveLength(1)
  expect(buttons[0]).toContain('aria-label="Animate Ramu logo"')
})

it('says a host is offline only when the project would run on it', () => {
  const draw = (mac: string, mini: string) => {
    paired.computers = [
      { id: 'mac', name: 'MacBook', status: mac },
      { id: 'mini', name: 'Mini', status: mini },
    ]
    return renderToStaticMarkup(createElement(ChatStart))
  }
  expect(draw('connected', 'offline')).not.toContain('is offline')
  expect(draw('offline', 'connected')).toContain('{0} is offline')
})
