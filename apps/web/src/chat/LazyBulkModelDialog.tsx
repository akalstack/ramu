import { lazy, Suspense } from 'react'
import type { BulkModelDialogTarget } from './BulkModelDialog'

const DialogImpl = lazy(() => import('./BulkModelDialog').then((module) => ({ default: module.BulkModelDialog })))

/** Loads the bulk model/login dialog only once opened, keeping list rows and startup light. */
export function BulkModelDialog({ target, onClose }: { target: BulkModelDialogTarget; onClose: () => void }) {
  return (
    <Suspense fallback={null}>
      <DialogImpl target={target} onClose={onClose} />
    </Suspense>
  )
}
