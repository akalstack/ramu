// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest'
import type { DirEntry, RepositoryBinding } from '@ramu/shared/types'
import { hostFilesBinding } from '@ramu/shared/workspace/fileLinks'
import type { MenuEntry } from '../src/Menu'

const invoke = vi.hoisted(() => vi.fn((..._args: unknown[]) => Promise.resolve([] as string[])))
vi.mock('../src/ipc', () => ({
  invoke,
  invokeOn: vi.fn(),
  invokeUncachedOn: vi.fn(),
  copyText: vi.fn(),
  ramu: { on: () => () => {} },
}))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({}) }))
vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (value: string) => value }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/workspace/pinned', () => ({
  pinEntry: () => ({ key: 'pin-tab', label: 'Pin as tab' }),
  startPinDrag: vi.fn(),
}))
vi.mock('../src/composer/ComposerSuggestions', () => ({ FILE_DRAG_TYPE: 'application/x-ramu-file' }))
import { explorerMenuEntries } from '../src/sidebar/explorer/menuEntries'
import { explorerClipboard } from '../src/sidebar/explorer/shared'
import { copyItems, dragItems } from '../src/sidebar/explorer/treeItems'

const file: DirEntry = { name: 'report.md', path: 'tmp/out/report.md', kind: 'file' }
const image: DirEntry = { name: 'App.dmg', path: 'tmp/out/App.dmg', kind: 'file' }
const folder: DirEntry = { name: 'out', path: 'tmp/out', kind: 'dir' }
const copied = vi.fn(() => Promise.resolve())
const outside = hostFilesBinding('t1')
const repository = { repoId: 'r1', repoName: 'web', cwd: '/code/web' } as RepositoryBinding

function menu(targets: DirEntry[], { isLocal = true, binding = outside } = {}): MenuEntry[] {
  return explorerMenuEntries({
    ws: {} as Parameters<typeof explorerMenuEntries>[0]['ws'],
    hostId: isLocal ? 'local' : 'studio',
    isLocal,
    taskId: 't1',
    binding,
    target: targets[0]!,
    targets,
    multi: targets.length > 1,
    busy: false,
    setClip: () => {},
    download: () => {},
    copy: copied,
    ...(binding === outside
      ? {}
      : {
          change: {
            pasteDir: '',
            begin: () => {},
            deletePicked: () => {},
            placeInto: () => Promise.resolve(true),
            paste: () => Promise.resolve(),
            systemFiles: [],
          },
        }),
  })
}
const shape = (entries: MenuEntry[]) => entries.map((entry) => (entry.separator ? '-' : entry.key))
const choose = (entries: MenuEntry[], key: string) => {
  const entry = entries.find((item) => item.key === key)
  if (entry && 'onSelect' in entry) entry.onSelect?.()
}

beforeEach(() => {
  vi.clearAllMocks()
  explorerClipboard.clip = null
  explorerClipboard.dragging = null
})

it('offers what only reads a file outside the repository, on this computer and on another host', () => {
  expect(shape(menu([file]))).toEqual(['open', 'pin-tab', '-', 'copy', '-', 'open-app', 'reveal', 'copy-path'])
  expect(shape(menu([file], { isLocal: false }))).toEqual([
    'open',
    'pin-tab',
    '-',
    'copy',
    '-',
    'download',
    'copy-path',
  ])
  // An installer is never opened, only shown in its folder.
  expect(shape(menu([image]))).toEqual(['open', 'pin-tab', '-', 'copy', '-', 'reveal', 'copy-path'])
})

it('offers a folder, and the heading that stands for one, the same without opening', () => {
  expect(shape(menu([folder]))).toEqual(['copy', '-', 'reveal', 'copy-path'])
  expect(shape(menu([folder], { isLocal: false }))).toEqual(['copy', '-', 'download', 'copy-path'])
  // The whole disk is not something to copy.
  const disk: DirEntry = { name: '/', path: '', kind: 'dir' }
  expect(shape(menu([disk]))).toEqual(['reveal', 'copy-path'])
  expect(shape(menu([disk], { isLocal: false }))).toEqual(['copy-path'])
})

it('copies several outside items and their whole paths', () => {
  expect(shape(menu([file, image]))).toEqual(['copy', 'copy-paths'])
  const remote = menu([file, image], { isLocal: false })
  expect(shape(remote)).toEqual(['copy', 'copy-paths', 'download'])
  choose(remote, 'copy-paths')
  expect(copied).toHaveBeenCalledWith('/tmp/out/report.md\n/tmp/out/App.dmg')
})

it('keeps the order of the repository’s menu, which only adds to it', () => {
  for (const targets of [[file], [folder], [file, image]])
    for (const isLocal of [true, false]) {
      const inside = shape(menu(targets, { isLocal, binding: repository })).filter((key) => key !== '-')
      const read = shape(menu(targets, { isLocal })).filter((key) => key !== '-')
      expect(inside.filter((key) => read.includes(key))).toEqual(read)
      expect(inside.length).toBeGreaterThan(read.length)
    }
})

it('puts outside items on both clipboards by their whole path, and a drag never cuts', () => {
  const here = { hostId: 'local', taskId: 't1', repoId: outside.repoId, cwd: outside.cwd }
  copyItems(here, true, ['tmp/out', 'tmp/out/report.md'], false)
  expect(explorerClipboard.clip).toMatchObject({ cut: false, paths: ['tmp/out', 'tmp/out/report.md'] })
  expect(invoke).toHaveBeenCalledWith('clipboard.writeFiles', ['/tmp/out'])
  const setData = vi.fn()
  const event = { dataTransfer: { setData, effectAllowed: '' } } as unknown as Parameters<typeof dragItems>[0]
  dragItems(event, here, file, [file, image], 't1')
  expect(explorerClipboard.dragging).toEqual({ ...here, paths: [file.path, image.path] })
  expect(JSON.parse(setData.mock.calls[0]![1] as string)).toMatchObject({ repoId: 'host-files', path: file.path })
})
