import { monaco } from './monacoCore'
import { editorContextMenu } from './monacoMenu'
import './monaco-widgets.css'

// Only workspace editors get Ramu's menu; the isolated theme renderer loads the core without it.
monaco.editor.onDidCreateEditor(editorContextMenu)

export { monaco }
