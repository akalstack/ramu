/**
 * Who has a browser page or a screen, as the person is told. Every place that shows it (the row above the message box,
 * the desktop's pane, the phone's viewer) reads it here, so they never disagree. `free` covers a page nobody uses:
 * using it is all it takes, so nothing is said and nothing is offered. `reconnecting` is this device's own control,
 * kept for a moment while its connection comes back.
 */
export type ControlHolder = 'free' | 'agent' | 'you' | 'elsewhere' | 'reconnecting'

export function controlHolder(facts: {
  controller: 'human' | 'agent' | 'none'
  paused?: boolean
  /** False when another of the person's devices has it; absent from a host that does not say. */
  controlledHere?: boolean
  pausedHere?: boolean
}): ControlHolder {
  if (facts.controller !== 'human') return facts.controller === 'agent' ? 'agent' : 'free'
  if (facts.pausedHere) return 'reconnecting'
  if (facts.controlledHere === false) return 'elsewhere'
  return facts.paused ? 'reconnecting' : 'you'
}

/** Whether a thread's agent is in a turn, also while it waits for the person: it may want the page or screen back. */
export const turnOpen = (status: string | null | undefined): boolean =>
  status === 'running' || status === 'starting' || status === 'needs-input'

export type ControlledThing = 'page' | 'screen' | 'device'
export type ControlAction = 'take' | 'release'

/** What a viewer's control bar shows: at most one status and at most one action. Copy keys are English sources. */
export interface ControlBar {
  status: string | null
  /** The same for a bar too narrow for all of it; a screen reader still gets `status`. */
  short: string | null
  action: ControlAction | null
}

export const CONTROL_ACTION_LABEL: Record<ControlAction, string> = {
  take: 'Take over',
  release: 'Let agent continue',
}

const AGENT: Record<ControlledThing, string> = {
  page: 'Agent is using this page',
  screen: 'Agent is using this screen',
  device: 'Agent is using this device',
}
const YOU: Record<ControlledThing, string> = {
  page: "You're using this page",
  screen: "You're using this screen",
  device: "You're using this device",
}
const NOTHING: ControlBar = { status: null, short: null, action: null }

/**
 * The one place that decides what every viewer says about control and which step it offers: the browser, a hosted
 * browser, the computer and test devices, on the desktop, the web and the phone. A page nobody uses needs neither, and
 * neither does the person's own while no agent waits for it.
 */
export function controlBar(facts: {
  holder: ControlHolder
  thing: ControlledThing
  /** An agent's turn is open in the thread, so there is an agent to hand it back to. */
  turn: boolean
  /** This device may use it, not only watch. */
  mayUse: boolean
  /** The person took it and the agent's last action has not finished yet. */
  settling?: boolean
  /** What the viewer waits for instead, such as its connection: it is said alone, with nothing to press. */
  note?: string | null
}): ControlBar {
  const { holder, thing, turn, mayUse } = facts
  if (facts.note) return { status: facts.note, short: facts.note, action: null }
  switch (holder) {
    case 'free':
      return NOTHING
    case 'agent':
      return { status: AGENT[thing], short: 'Agent', action: mayUse ? 'take' : null }
    case 'elsewhere':
      return { status: 'In use on another device', short: 'Other device', action: mayUse ? 'take' : null }
    case 'reconnecting':
      return { status: 'Reconnecting…', short: 'Reconnecting…', action: null }
    case 'you': {
      const action = turn && mayUse ? 'release' : null
      if (facts.settling) return { status: 'Waiting for the agent’s last action', short: 'Waiting…', action }
      return turn ? { status: YOU[thing], short: 'You', action } : NOTHING
    }
  }
}

/** The status beside a page or screen in a list, where a connection coming back is not worth a word. */
export const controlRowText = (holder: ControlHolder, thing: ControlledThing, turn: boolean): string | null =>
  holder === 'reconnecting' ? null : controlBar({ holder, thing, turn, mayUse: false }).status

/** How long the bar stands out after a click or a key on something that is not the person's to use. */
export const CONTROL_NUDGE_MS = 1_600

/** Beside a page's own dialog and a download, which need the person to have the page: where that is done. */
export const CONTROL_FIRST = {
  dialog: 'To answer it yourself, take over in the toolbar first.',
  download: 'To allow a download yourself, take over in the toolbar first.',
} as const
