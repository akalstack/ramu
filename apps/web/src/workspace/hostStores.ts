import { createPublishedStores } from './publishedStores'
import type { WorkspaceApi } from './workspace'

/**
 * Every loaded store's API by host, for views that show a host other than the active one (the sidebar, selection). In
 * a module of its own, so a line that only counts threads does not load the whole workspace.
 */
export const hostStores = createPublishedStores<WorkspaceApi>('stores')
