// A change in Customize for a host that is away. It is kept on a host that is connected, names what the list showed, and
// reaches the other host once it is back, where a person confirms it. No secret is ever part of it.
import { z } from 'zod'
import { sha256Hex } from './sha256'
import { portableToolSchema } from './toolSync'

const name = z.string().min(1).max(200)
/** What an item is compared by, shortened: `sameHash` of the words two hosts' items are compared by. */
const same = z.string().regex(/^[a-f0-9]{64}$/)

const want = z.discriminatedUnion('do', [
  z.object({ do: z.literal('add'), tool: portableToolSchema }),
  z.object({
    do: z.literal('change'),
    edit: z
      .object({
        name,
        url: z
          .string()
          .regex(/^https?:\/\//i)
          .max(2000),
      })
      .optional(),
    on: z.boolean().optional(),
  }),
  z.object({ do: z.literal('remove') }),
])

export const awayChangeSchema = z.object({
  id: z.string().min(1).max(100),
  /** The host it is for, by its durable id. */
  to: z.object({ hostId: z.string().min(1).max(200), name: z.string().max(200) }),
  /** The host it was asked from, by name. */
  from: z.string().max(200),
  at: z.number().int(),
  kind: z.enum(['connector', 'plugin', 'skill', 'mcp']),
  name,
  title: z.string().max(200).optional(),
  /** Its address, command or source as the list showed it, for the person who confirms. */
  shown: z.string().max(2000),
  same,
  /** What it is compared by once an edit in it is made: hosts that were connected have that version already. */
  becomes: same.optional(),
  want,
})
export type AwayChange = z.infer<typeof awayChangeSchema>
export type AwayWant = AwayChange['want']
export const awayChangesSchema = z.array(awayChangeSchema).max(300)

/** A change that waits on its host for a person, compared with what that host has now. */
export interface AskedChange extends AwayChange {
  /** The item's id on this host. */
  itemId: string
  /** It is not what the list showed when the change was asked, so the person chooses between the two. */
  changed: boolean
  /** Its address, command or source here now. */
  here: string
}

export const sameHash = (words: string) => sha256Hex(new TextEncoder().encode(words))

/** Whether a kept change is about the item a list shows as `item`, before or after the edit in it. */
export const isAbout = (change: AwayChange, item: Pick<AwayChange, 'kind' | 'name' | 'same'>) =>
  change.kind === item.kind &&
  ((change.name === item.name && change.same === item.same) ||
    (change.becomes === item.same &&
      change.want.do === 'change' &&
      (change.want.edit?.name ?? change.name) === item.name))

/**
 * One kept change per item and host: a newer one replaces the one before it. What does not contradict the earlier one
 * joins it, so turning a server off does not lose the address given to it a minute before.
 */
export function mergeAway(held: AwayChange, next: AwayChange): AwayChange {
  if (next.want.do === 'add') return next
  if (held.want.do === 'add') {
    if (next.want.do === 'remove') return next
    const { edit } = next.want
    const { tool } = held.want
    if (!edit || tool.kind !== 'mcp' || tool.transport.type !== 'http') return { ...held, id: next.id, at: next.at }
    return {
      ...next,
      name: edit.name,
      shown: edit.url,
      same: next.becomes ?? next.same,
      becomes: undefined,
      want: { do: 'add', tool: { ...tool, name: edit.name, transport: { ...tool.transport, url: edit.url } } },
    }
  }
  // That host still has the item as it was before the first of the two.
  const { name, same, shown, title } = held
  const first = { ...next, name, same, shown, title }
  if (next.want.do === 'remove' || held.want.do === 'remove') return { ...first, becomes: next.becomes }
  return { ...first, becomes: next.becomes ?? held.becomes, want: { ...held.want, ...next.want } }
}

type Translate = (text: string, values?: Record<string, string | number>) => string

/** What a host that is away will be asked. */
export function waitText({ want }: Pick<AwayChange, 'want'>, t: Translate) {
  if (want.do === 'add') return t('Waiting to be added when it is back')
  if (want.do === 'remove') return t('Waiting to be removed when it is back')
  if (want.edit) return t('Waiting to be changed when it is back')
  return want.on ? t('Waiting to be turned on when it is back') : t('Waiting to be turned off when it is back')
}

/** What was asked, in the words of the person it is asked of, and what agreeing does. */
export function askedText({ want, from }: Pick<AwayChange, 'want' | 'from'>, t: Translate) {
  if (want.do !== 'change')
    return {
      text: t('Asked from {0}: remove it here, with its saved keys and sign-ins.', { 0: from }),
      action: t('Remove here'),
    }
  if (want.edit)
    return {
      text: t('Asked from {0}: change it to {1}, {2}.', { 0: from, 1: want.edit.name, 2: want.edit.url }),
      action: t('Change'),
    }
  return want.on
    ? { text: t('Asked from {0}: turn it on.', { 0: from }), action: t('Turn on') }
    : { text: t('Asked from {0}: turn it off.', { 0: from }), action: t('Turn off') }
}

/** How the item differs from the one the change was asked for; null while it is the same. */
export function changedText({ changed, here, shown }: Pick<AskedChange, 'changed' | 'here' | 'shown'>, t: Translate) {
  if (!changed) return null
  return here && here !== shown
    ? t('It is different here now: {0}. It was asked for: {1}.', { 0: here, 1: shown })
    : t('It is different here now than when this was asked.')
}
