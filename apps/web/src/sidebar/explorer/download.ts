import { t } from '../../i18n'
import { LOCAL_HOST } from '../../hosts'
import { copyBetweenHosts } from './transfer'
import { withTransferToast } from './transferToast'

/** Copies files and folders of another host into this computer's Downloads and shows them there. */
export const downloadToThisComputer = (from: string, taskId: string, repoId: string, paths: string[]) =>
  withTransferToast<string[]>(
    {
      running: t('Downloading to this computer…'),
      done: (result) =>
        result.length === 1
          ? t('Saved {0} to Downloads', { 0: result[0]! })
          : t('Saved {0} items to Downloads', { 0: result.length }),
    },
    (signal, onProgress) =>
      copyBetweenHosts({
        from,
        source: { taskId, repoId, paths },
        to: LOCAL_HOST,
        target: { downloads: true },
        signal,
        onProgress,
      }),
  )
