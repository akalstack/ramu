import { Plug, Sparkles } from '../icons'

/** How each kind of source reads on its row. */
export const SOURCE_KINDS = {
  connector: { icon: Plug, label: 'Connector' },
  skill: { icon: Sparkles, label: 'Skill' },
} as const
