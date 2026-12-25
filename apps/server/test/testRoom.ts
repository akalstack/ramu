import type { RoomShort } from '../src/background/roomWatch'

/** A host whose room the test decides, in place of one read from the computer. */
export function testRoom(short: RoomShort | null = null) {
  const room = {
    now: short,
    /** Holds work back a moment although nothing is short, as a loaded host does. */
    apart: null as 'memory' | 'processor' | null,
    busy: false,
    fits: 8,
    taken: [] as string[],
    short: () => room.now,
    spaced: () => room.apart,
    take: (kind: string): void => void room.taken.push(kind),
    loaded: () => room.busy,
    spare: () => (room.now ? 0 : room.fits),
  }
  return room
}

/** Low on memory: starts wait, and one heavy command runs at a time. */
export const crowdedRoom = () => testRoom({ why: 'memory' })
