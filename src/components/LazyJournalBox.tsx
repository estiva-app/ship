import { Suspense, lazy } from 'react'
import { SkeletonBar } from '@estiva-app/ui'
import type { JournalBoxProps } from './JournalBox'

// The box's editor is ProseMirror, its own chunk, as every comment box's is (lazyBox.tsx): a reader never downloads it.
const Box = lazy(() => import('./JournalBox'))

/** The Journal's box, loaded when first drawn; a bar holds its place until then. */
export function LazyJournalBox(props: JournalBoxProps) {
  return (
    <Suspense fallback={<SkeletonBar shape="control" className="h-10 w-full" />}>
      <Box {...props} />
    </Suspense>
  )
}
