// Syntax colors for code shown outside an editor (chat code blocks, pull request diffs), with the same Shiki grammars
// and theme as the editor, so code reads the same everywhere in Ramu.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { codeLanguage } from '@ramu/shared/workspace/codeLanguage'
import type { monaco as Monaco } from './monaco'
import { loadMonaco } from './loadMonaco'
import { editorThemeVersion, subscribeEditorTheme } from './editorTheme'

/** Large sources stay plain text: coloring them would hold up the view for little gain. */
const MAX_COLORIZED = 100_000

/** The editor language for some source, from a hint (a fence's language or a file extension) or its content. */
function grammarFor(monaco: typeof Monaco, source: string, hint?: string) {
  const language = codeLanguage(source, hint)
  // The last registration wins an extension, so .tsx and .jsx reach the React languages.
  const languages = monaco.languages.getLanguages()
  return (
    languages.find((entry) => entry.id === language) ??
    languages.findLast((entry) => entry.extensions?.includes(`.${language}`))
  )
}

/**
 * The source as escaped HTML with one span per token, one line per entry, or null when it has no known language or is
 * too large. Waits for Shiki's grammar so it is colored once, not first by Monarch.
 */
export async function colorizeLines(source: string, hint?: string): Promise<string[] | null> {
  if (source.length > MAX_COLORIZED) return null
  const [monaco, { loadShikiLanguage }] = await Promise.all([loadMonaco(), import('./shiki')])
  const grammar = grammarFor(monaco, source, hint)
  if (!grammar) return null
  await loadShikiLanguage(grammar.id)
  const html = await monaco.editor.colorize(source, grammar.id, { tabSize: 4 })
  return html.replace(/<br\/>$/, '').split('<br/>')
}

/**
 * `colorizeLines` for a component: null until colored, and again whenever the source or hint changes. A new editor
 * theme (light or dark appearance, a custom theme) colors it again at once, keeping the old colors until then.
 */
export function useColorizedLines(source: string, hint?: string): string[] | null {
  const [colored, setColored] = useState<{ source: string; hint?: string; lines: string[] } | null>(null)
  const theme = useSyncExternalStore(subscribeEditorTheme, editorThemeVersion, editorThemeVersion)
  useEffect(() => {
    let cancelled = false
    colorizeLines(source, hint).then(
      (lines) => {
        if (!cancelled && lines) setColored({ source, hint, lines })
      },
      () => {
        // A grammar that cannot load leaves the source as plain text.
      },
    )
    return () => {
      cancelled = true
    }
  }, [source, hint, theme])
  return colored?.source === source && colored.hint === hint ? colored.lines : null
}
