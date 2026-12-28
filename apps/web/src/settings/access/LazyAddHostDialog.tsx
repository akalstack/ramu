import { lazy, Suspense, type ComponentProps } from 'react'
import type { AddHostDialog as Dialog } from './AddHostDialog'

const DialogImpl = lazy(() => import('./AddHostDialog').then((module) => ({ default: module.AddHostDialog })))

/** Add a host, opened from a page that starts without it. */
export function AddHostDialog(props: ComponentProps<typeof Dialog>) {
  return (
    <Suspense fallback={null}>
      <DialogImpl {...props} />
    </Suspense>
  )
}
