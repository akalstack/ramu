import * as monaco from 'monaco-editor/editor/editor.api.js'
import type { ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { ContextMenu, afterMenuCloses, type MenuEntry } from '../Menu'
import { formatKeys } from '../commands'
import { copyText, invoke } from '../ipc'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { notifyError } from '../chat/Notifications'

const shortcut = (label: string, keys: string): ReactNode => (
  <span className="flex w-full items-center">
    {label}
    <span className="ml-auto pl-6 text-caption text-muted-foreground">{formatKeys(keys)}</span>
  </span>
)

/**
 * The editor's text actions for its right-click menu. Edits made after the clipboard answers land only in the text the
 * menu was opened on, so an agent's change in between is never overwritten.
 */
export function editorMenuItems(editor: monaco.editor.ICodeEditor, comment?: () => void): MenuEntry[] {
  const model = editor.getModel(),
    selection = editor.getSelection()
  if (!model || !selection) return []
  const version = model.getVersionId()
  const text = model.getValueInRange(selection)
  const editable = () => !editor.getOption(monaco.editor.EditorOption.readOnly)
  const run = (action: () => unknown) => () =>
    afterMenuCloses(() => {
      if (editor.getModel() !== model) return
      void Promise.resolve()
        .then(action)
        .catch((error) => notifyError(errorText(error), t('Editor')))
    })
  const replace = (replacement: string) => {
    if (editor.getModel() !== model || !editable()) return
    if (model.getVersionId() !== version) {
      notifyError(t('The file changed while the menu was open. Try the edit again.'), t('Editor'))
      return
    }
    editor.pushUndoStop()
    editor.executeEdits('context-menu', [{ range: selection, text: replacement }])
    editor.pushUndoStop()
  }
  const items: MenuEntry[] = []
  if (comment)
    items.push(
      { key: 'comment', label: t('Add review comment'), onSelect: run(comment) },
      { key: 'comment-end', separator: true },
    )
  if (editable())
    items.push(
      {
        key: 'undo',
        label: shortcut(t('Undo'), 'mod+z'),
        onSelect: run(() => editor.trigger('context-menu', 'undo', null)),
      },
      {
        key: 'redo',
        label: shortcut(t('Redo'), 'mod+shift+z'),
        onSelect: run(() => editor.trigger('context-menu', 'redo', null)),
      },
      { key: 'history-end', separator: true },
      {
        key: 'cut',
        label: shortcut(t('Cut'), 'mod+x'),
        disabled: !text,
        onSelect: run(async () => {
          await copyText(text)
          replace('')
        }),
      },
    )
  items.push({
    key: 'copy',
    label: shortcut(t('Copy'), 'mod+c'),
    disabled: !text,
    onSelect: run(() => copyText(text)),
  })
  if (editable())
    items.push({
      key: 'paste',
      label: shortcut(t('Paste'), 'mod+v'),
      onSelect: run(async () => replace(await invoke('clipboard.readText'))),
    })
  items.push(
    {
      key: 'select-all',
      label: shortcut(t('Select all'), 'mod+a'),
      onSelect: run(() => editor.setSelection(model.getFullModelRange())),
    },
    { key: 'select-end', separator: true },
    {
      key: 'find',
      label: shortcut(t('Find'), 'mod+f'),
      onSelect: run(() => editor.getAction('actions.find')?.run()),
    },
  )
  return items
}

let root: Root | null = null
let opened = 0

/** Shows the editor's menu at a point in the window; focus goes back to the editor when it closes. */
export function openEditorMenu(
  editor: monaco.editor.ICodeEditor,
  point: { x: number; y: number },
  comment?: () => void,
) {
  const items = editorMenuItems(editor, comment)
  if (!items.length) return
  root ??= createRoot(document.body.appendChild(document.createElement('div')))
  const shown = root
  shown.render(
    <ContextMenu
      key={++opened}
      label={t('Editor')}
      items={items}
      point={point}
      onClose={() => shown.render(null)}
      returnFocus={() => editor.focus()}
    />,
  )
}
