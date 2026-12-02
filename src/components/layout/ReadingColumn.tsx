import type { ReactNode } from 'react'

/**
 * The reading column of a page: 768px, centred, 52px under what is above it (Katerina, 29 September: Linear's gap),
 * its blocks 16px apart (Katerina, 1 November). Under the page's bar, as an issue's page has it since ONE-6 (step 4d),
 * the page gives 16px and `pt-9` adds 36; under the kit's tab row, as a project's Overview, the row gives 24px and
 * `pt-7` adds 28.
 */
export function Centred({ children, underTabRow = false }: { children: ReactNode; underTabRow?: boolean }) {
  return <div className={underTabRow ? 'mx-auto flex w-full max-w-3xl flex-col gap-4 pt-7' : 'mx-auto flex w-full max-w-3xl flex-col gap-4 pt-9'}>{children}</div>
}
