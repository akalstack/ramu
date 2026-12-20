import type * as monaco from 'monaco-editor/editor/editor.api.js'
import { errorText } from '../lib/errors'
import { t } from '../i18n'
import { notifyError } from '../chat/Notifications'

const comments = new WeakMap<monaco.editor.ICodeEditor, () => void>()
export function reviewCommentMenu(editor: monaco.editor.ICodeEditor, action: () => void): () => void {
  comments.set(editor, action)
  return () => {
    comments.delete(editor)
  }
}
/** Replaces Monaco's own menu with Ramu's, which right-click and the menu keys open. */
export function editorContextMenu(editor: monaco.editor.ICodeEditor): void {
  editor.updateOptions({ contextmenu: false })
  // Loaded on first use: the menu's shortcut labels come from the app's commands, which import editors themselves.
  const show = (point: { x: number; y: number }) =>
    import('./EditorContextMenu')
      .then(({ openEditorMenu }) => openEditorMenu(editor, point, comments.get(editor)))
      .catch((error) => notifyError(errorText(error), t('Editor')))
  const mouse = editor.onContextMenu((event) => {
    const target = event.event.browserEvent.target
    if (
      target instanceof Element &&
      (target.closest('.review-inline-zone') ||
        (target.closest('input, textarea, [contenteditable="true"]') && !target.closest('.inputarea')))
    )
      return
    event.event.preventDefault()
    event.event.stopPropagation()
    const position = event.target.position,
      selection = editor.getSelection()
    if (position && !selection?.containsPosition(position)) editor.setPosition(position)
    void show({ x: event.event.posx, y: event.event.posy })
  })
  const key = editor.onKeyDown((event) => {
    if (event.browserEvent.key !== 'ContextMenu' && !(event.shiftKey && event.browserEvent.key === 'F10')) return
    event.preventDefault()
    event.stopPropagation()
    const rect = editor.getDomNode()?.getBoundingClientRect(),
      cursor = editor.getPosition(),
      visible = cursor ? editor.getScrolledVisiblePosition(cursor) : null
    if (rect)
      void show({
        x: rect.left + (visible?.left ?? 10),
        y: rect.top + (visible?.top ?? 10) + (visible?.height ?? 20),
      })
  })
  editor.onDidDispose(() => {
    mouse.dispose()
    key.dispose()
    comments.delete(editor)
  })
}
