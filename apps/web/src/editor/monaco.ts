import { monaco } from './monacoCore'
import { editorContextMenu } from './monacoMenu'
import { installEditorTheme } from './customEditorTheme'
import './monaco-widgets.css'

// Only workspace editors get Ramu's menu; the isolated theme renderer loads the core without it.
monaco.editor.onDidCreateEditor(editorContextMenu)
installEditorTheme()
// Text is measured once; a code font that arrives after the editor is measured again.
void document.fonts.load('13px "Geist Mono Variable"').then(
  () => monaco.editor.remeasureFonts(),
  () => {},
)

export { monaco }
