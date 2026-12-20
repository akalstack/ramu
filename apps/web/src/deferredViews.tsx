import { LoadingLine } from '@/components/loading-line'
import { deferredView } from './lib/loadLater'

// Views the first screen never shows. They carry the editor, the terminal and whole settings pages, which made up most
// of what the app had to load before it could start.
const pane = <LoadingLine className="flex-1" />

export const FileView = deferredView(() => import('./views/FileView').then((module) => module.FileView), pane)
export const DiffView = deferredView(() => import('./views/DiffView').then((module) => module.DiffView), pane)
export const TerminalView = deferredView(
  () => import('./views/TerminalView').then((module) => module.TerminalView),
  pane,
)
export const DocRichEditor = deferredView(
  () => import('./pages/DocRichEditor').then((module) => module.DocRichEditor),
  pane,
)
export const SettingsPanel = deferredView(() =>
  import('./settings/SettingsPanel').then((module) => module.SettingsPanel),
)
export const CustomizePage = deferredView(() =>
  import('./connectors/CustomizePage').then((module) => module.CustomizePage),
)
export const IssuesPage = deferredView(() => import('./work/IssuesPage').then((module) => module.IssuesPage))
export const PagesPage = deferredView(() => import('./pages/PagesPage').then((module) => module.PagesPage))
export const UsageDialog = deferredView(() => import('./usage/UsageDialog').then((module) => module.UsageDialog))
