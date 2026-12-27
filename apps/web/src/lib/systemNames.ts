import { t } from '../i18n'

/** What this computer's own system calls showing a file in its folder. */
export const revealLabel = (platform = navigator.platform) =>
  /Mac/i.test(platform)
    ? t('Reveal in Finder')
    : /Win/i.test(platform)
      ? t('Reveal in File Explorer')
      : t('Show in folder')
