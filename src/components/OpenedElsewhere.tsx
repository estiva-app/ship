import type { ForeignObject as File } from '@estiva-app/interop'
import { Link } from '@estiva-app/ui'
import { ForeignObject } from '@/components/ui/ForeignObject'

/** A file another app opens, on a page of Ship's: its card, as under a comment, and the link that opens it there. */
export function OpenedElsewhere({ file, app, openUrl }: { file: File; app?: string; openUrl?: string }) {
  const name = app ?? file.appName
  return (
    <div data-surface="handoff" className="flex flex-1 flex-col items-center justify-center px-6 py-5">
      <div className="flex w-full max-w-prose flex-col gap-3">
        {/* The kit's card, labelled by the file's type ("Topic", PRO-24); a type with no name is called by the app the link goes to. */}
        <ForeignObject object={{ ...file, appName: name }} />
        {openUrl && (
          <Link href={openUrl} variant="underlined">
            {name ? `Open in ${name}` : 'Open'}
          </Link>
        )}
      </div>
    </div>
  )
}
