import type { BuiltInSuite } from '@ramu/shared/builtInConnectors'
import { google } from './google'
import { microsoft } from './microsoft'
import type { Suite } from './suite'

export const SUITES: Record<BuiltInSuite, Suite> = { google, microsoft }
