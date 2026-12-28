/** What a switcher in an open item's header does: go one back or on in its list, or pick from it. */
export type SwitchStep = 'previous' | 'next' | 'choose'

export const SWITCH_KEYS: Record<SwitchStep, string> = {
  previous: 'mod+alt+,',
  next: 'mod+alt+.',
  choose: 'mod+alt+/',
}

/** Asks the switcher on screen, whichever list it goes through. */
export const switchItem = (step: SwitchStep) =>
  window.dispatchEvent(new CustomEvent<SwitchStep>('ramu:switch-item', { detail: step }))

export const hasSwitcher = () =>
  [...document.querySelectorAll('[data-item-switcher]')].some((element) => element.checkVisibility())
